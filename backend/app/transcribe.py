from __future__ import annotations

import threading
from pathlib import Path
from typing import Any

import soundfile as sf

from .config import WHISPER_BEAM_SIZE, WHISPER_COMPUTE, WHISPER_DEVICE, WHISPER_MODEL
from .cuda_setup import setup_cuda_dlls
from .ffmpeg_util import to_wav_16k_mono

_model = None
_model_lock = threading.Lock()
_device_in_use = "cpu"


def get_model():
    global _model, _device_in_use
    with _model_lock:
        if _model is None:
            setup_cuda_dlls()
            from faster_whisper import WhisperModel

            device = WHISPER_DEVICE
            compute = WHISPER_COMPUTE
            try:
                _model = WhisperModel(WHISPER_MODEL, device=device, compute_type=compute)
                _device_in_use = device
            except Exception:
                _model = WhisperModel(WHISPER_MODEL, device="cpu", compute_type="int8")
                _device_in_use = "cpu"
        return _model


def fmt_ts(seconds: float) -> str:
    s = max(0, int(seconds))
    h, rem = divmod(s, 3600)
    m, sec = divmod(rem, 60)
    if h:
        return f"{h}:{m:02d}:{sec:02d}"
    return f"{m}:{sec:02d}"


def transcribe_file(src: Path, wav_path: Path) -> dict[str, Any]:
    to_wav_16k_mono(src, wav_path)
    audio, sr = sf.read(str(wav_path), dtype="float32")
    if getattr(audio, "ndim", 1) > 1:
        audio = audio.mean(axis=1)

    model = get_model()
    segments_iter, info = model.transcribe(
        audio,
        language="es",
        vad_filter=True,
        beam_size=WHISPER_BEAM_SIZE,
        condition_on_previous_text=False,  # más rápido, menos bucles
    )

    segments: list[dict[str, Any]] = []
    for seg in segments_iter:
        text = (seg.text or "").strip()
        if not text:
            continue
        segments.append(
            {
                "id": len(segments),
                "start": float(seg.start),
                "end": float(seg.end),
                "text": text,
                "start_label": fmt_ts(seg.start),
                "end_label": fmt_ts(seg.end),
            }
        )

    return {
        "language": info.language,
        "duration": float(info.duration or (len(audio) / sr)),
        "segments": segments,
        "device": _device_in_use,
        "model": WHISPER_MODEL,
    }
