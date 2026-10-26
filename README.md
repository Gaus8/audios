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

## Calidad / velocidad

Por defecto en `backend/app/config.py`:

- Modelo: `small` (mejor español que `base`, aún rápido en GPU)
- Beam size: `5`
- VAD: activado (salta música/silencio; tú cortas comerciales a mano)

Si quieres más velocidad: `WHISPER_MODEL = "base"` y `WHISPER_BEAM_SIZE = 1`.  
Si quieres máxima precisión: `WHISPER_MODEL = "medium"`.
