"""Register NVIDIA pip-packaged CUDA DLLs on Windows before loading Whisper."""

from __future__ import annotations

import glob
import os
import site
from pathlib import Path


def setup_cuda_dlls() -> list[str]:
    bins: list[str] = []
    roots = list(site.getsitepackages())
    user = site.getusersitepackages()
    if user:
        roots.append(user)

    for root in roots:
        for pattern in ("nvidia/*/bin", "nvidia/*/lib"):
            for path in glob.glob(str(Path(root) / pattern)):
                if path not in bins:
                    bins.append(path)

    for path in bins:
        if hasattr(os, "add_dll_directory"):
            try:
                os.add_dll_directory(path)
            except OSError:
                pass
        os.environ["PATH"] = path + os.pathsep + os.environ.get("PATH", "")

    return bins
