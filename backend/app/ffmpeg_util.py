from __future__ import annotations

import os
import shutil
import subprocess
from pathlib import Path
from typing import Literal

def find_ffmpeg() -> str:
    which = shutil.which("ffmpeg")
    if which:
        return which

    local_app_data = os.environ.get("LOCALAPPDATA")
    if os.name == "nt" and local_app_data:
        packages = Path(local_app_data) / "Microsoft" / "WinGet" / "Packages"
        for candidate in packages.glob("Gyan.FFmpeg*/*/bin/ffmpeg.exe"):
            if candidate.is_file():
                return str(candidate)

    raise RuntimeError("FFmpeg no encontrado. Instálalo y agrega su carpeta al PATH.")


def run_ffmpeg(args: list[str]) -> None:
    cmd = [find_ffmpeg(), "-nostdin", "-v", "error", "-y", *args]
    result = subprocess.run(cmd, capture_output=True, encoding="utf-8", errors="replace")
    if result.returncode != 0:
        raise RuntimeError(result.stderr[-2000:] or "Error de FFmpeg")


def to_wav_16k_mono(src: Path, dst: Path) -> Path:
    dst.parent.mkdir(parents=True, exist_ok=True)
    run_ffmpeg(
        [
            "-i",
            str(src),
            "-map",
            "0:a:0",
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


def render_audio_clip(
    src: Path,
    dst: Path,
    start: float,
    end: float,
    format: Literal["mp3", "wav"],
    fade_in: float,
    fade_out: float,
) -> None:
    duration = end - start
    filters = []
    if fade_in:
        filters.append(f"afade=t=in:st=0:d={fade_in:.3f}")
    if fade_out:
        filters.append(f"afade=t=out:st={duration - fade_out:.3f}:d={fade_out:.3f}")
    codec = ["-c:a", "libmp3lame", "-q:a", "2"] if format == "mp3" else ["-c:a", "pcm_s16le"]
    args = ["-ss", f"{start:.3f}", "-i", str(src), "-map", "0:a:0", "-t", f"{duration:.3f}"]
    if filters:
        args.extend(["-af", ",".join(filters)])
    run_ffmpeg([*args, *codec, str(dst)])


def export_audio(src: Path, dst: Path, start: float | None = None, end: float | None = None) -> Path:
    dst.parent.mkdir(parents=True, exist_ok=True)
    if start is None and end is None:
        run_ffmpeg(["-i", str(src), "-c", "copy", str(dst)])
        return dst
    start = float(start or 0.0)
    end = float(end if end is not None else start + 1.0)
    return cut_audio(src, dst, start, end)
