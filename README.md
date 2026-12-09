# Transcriptor de Audio

Aplicación local para transcribir audio y video en español con Whisper. El backend usa FastAPI, faster-whisper y FFmpeg. La interfaz usa React, TypeScript y Vite.

## Qué puedes hacer

- Subir uno o varios archivos, elegir un modelo y seguir el progreso de cada transcripción.
- Organizar transcripciones en carpetas y consultarlas en una tabla o en tarjetas.
- Seleccionar clientes de monitoreo y revisar las posibles menciones resaltadas con su marca de tiempo.
- Reproducir el audio, previsualizar un recorte y descargarlo en MP3 o WAV.
- Descargar la transcripción en TXT, PDF o Word, con marcas de tiempo opcionales.

El backend admite MP3, WAV, M4A, OGG, FLAC, AAC, WMA, OPUS, AIF, AIFF y M4B, además de MP4, MOV, WEBM, MKV, AVI, MPEG, MPG, WMV y M4V. Los videos deben contener una pista de audio que FFmpeg pueda leer.

## Requisitos

- Git, Python 3.12 y Node.js 22.12 o superior, con npm.
- FFmpeg disponible en `PATH`. Comprueba la instalación con `ffmpeg -version`.
- Conexión a internet para instalar las dependencias y descargar el modelo de Whisper en el primer uso.
- Una GPU NVIDIA con controlador compatible con CUDA 12 para acelerar Whisper. También se puede ejecutar en CPU. La transcripción local funciona sin una clave de API.

## Instalación

~~~bash
git clone https://github.com/Gaus8/audios.git
cd audios
~~~

### Windows con PowerShell

Instala FFmpeg si aún falta y vuelve a abrir la terminal para que tome el `PATH` actualizado.

~~~powershell
winget install --id Gyan.FFmpeg --exact
~~~

Desde la raíz del repositorio:

~~~powershell
py -3.12 -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r backend\requirements.txt
npm --prefix frontend ci
~~~

Levanta el backend y el frontend desde la raíz, cada uno en su propia terminal:

~~~powershell
# Terminal 1
.\start-backend.ps1

# Terminal 2
.\start-frontend.ps1
~~~

Si PowerShell bloquea la ejecución de scripts, puedes arrancar el backend directamente con `.\.venv\Scripts\python.exe -m uvicorn app.main:app --app-dir backend --host 127.0.0.1 --port 8000` y el frontend con `npm --prefix frontend run dev` en otra terminal.

### Linux x86_64

Instala FFmpeg y asegúrate de que Python 3.12 incluya `venv`. Estos comandos asumen que `python3 --version` muestra Python 3.12.

~~~bash
# En Ubuntu o Debian, si necesitas FFmpeg y venv
sudo apt install ffmpeg python3-venv

python3 -m venv .venv
.venv/bin/python -m pip install -r backend/requirements.txt
npm --prefix frontend ci
~~~

En una terminal desde la raíz, configura las bibliotecas de NVIDIA antes de iniciar el backend si vas a usar CUDA:

~~~bash
cuda_libs="$(find "$PWD/.venv/lib" -type d -path '*/site-packages/nvidia/*/lib' | paste -sd: -)"
export LD_LIBRARY_PATH="${cuda_libs}${LD_LIBRARY_PATH:+:$LD_LIBRARY_PATH}"
.venv/bin/python -m uvicorn app.main:app --app-dir backend --host 127.0.0.1 --port 8000
~~~

En otra terminal desde la raíz:

~~~bash
npm --prefix frontend run dev
~~~

Para ejecutar explícitamente en CPU, cambia `WHISPER_DEVICE` a `"cpu"` en [backend/app/config.py](backend/app/config.py) y reinicia el backend.

## Primer uso

1. Abre [la interfaz](http://127.0.0.1:5173) y selecciona **Nueva transcripción**.
2. Sube un audio corto de prueba, elige el modelo y selecciona los clientes cuyas menciones quieres detectar.
3. Abre el resultado cuando termine. Desde ahí puedes revisar las menciones, copiar o descargar el texto y recortar el audio.

| Modo en la interfaz | Modelo de Whisper |
| --- | --- |
| Turbo | `small` |
| Balance | `medium` |
| Precisión | `large-v3` |

La primera transcripción de cada modelo puede tardar más por la descarga y la carga. El backend procesa hasta dos trabajos a la vez por proceso y encola el resto. El resultado de la API indica si Whisper usó CUDA o CPU en el campo `device`.

### Filtro opcional de voz

Para usar **Reducir música de fondo**, descarga [DPDFNet2](https://github.com/k2-fsa/sherpa-onnx/releases/download/speech-enhancement-models/dpdfnet2.onnx) y guarda el archivo como `data/models/dpdfnet2.onnx`. Crea la carpeta si aún no existe. El filtro se ejecuta en CPU y conserva la línea de tiempo del original.

## API y verificación

Con el backend activo, abre [la documentación interactiva](http://127.0.0.1:8000/docs). Puedes enviar un archivo de prueba desde **POST /api/transcribe**. La petición devuelve un `id` y el backend continúa en segundo plano.

| Ruta | Uso |
| --- | --- |
| `GET /api/health` | Comprobar que el backend responde |
| `POST /api/transcribe` | Enviar un archivo como `multipart/form-data` |
| `GET /api/jobs` | Consultar archivos, carpetas y clientes disponibles |
| `GET /api/jobs/{job_id}` | Consultar progreso, transcripción y menciones |
| `GET /api/jobs/{job_id}/{format}` | Descargar el resultado en `txt`, `pdf` o `docx` |
| `POST /api/cut` | Generar un recorte a partir del inicio y el fin en segundos |

El frontend se puede verificar con `npm --prefix frontend run lint` y compilar con `npm --prefix frontend run build`.

## Datos locales y alcance actual

El backend crea `data/` al arrancar. Guarda archivos originales en `data/uploads/`, copias WAV de trabajo en `data/wav/`, resultados en `data/outputs/` y recortes en `data/exports/`. La definición de clientes y sus variantes está en [backend/app/cartagena_mentions.py](backend/app/cartagena_mentions.py).

Esta versión está pensada para uso local y una sola instancia del backend. El ingreso automático desde MediaServer, el inicio de sesión, la generación de titulares y la eliminación automática del audio forman parte del alcance pendiente. Los servidores de desarrollo escuchan en `127.0.0.1`.
