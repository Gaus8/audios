from __future__ import annotations

import shutil
import subprocess
from pathlib import Path

from .config import FFMPEG_CANDIDATES


def find_ffmpeg() -> str:
    which = shutil.which("ffmpeg")
    if which:
        return which
    for candidate in FFMPEG_CANDIDATES:
        if candidate.exists():
            return str(candidate)
    raise RuntimeError(
        "FFmpeg no encontrado. Instálalo o agrega ffmpeg.exe al PATH."
    )


def run_ffmpeg(args: list[str]) -> None:
    cmd = [find_ffmpeg(), "-y", *args]
    result = subprocess.run(cmd, capture_output=True, text=True)
    if result.returncode != 0:
        raise RuntimeError(result.stderr[-2000:] or "Error de FFmpeg")


def to_wav_16k_mono(src: Path, dst: Path) -> Path:
    dst.parent.mkdir(parents=True, exist_ok=True)
    run_ffmpeg(
        [
            "-i",
            str(src),
            "-ar",
            "16000",
            "-ac",
            "1",
            "-c:a",
            "pcm_s16le",
            str(dst),
        ]
    )
    return dst


def cut_audio(src: Path, dst: Path, start: float, end: float) -> Path:
    duration = max(0.05, end - start)
    dst.parent.mkdir(parents=True, exist_ok=True)
    run_ffmpeg(
        [
            "-ss",
            f"{start:.3f}",
            "-i",
            str(src),
            "-t",
            f"{duration:.3f}",
            "-c",
            "copy",
            str(dst),
        ]
    )
    return dst


def export_audio(src: Path, dst: Path, start: float | None = None, end: float | None = None) -> Path:
    dst.parent.mkdir(parents=True, exist_ok=True)
    if start is None and end is None:
        run_ffmpeg(["-i", str(src), "-c", "copy", str(dst)])
        return dst
    start = float(start or 0.0)
    end = float(end if end is not None else start + 1.0)
    return cut_audio(src, dst, start, end)
