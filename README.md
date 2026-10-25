# Transcriptor de Audio

App local estilo TurboScribe: subes un bloque de emisora, obtienes texto con timestamps, escuchas a 1.5x–2x y editas el corte en 123 Apps.

## Stack

- React + Vite
- FastAPI + faster-whisper (GPU)
- FFmpeg

## Arranque

```powershell
# Terminal 1
.\start-backend.ps1

# Terminal 2
.\start-frontend.ps1
```

Abre http://localhost:5173

## Velocidad

- Modelo: `base` (rápido, buen español)
- GPU: RTX (CUDA)
- Beam size: 1

Para más precisión (más lento): en `backend/app/config.py` cambia `WHISPER_MODEL = "small"` y `WHISPER_BEAM_SIZE = 5`.
