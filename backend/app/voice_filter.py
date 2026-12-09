from __future__ import annotations

import threading

import numpy as np

from .config import DATA


_MODEL_PATH = DATA / "models" / "dpdfnet2.onnx"
_worker = threading.local()


def _denoiser():
    if getattr(_worker, "denoiser", None) is None:
        import sherpa_onnx

        if not _MODEL_PATH.is_file():
            raise FileNotFoundError(_MODEL_PATH)

        config = sherpa_onnx.OfflineSpeechDenoiserConfig(
            model=sherpa_onnx.OfflineSpeechDenoiserModelConfig(
                dpdfnet=sherpa_onnx.OfflineSpeechDenoiserDpdfNetModelConfig(
                    model=str(_MODEL_PATH),
                    attenuation_limit_db=18.0,
                ),
                num_threads=1,
                provider="cpu",
            ),
        )
        if not config.validate():
            raise RuntimeError("No se pudo configurar el filtro de voz.")
        _worker.denoiser = sherpa_onnx.OfflineSpeechDenoiser(config)
    return _worker.denoiser


def reduce_background(audio: np.ndarray, sample_rate: int) -> np.ndarray:
    """Reduce background energy without changing the source timeline."""
    denoiser = _denoiser()
    result = np.empty_like(audio)
    block_size = 30 * sample_rate
    context = sample_rate // 2
    for offset in range(0, len(audio), block_size):
        end = min(len(audio), offset + block_size)
        first = max(0, offset - context)
        last = min(len(audio), end + context)
        # Process a little context around each block to avoid resetting the filter at each seam.
        original = audio[first:last]
        if len(original) < sample_rate // 10:
            result[offset:end] = audio[offset:end]
            continue
        denoised = denoiser.run(original, sample_rate)
        samples = np.asarray(denoised.samples, dtype=np.float32)
        if denoised.sample_rate != sample_rate or len(samples) != len(original) or not np.isfinite(samples).all():
            raise RuntimeError("El filtro de voz no conservó las muestras del audio.")
        skip = offset - first
        result[offset:end] = samples[skip:skip + end - offset]
    return result
