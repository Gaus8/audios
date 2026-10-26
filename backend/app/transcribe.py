from __future__ import annotations

import threading
from pathlib import Path
from typing import Any

import soundfile as sf

from .config import (
    WHISPER_BEAM_SIZE,
    WHISPER_COMPUTE,
    WHISPER_DEVICE,
    WHISPER_INITIAL_PROMPT,
    WHISPER_MODEL,
    WHISPER_VAD_FILTER,
)
from .cuda_setup import setup_cuda_dlls
from .ffmpeg_util import to_wav_16k_mono

_model = None
_model_name: str | None = None
_model_lock = threading.Lock()
_device_in_use = "cpu"


def get_model():
    global _model, _model_name, _device_in_use
    with _model_lock:
        if _model is None or _model_name != WHISPER_MODEL:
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
            _model_name = WHISPER_MODEL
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
    kwargs: dict[str, Any] = {
        "language": "es",
        "vad_filter": WHISPER_VAD_FILTER,
        "beam_size": WHISPER_BEAM_SIZE,
        "temperature": 0.0,
        "condition_on_previous_text": True,
        "initial_prompt": WHISPER_INITIAL_PROMPT,
        "word_timestamps": False,
    }
    if WHISPER_VAD_FILTER:
        kwargs["vad_parameters"] = {
            "threshold": 0.45,
            "min_speech_duration_ms": 250,
            "min_silence_duration_ms": 700,
            "speech_pad_ms": 400,
        }

    segments_iter, info = model.transcribe(audio, **kwargs)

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
