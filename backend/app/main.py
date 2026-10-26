from __future__ import annotations

import json
import shutil
import uuid
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

from fastapi import FastAPI, File, Form, HTTPException, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, PlainTextResponse
from pydantic import BaseModel, Field

from .config import EXPORTS, OUTPUTS, UPLOADS, WAV_CACHE
from .cuda_setup import setup_cuda_dlls
from .ffmpeg_util import export_audio
from .transcribe import fmt_ts, transcribe_file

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
ALLOWED_EXT = {".mp3", ".wav", ".m4a", ".ogg", ".flac", ".aac", ".wma", ".mp4"}


class CutRequest(BaseModel):
    job_id: str
    start: float = Field(ge=0)
    end: float = Field(gt=0)
    filename: str | None = None


def _job_or_404(job_id: str) -> dict[str, Any]:
    job = JOBS.get(job_id)
    if not job:
        meta = OUTPUTS / f"{job_id}.json"
        if meta.exists():
            job = json.loads(meta.read_text(encoding="utf-8"))
            JOBS[job_id] = job
        else:
            raise HTTPException(404, "Trabajo no encontrado")
    return job


def _save_job_meta(job: dict[str, Any]) -> None:
    (OUTPUTS / f"{job['id']}.json").write_text(
        json.dumps(job, ensure_ascii=False, indent=2), encoding="utf-8"
    )


def _public_job(job: dict[str, Any]) -> dict[str, Any]:
    return {
        "id": job["id"],
        "filename": job["filename"],
        "station": job.get("station"),
        "status": job.get("status"),
        "duration": job.get("duration"),
        "language": job.get("language"),
        "segments": job.get("segments") or [],
        "device": job.get("device"),
        "model": job.get("model"),
        "audio_url": f"/api/jobs/{job['id']}/audio",
        "error": job.get("error"),
    }


@app.get("/api/health")
def health():
    return {"ok": True}


@app.get("/api/jobs")
def list_jobs():
    for path in OUTPUTS.glob("*.json"):
        try:
            data = json.loads(path.read_text(encoding="utf-8"))
            JOBS[data["id"]] = data
        except Exception:
            continue
    items = []
    for job in sorted(JOBS.values(), key=lambda j: j.get("created_at", ""), reverse=True):
        items.append(
            {
                "id": job["id"],
                "filename": job["filename"],
                "duration": job.get("duration"),
                "status": job.get("status"),
                "station": job.get("station"),
            }
        )
    return {"jobs": items}


@app.post("/api/transcribe")
async def transcribe(
    file: UploadFile = File(...),
    station: str = Form("Emisora"),
):
    suffix = Path(file.filename or "audio.m4a").suffix.lower()
    if suffix not in ALLOWED_EXT:
        raise HTTPException(400, f"Formato no soportado: {suffix}")

    job_id = uuid.uuid4().hex[:12]
    original_name = Path(file.filename or f"audio{suffix}").name
    src_path = UPLOADS / f"{job_id}{suffix}"
    wav_path = WAV_CACHE / f"{job_id}.wav"

    with src_path.open("wb") as f:
        shutil.copyfileobj(file.file, f)

    job: dict[str, Any] = {
        "id": job_id,
        "filename": original_name,
        "station": station,
        "status": "processing",
        "src_path": str(src_path),
        "wav_path": str(wav_path),
        "created_at": datetime.now(timezone.utc).isoformat(),
    }
    JOBS[job_id] = job
    _save_job_meta(job)

    try:
        result = transcribe_file(src_path, wav_path)
        job.update(
            {
                "status": "done",
                "duration": result["duration"],
                "language": result["language"],
                "segments": result["segments"],
                "device": result["device"],
                "model": result["model"],
            }
        )
        _save_job_meta(job)
    except Exception as exc:
        job["status"] = "error"
        job["error"] = str(exc)
        _save_job_meta(job)
        raise HTTPException(500, f"Error al transcribir: {exc}") from exc

    return _public_job(job)


@app.get("/api/jobs/{job_id}")
def get_job(job_id: str):
    return _public_job(_job_or_404(job_id))


@app.delete("/api/jobs/{job_id}")
def delete_job(job_id: str):
    job = _job_or_404(job_id)
    for key in ("src_path", "wav_path"):
        path = Path(job.get(key) or "")
        if path.is_file():
            path.unlink(missing_ok=True)
    meta = OUTPUTS / f"{job_id}.json"
    meta.unlink(missing_ok=True)
    for export in EXPORTS.glob(f"{job_id}_*"):
        if export.is_file():
            export.unlink(missing_ok=True)
    JOBS.pop(job_id, None)
    return {"ok": True, "id": job_id}


@app.get("/api/jobs/{job_id}/audio")
def get_audio(job_id: str):
    job = _job_or_404(job_id)
    src = Path(job["src_path"])
    if not src.exists():
        wav = Path(job.get("wav_path") or "")
        if wav.exists():
            return FileResponse(wav, media_type="audio/wav", filename=f"{job_id}.wav")
        raise HTTPException(404, "Audio no encontrado")
    media = {
        ".mp3": "audio/mpeg",
        ".m4a": "audio/mp4",
        ".wav": "audio/wav",
        ".ogg": "audio/ogg",
        ".flac": "audio/flac",
        ".aac": "audio/aac",
    }.get(src.suffix.lower(), "application/octet-stream")
    return FileResponse(src, media_type=media, filename=job["filename"])


@app.get("/api/jobs/{job_id}/txt")
def get_txt(job_id: str):
    job = _job_or_404(job_id)
    lines = []
    for seg in job.get("segments") or []:
        lines.append(f"({seg.get('start_label') or fmt_ts(seg['start'])}) {seg['text']}")
    name = Path(job["filename"]).stem + ".txt"
    return PlainTextResponse(
        "\n".join(lines),
        media_type="text/plain; charset=utf-8",
        headers={"Content-Disposition": f'attachment; filename="{name}"'},
    )


@app.post("/api/cut")
def cut(req: CutRequest):
    job = _job_or_404(req.job_id)
    if req.end <= req.start:
        raise HTTPException(400, "El fin debe ser mayor que el inicio")
    src = Path(job["src_path"])
    if not src.exists():
        raise HTTPException(404, "Audio fuente no encontrado")
    out_name = req.filename or f"{job['id']}_{int(req.start)}-{int(req.end)}{src.suffix}"
    out_path = EXPORTS / out_name
    export_audio(src, out_path, req.start, req.end)
    return {"ok": True, "filename": out_name, "download_url": f"/api/download/{out_name}"}


@app.get("/api/download/{filename}")
def download(filename: str):
    path = EXPORTS / Path(filename).name
    if not path.exists():
        raise HTTPException(404, "Archivo no encontrado")
    return FileResponse(path, filename=path.name)


@app.on_event("startup")
def load_jobs():
    setup_cuda_dlls()
    for path in OUTPUTS.glob("*.json"):
        try:
            data = json.loads(path.read_text(encoding="utf-8"))
            JOBS[data["id"]] = data
        except Exception:
            continue
