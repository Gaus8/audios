from __future__ import annotations

import logging
import threading
from contextlib import contextmanager
from pathlib import Path
from typing import Any, Callable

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
from .voice_filter import reduce_background


logger = logging.getLogger(__name__)

_gpu_model = None
_gpu_model_name: str | None = None
_gpu_users = 0
_gpu_reserved_model: str | None = None
_gpu_lock = threading.Lock()
_gpu_load_lock = threading.Lock()
_GPU_SHARED_MODELS = {"small", "medium"}
_VAD_PARAMETERS = {
    "threshold": 0.4,
    "min_speech_duration_ms": 200,
    "min_silence_duration_ms": 600,
    "speech_pad_ms": 500,
}
_GAP_MIN_SECONDS = 15
_RECOVERY_WINDOW_SECONDS = 28


def _load_gpu_model(name: str):
    global _gpu_model, _gpu_model_name
    with _gpu_load_lock:
        if _gpu_model is not None and _gpu_model_name == name:
            return _gpu_model
        _gpu_model = None
        _gpu_model_name = None
        setup_cuda_dlls()
        from faster_whisper import WhisperModel

        for compute in dict.fromkeys((WHISPER_COMPUTE, "int8_float16", "int8")):
            try:
                _gpu_model = WhisperModel(
                    name, device="cuda", compute_type=compute,
                    num_workers=2 if name in _GPU_SHARED_MODELS else 1,
                )
                _gpu_model_name = name
                return _gpu_model
            except (ValueError, RuntimeError):
                continue
        return None


@contextmanager
def _model_for_job(name: str):
    global _gpu_users, _gpu_reserved_model
    with _gpu_lock:
        use_gpu = WHISPER_DEVICE == "cuda" and (
            _gpu_users == 0 or (_gpu_reserved_model == name and name in _GPU_SHARED_MODELS and _gpu_users < 2)
        )
        if use_gpu:
            _gpu_reserved_model = name
            _gpu_users += 1
    try:
        model = _load_gpu_model(name) if use_gpu else None
        if model is None:
            from faster_whisper import WhisperModel

            model = WhisperModel(name, device="cpu", compute_type="int8", cpu_threads=4)
        yield model
    finally:
        if use_gpu:
            with _gpu_lock:
                _gpu_users -= 1
                if _gpu_users == 0:
                    _gpu_reserved_model = None


def fmt_ts(seconds: float) -> str:
    s = max(0, int(seconds))
    h, rem = divmod(s, 3600)
    m, sec = divmod(rem, 60)
    if h:
        return f"{h}:{m:02d}:{sec:02d}"
    return f"{m}:{sec:02d}"


def clamp_segments(segments: list[dict[str, Any]], duration: float) -> list[dict[str, Any]]:
    bounded = []
    for segment in segments:
        start = min(duration, max(0.0, float(segment["start"])))
        end = min(duration, max(start, float(segment["end"])))
        bounded.append({
            **segment, "start": start, "end": end,
            "start_label": fmt_ts(start), "end_label": fmt_ts(end),
        })
    return bounded


def _norm(text: str) -> str:
    return " ".join(text.lower().split())


def _is_loop(text: str, prev: str | None) -> bool:
    """Detecta repeticiones típicas de alucinación de Whisper."""
    t = _norm(text)
    if len(t) < 8:
        return False
    if prev and _norm(prev) == t:
        return True
    # misma frase pegada 2+ veces dentro del segmento
    words = t.split()
    if len(words) >= 6:
        half = len(words) // 2
        if words[:half] == words[half : half + half]:
            return True
    # n-gramas cortos que se repiten demasiado
    if len(words) >= 8:
        tri = [" ".join(words[i : i + 3]) for i in range(len(words) - 2)]
        if tri:
            top = max(tri.count(x) for x in set(tri))
            if top >= 4:
                return True
    return False


def transcribe_file(
    src: Path,
    wav_path: Path,
    on_stage: Callable[[str], None] | None = None,
    *,
    model_name: str = WHISPER_MODEL,
    voice_filter: bool = False,
    on_progress: Callable[[int, float], None] | None = None,
) -> dict[str, Any]:
    if on_stage:
        on_stage("converting")
    to_wav_16k_mono(src, wav_path)
    audio, sr = sf.read(str(wav_path), dtype="float32")
    duration = len(audio) / sr
    if on_progress:
        on_progress(0, duration)
    if getattr(audio, "ndim", 1) > 1:
        audio = audio.mean(axis=1)

    filtered_audio = audio
    if voice_filter:
        if on_stage:
            on_stage("filtering_voice")
        try:
            filtered_audio = reduce_background(audio, sr)
        except (ImportError, OSError, RuntimeError, ValueError) as exc:
            logger.warning("No se pudo aplicar el filtro de voz: %s", exc)

    if on_stage:
        on_stage("loading_model")
    with _model_for_job(model_name) as model:
        result = _recognize(
            model, model_name, filtered_audio, sr, duration, on_stage, on_progress, recovery_audio=audio,
        )
    return {**result, "voice_filter_applied": filtered_audio is not audio}


def _recognize(
    model, model_name, audio, sample_rate, duration, on_stage, on_progress, *, recovery_audio,
) -> dict[str, Any]:
    kwargs: dict[str, Any] = {
        "language": "es",
        "task": "transcribe",
        "vad_filter": WHISPER_VAD_FILTER,
        "beam_size": WHISPER_BEAM_SIZE,
        "best_of": WHISPER_BEAM_SIZE,
        "patience": 1.2,
        # Si detecta basura, reintenta con más temperatura
        "temperature": [0.0, 0.2, 0.4, 0.6],
        # False evita bucles; large-v3 ya mantiene buen contexto por chunk
        "condition_on_previous_text": False,
        "repetition_penalty": 1.15,
        "no_repeat_ngram_size": 3,
        "compression_ratio_threshold": 2.4,
        "log_prob_threshold": -1.0,
        "no_speech_threshold": 0.55,
        "hallucination_silence_threshold": 0.35,
        "initial_prompt": WHISPER_INITIAL_PROMPT,
        "word_timestamps": False,
    }
    if WHISPER_VAD_FILTER:
        kwargs["vad_parameters"] = _VAD_PARAMETERS.copy()

    if on_stage:
        on_stage("transcribing")
    segments_iter, info = model.transcribe(audio, **kwargs)

    segments: list[dict[str, Any]] = []
    prev_text: str | None = None
    last_percent = 0
    for seg in segments_iter:
        if on_progress and duration > 0:
            percent = min(99, int(seg.end / duration * 100))
            if percent > last_percent:
                on_progress(percent, duration)
                last_percent = percent
        text = (seg.text or "").strip()
        if not text or _is_loop(text, prev_text):
            continue
        segments.append({"start": float(seg.start), "end": float(seg.end), "text": text})
        prev_text = text

    if WHISPER_VAD_FILTER:
        gaps = _find_gaps(segments, duration)
        if gaps:
            if on_stage:
                on_stage("reviewing")
            segments.extend(_recover_gaps(model, recovery_audio, sample_rate, gaps))

    ordered = clamp_segments(sorted(segments, key=lambda segment: segment["start"]), duration)
    for i, segment in enumerate(ordered):
        segment["id"] = i

    return {
        "language": info.language,
        "duration": duration,
        "speech_duration": getattr(info, "duration_after_vad", None),
        "segments": ordered,
        "device": f"{model.model.device}:{model.model.compute_type}",
        "model": model_name,
    }


def _find_gaps(segments: list[dict[str, Any]], duration: float) -> list[tuple[float, float]]:
    gaps = []
    cursor = 0.0
    for segment in sorted(segments, key=lambda item: item["start"]):
        start = min(duration, segment["start"])
        if start - cursor >= _GAP_MIN_SECONDS:
            gaps.append((cursor, start))
        cursor = max(cursor, segment["end"])
    if duration - cursor >= _GAP_MIN_SECONDS:
        gaps.append((cursor, duration))
    return gaps


def _recover_gaps(model, audio, sample_rate, gaps):
    from faster_whisper.vad import VadOptions, get_speech_timestamps

    vad = VadOptions(**_VAD_PARAMETERS)
    for start, end in gaps:
        first = round(start * sample_rate)
        last = min(len(audio), round(end * sample_rate))
        for offset in range(first, last, _RECOVERY_WINDOW_SECONDS * sample_rate):
            stop = min(last, offset + _RECOVERY_WINDOW_SECONDS * sample_rate)
            chunk = audio[offset:stop]
            voice = get_speech_timestamps(chunk, vad, sampling_rate=sample_rate)
            if sum(region["end"] - region["start"] for region in voice) < 1.5 * sample_rate:
                continue

            # Conserva la señal original para recuperar voz mezclada con música.
            candidates, _ = model.transcribe(
                chunk, language="es", beam_size=WHISPER_BEAM_SIZE, temperature=0.0,
                condition_on_previous_text=False, vad_filter=False,
                initial_prompt=WHISPER_INITIAL_PROMPT,
            )
            origin = offset / sample_rate
            previous = None
            for candidate in candidates:
                text = candidate.text.strip()
                if not text or candidate.avg_logprob < -0.85 or candidate.no_speech_prob > 0.6:
                    continue
                recovered_start = max(start, origin + candidate.start)
                recovered_end = min(stop / sample_rate, origin + candidate.end)
                if recovered_end <= recovered_start or _is_loop(text, previous):
                    continue
                yield {"start": recovered_start, "end": recovered_end, "text": text}
                previous = text
