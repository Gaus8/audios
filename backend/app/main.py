from __future__ import annotations

import json
import re
import shutil
import threading
import time
import uuid
from datetime import datetime, timezone
from pathlib import Path
from queue import Queue
from typing import Annotated, Any, Literal
from urllib.parse import quote

import numpy as np
import soundfile as sf
from fastapi import FastAPI, File, Form, HTTPException, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, Response
from pydantic import BaseModel, Field

from .cartagena_mentions import CLIENTS, DEFAULT_CLIENT_IDS, find_client_mentions
from .config import EXPORTS, OUTPUTS, UPLOADS, WAV_CACHE, WHISPER_MODEL
from .cuda_setup import setup_cuda_dlls
from .ffmpeg_util import export_audio, render_audio_clip
from .library import assign_jobs, create_folder, read_library
from .transcribe import clamp_segments, transcribe_file
from .transcript_export import render_document, transcript_blocks

setup_cuda_dlls()

app = FastAPI(title="Transcriptor de Audio", version="2.0.0")

app.add_middleware(
    CORSMiddleware,
    allow_origins=["http://localhost:5173", "http://127.0.0.1:5173"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

JOBS: dict[str, dict[str, Any]] = {}
AUDIO_TYPES = {
    ".mp3": "audio/mpeg",
    ".wav": "audio/wav",
    ".m4a": "audio/mp4",
    ".ogg": "audio/ogg",
    ".flac": "audio/flac",
    ".aac": "audio/aac",
}
ALLOWED_EXT = set(AUDIO_TYPES) | {
    ".wma", ".opus", ".aif", ".aiff", ".m4b", ".mp4", ".mov", ".webm",
    ".mkv", ".avi", ".mpeg", ".mpg", ".wmv", ".m4v",
}
ALLOWED_MODELS = {"small", "medium", "large-v3"}
_JOBS_LOCK = threading.Lock()
_QUEUE: Queue[str] = Queue()
_WORKERS: list[threading.Thread] = []
_MAX_TRANSCRIPTIONS = 2


class CutRequest(BaseModel):
    job_id: str
    start: float = Field(ge=0, allow_inf_nan=False)
    end: float = Field(gt=0, allow_inf_nan=False)
    filename: str | None = None
    format: Literal["mp3", "wav"] | None = None
    fade_in: float = Field(default=0, ge=0, le=10, allow_inf_nan=False)
    fade_out: float = Field(default=0, ge=0, le=10, allow_inf_nan=False)


class FolderRequest(BaseModel):
    name: str = Field(min_length=1, max_length=60)


class MoveJobsRequest(BaseModel):
    ids: list[str] = Field(min_length=1)
    folder_id: str | None


def _job_or_404(job_id: str) -> dict[str, Any]:
    job = JOBS.get(job_id)
    if job is None:
        raise HTTPException(404, "Trabajo no encontrado")
    return job


def _save_job_meta(job: dict[str, Any]) -> None:
    path = OUTPUTS / f"{job['id']}.json"
    temporary = path.with_suffix(".tmp")
    temporary.write_text(
        json.dumps(job, ensure_ascii=False, indent=2), encoding="utf-8"
    )
    temporary.replace(path)


def _safe_unlink(path: Path, retries: int = 10) -> None:
    """Borra un archivo en Windows aunque el player aún lo tenga abierto."""
    if not path.is_file():
        return
    last: OSError | None = None
    for i in range(retries):
        try:
            path.unlink(missing_ok=True)
            return
        except OSError as exc:
            last = exc
            if i + 1 < retries:
                time.sleep(0.12 * (i + 1))
    if last:
        raise last


def _job_summary(job: dict[str, Any]) -> dict[str, Any]:
    return {
        "id": job["id"],
        "filename": job["filename"],
        "station": job.get("station"),
        "status": job.get("status"),
        "stage": job.get("stage"),
        "duration": job.get("duration"),
        "created_at": job.get("created_at"),
        "progress": 100 if job["status"] == "done" else job.get("progress", 0),
        "model": job.get("model") or job.get("requested_model"),
        "mention_count": len(job.get("mentions") or []),
    }


def _public_job(job: dict[str, Any]) -> dict[str, Any]:
    return {
        **_job_summary(job),
        "language": job.get("language"),
        "speech_duration": job.get("speech_duration"),
        "voice_filter": job.get("voice_filter", False),
        "voice_filter_applied": job.get("voice_filter_applied"),
        "clients": [{"id": client_id, "name": CLIENTS[client_id]} for client_id in job["client_ids"]],
        "segments": job.get("segments") or [],
        "mentions": job.get("mentions") or [],
        "device": job.get("device"),
        "audio_url": f"/api/jobs/{job['id']}/audio",
        "error": job.get("error"),
    }


@app.get("/api/health")
def health():
    return {"ok": True}


@app.get("/api/jobs")
def list_jobs():
    library = read_library()
    assignments = library["assignments"]
    jobs = sorted(JOBS.copy().values(), key=lambda j: j.get("created_at", ""), reverse=True)
    return {
        "jobs": [
            {**_job_summary(job), "folder_id": assignments.get(job["id"])}
            for job in jobs
        ],
        "folders": library["folders"],
        "clients": [{"id": client_id, "name": name} for client_id, name in CLIENTS.items()],
        "default_client_ids": DEFAULT_CLIENT_IDS,
    }


@app.post("/api/library/folders", status_code=201)
def add_folder(request: FolderRequest):
    return create_folder(request.name)


@app.patch("/api/library/assignments")
def move_jobs(request: MoveJobsRequest):
    with _JOBS_LOCK:
        if any(job_id not in JOBS for job_id in request.ids):
            raise HTTPException(404, "Uno de los archivos ya no está disponible.")
        assign_jobs(request.ids, request.folder_id)
    return {"ok": True}


def _set_job_stage(job: dict[str, Any], stage: str) -> None:
    job["stage"] = stage


def _process_queue() -> None:
    while True:
        job_id = _QUEUE.get()
        try:
            _run_transcription(job_id)
        except Exception as exc:
            print(f"No se pudo finalizar el trabajo {job_id}: {exc}", flush=True)
        finally:
            _QUEUE.task_done()


def _start_transcription(job_id: str) -> None:
    with _JOBS_LOCK:
        _WORKERS[:] = [worker for worker in _WORKERS if worker.is_alive()]
        while len(_WORKERS) < _MAX_TRANSCRIPTIONS:
            worker = threading.Thread(target=_process_queue, name="transcription-worker", daemon=True)
            worker.start()
            _WORKERS.append(worker)
        _QUEUE.put(job_id)


@app.on_event("startup")
def load_jobs() -> None:
    """Carga el historial y vuelve a encolar trabajos interrumpidos."""
    pending = []
    for meta in OUTPUTS.glob("*.json"):
        try:
            job = json.loads(meta.read_text(encoding="utf-8"))
            job.setdefault("client_ids", list(DEFAULT_CLIENT_IDS))
            if job.get("status") == "done" and job.get("duration") is not None and job.get("segments"):
                job["segments"] = clamp_segments(job["segments"], float(job["duration"]))
            if job.get("status") == "done" and (
                job.get("mentions") is None or any("client_id" not in mention for mention in job["mentions"])
            ):
                job["mentions"] = find_client_mentions(job.get("segments") or [], job["client_ids"])
            JOBS[job["id"]] = job
            if job.get("status") != "processing":
                continue
            if Path(job.get("src_path", "")).is_file():
                job["stage"] = "queued"
                job["progress"] = 0
                _save_job_meta(job)
                pending.append(job)
            else:
                job["status"] = "error"
                job["stage"] = None
                job["error"] = "No se encontró el audio original para reanudar la transcripción."
                _save_job_meta(job)
        except Exception as exc:
            print(f"No se pudo recuperar el trabajo {meta.name}: {exc}", flush=True)
    for job in sorted(pending, key=lambda item: item.get("created_at") or ""):
        _start_transcription(job["id"])


def _run_transcription(job_id: str) -> None:
    """Corre Whisper en segundo plano para no bloquear la API ni la UI."""
    with _JOBS_LOCK:
        job = JOBS.get(job_id)
        if not job or job["status"] != "processing" or job.get("stage") != "queued":
            return
        job["stage"] = "converting"

    src_path = Path(job["src_path"])
    wav_path = Path(job["wav_path"])

    def report_progress(percent: int, duration: float) -> None:
        job.update(progress=percent, duration=duration)

    try:
        result = transcribe_file(
            src_path,
            wav_path,
            on_stage=lambda stage: _set_job_stage(job, stage),
            model_name=job.get("requested_model") or WHISPER_MODEL,
            voice_filter=job.get("voice_filter", False),
            on_progress=report_progress,
        )
        completed = {**job, **result, "status": "done", "stage": None, "error": None}
        completed["mentions"] = find_client_mentions(completed["segments"], completed["client_ids"])
        with _JOBS_LOCK:
            _save_job_meta(completed)
            JOBS[job_id] = completed
    except Exception as exc:
        with _JOBS_LOCK:
            job.update(status="error", stage=None, error=str(exc))
            _save_job_meta(job)
        print(f"Error al transcribir {job.get('filename')}: {exc}", flush=True)


@app.post("/api/transcribe")
def transcribe(
    file: UploadFile = File(...),
    station: str = Form("Emisora"),
    model: str = Form(WHISPER_MODEL),
    folder_id: str | None = Form(None),
    client_ids: Annotated[str | None, Form()] = None,
    voice_filter: Annotated[bool, Form()] = False,
):
    suffix = Path(file.filename or "audio.m4a").suffix.lower()
    if suffix not in ALLOWED_EXT:
        raise HTTPException(400, f"Formato no soportado: {suffix}")
    if model not in ALLOWED_MODELS:
        raise HTTPException(400, "Modelo de transcripción no compatible.")
    if file.size == 0:
        raise HTTPException(400, "El archivo está vacío.")
    if folder_id and not any(folder["id"] == folder_id for folder in read_library()["folders"]):
        raise HTTPException(404, "No se encontró la carpeta.")

    try:
        selected_clients = list(DEFAULT_CLIENT_IDS) if client_ids is None else json.loads(client_ids)
    except json.JSONDecodeError as exc:
        raise HTTPException(400, "La selección de clientes debe ser una lista.") from exc
    if not isinstance(selected_clients, list) or any(
        not isinstance(client_id, str) or client_id not in CLIENTS for client_id in selected_clients
    ):
        raise HTTPException(400, "La selección contiene clientes no admitidos.")

    job_id = uuid.uuid4().hex[:12]
    original_name = Path(file.filename or f"audio{suffix}").name
    src_path = UPLOADS / f"{job_id}{suffix}"
    wav_path = WAV_CACHE / f"{job_id}.wav"

    job: dict[str, Any] = {
        "id": job_id,
        "filename": original_name,
        "station": station,
        "client_ids": list(dict.fromkeys(selected_clients)),
        "voice_filter": voice_filter,
        "requested_model": model,
        "status": "processing",
        "stage": "queued",
        "progress": 0,
        "src_path": str(src_path),
        "wav_path": str(wav_path),
        "created_at": datetime.now(timezone.utc).isoformat(),
        "segments": [],
    }
    try:
        with src_path.open("wb") as f:
            shutil.copyfileobj(file.file, f)
        _save_job_meta(job)
        if folder_id:
            assign_jobs([job_id], folder_id)
    except Exception:
        src_path.unlink(missing_ok=True)
        (OUTPUTS / f"{job_id}.json").unlink(missing_ok=True)
        raise
    with _JOBS_LOCK:
        JOBS[job_id] = job
    _start_transcription(job_id)
    return _public_job(job)


@app.get("/api/jobs/{job_id}")
def get_job(job_id: str):
    return _public_job(_job_or_404(job_id))


@app.delete("/api/jobs/{job_id}")
def delete_job(job_id: str):
    with _JOBS_LOCK:
        job = _job_or_404(job_id)
        if job["status"] == "processing" and job.get("stage") != "queued":
            raise HTTPException(409, "Espera a que termine la transcripción para eliminar este archivo.")
        paths = [
            *(EXPORTS.glob(f"{job_id}_*")),
            Path(job.get("wav_path") or ""),
            Path(job.get("src_path") or ""),
        ]
        try:
            for path in paths:
                _safe_unlink(path)
            assign_jobs([job_id], None)
            (OUTPUTS / f"{job_id}.json").unlink(missing_ok=True)
        except OSError as exc:
            raise HTTPException(
                409, "No se pudo eliminar el archivo. Cierra el reproductor e inténtalo de nuevo."
            ) from exc
        JOBS.pop(job_id, None)
    return {"ok": True, "id": job_id}


@app.get("/api/jobs/{job_id}/audio")
def get_audio(job_id: str, normalized: bool = False):
    job = _job_or_404(job_id)
    src = Path(job["src_path"])
    media = AUDIO_TYPES.get(src.suffix.lower())
    if not normalized and media and src.is_file():
        return FileResponse(src, media_type=media, filename=job["filename"], content_disposition_type="inline")
    wav = Path(job.get("wav_path") or "")
    if job.get("stage") != "converting" and wav.is_file():
        return FileResponse(wav, media_type="audio/wav", filename=f"{job_id}.wav", content_disposition_type="inline")
    raise HTTPException(404, "Audio no disponible")


@app.get("/api/jobs/{job_id}/waveform")
def get_waveform(job_id: str):
    job = _job_or_404(job_id)
    if job["status"] != "done":
        raise HTTPException(409, "El audio aún se está preparando.")
    path = Path(job.get("wav_path") or "")
    if not path.is_file():
        raise HTTPException(404, "No se encontró la forma de onda del audio.")
    with sf.SoundFile(path) as audio:
        count = min(600, audio.frames)
        peaks = []
        for index in range(count):
            frames = (index + 1) * audio.frames // count - index * audio.frames // count
            samples = audio.read(frames, dtype="float32", always_2d=True)
            peaks.append(round(float(np.max(np.abs(samples), initial=0)), 4))
        return {"duration": audio.frames / audio.samplerate, "peaks": peaks}


@app.get("/api/jobs/{job_id}/{format}")
def export_transcript(job_id: str, format: Literal["txt", "pdf", "docx"], timestamps: bool = True):
    job = _job_or_404(job_id)
    if job["status"] != "done":
        raise HTTPException(409, "La transcripción aún no está disponible.")
    title = Path(job["filename"]).stem
    blocks = transcript_blocks(job.get("segments") or [], timestamps)
    media = {
        "txt": "text/plain",
        "pdf": "application/pdf",
        "docx": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    }
    try:
        content = "\n\n".join(blocks) if format == "txt" else render_document(title, blocks, format)
    except ModuleNotFoundError as exc:
        raise HTTPException(503, "Faltan las dependencias de exportación del backend.") from exc
    filename = quote(f"{title}.{format}", safe="")
    return Response(
        content,
        media_type=media[format],
        headers={"Content-Disposition": f"attachment; filename*=UTF-8''{filename}"},
    )


@app.post("/api/cut")
def cut(req: CutRequest):
    job = _job_or_404(req.job_id)
    if req.format and job["status"] != "done":
        raise HTTPException(409, "El audio aún se está preparando.")
    if req.end - req.start < 0.049999:
        raise HTTPException(400, "El recorte debe durar al menos 0,05 segundos.")
    duration = job.get("duration")
    if duration is not None and req.end > duration + 0.001:
        raise HTTPException(400, "El fin supera la duración del audio.")
    if req.fade_in + req.fade_out > req.end - req.start + 1e-6:
        raise HTTPException(400, "Los fundidos superan la duración del recorte.")
    if not req.format and (req.fade_in or req.fade_out):
        raise HTTPException(400, "Elige MP3 o WAV para aplicar fundidos.")
    src = Path(job["src_path"])
    if not src.is_file():
        src = Path(job.get("wav_path") or "")
    if not src.is_file():
        raise HTTPException(404, "Audio fuente no encontrado")
    suffix = f".{req.format}" if req.format else src.suffix
    name = req.filename or f"{Path(job['filename']).stem[:120]}-recorte{suffix}"
    if name in {".", ".."} or len(name) > 180 or any(
        char in '<>:"/\\|?*' or ord(char) < 32 for char in name
    ) or name.endswith((" ", ".")):
        raise HTTPException(400, "Nombre de archivo no válido.")
    if req.format and Path(name).suffix.lower() != suffix:
        raise HTTPException(400, "La extensión no coincide con el formato elegido.")
    out_name = f"{job['id']}_{uuid.uuid4().hex[:8]}_{name}"
    out_path = EXPORTS / out_name
    try:
        if req.format:
            render_audio_clip(src, out_path, req.start, req.end, req.format, req.fade_in, req.fade_out)
        else:
            export_audio(src, out_path, req.start, req.end)
    except (OSError, RuntimeError) as exc:
        out_path.unlink(missing_ok=True)
        raise HTTPException(422, "No se pudo generar el recorte con este audio.") from exc
    return {"ok": True, "filename": out_name, "download_url": f"/api/download/{quote(out_name)}"}


@app.get("/api/download/{filename}")
def download(filename: str):
    path = EXPORTS / Path(filename).name
    if not path.is_file():
        raise HTTPException(404, "Archivo no encontrado")
    display_name = re.sub(r"^[a-f0-9]{12}_[a-f0-9]{8}_", "", path.name)
    return FileResponse(path, filename=display_name)
