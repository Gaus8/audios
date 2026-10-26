from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
DATA = ROOT / "data"
UPLOADS = DATA / "uploads"
OUTPUTS = DATA / "outputs"
EXPORTS = DATA / "exports"
WAV_CACHE = DATA / "wav"

for path in (UPLOADS, OUTPUTS, EXPORTS, WAV_CACHE):
    path.mkdir(parents=True, exist_ok=True)

FFMPEG_CANDIDATES = [
    Path(
        r"C:\Users\ASUS_TUF\AppData\Local\Microsoft\WinGet\Packages"
        r"\Gyan.FFmpeg_Microsoft.Winget.Source_8wekyb3d8bbwe"
        r"\ffmpeg-9.0.2-full_build\bin\ffmpeg.exe"
    ),
]

# small = buen equilibrio precisión/velocidad en español de radio (GPU)
# base = más rápido, menos preciso | medium = más preciso, más lento
WHISPER_MODEL = "small"
WHISPER_DEVICE = "cuda"
WHISPER_COMPUTE = "float16"
WHISPER_BEAM_SIZE = 5  # más precisión en locución
# True = salta música/silencio (tú omites eso a mano; además va más rápido)
WHISPER_VAD_FILTER = True
WHISPER_INITIAL_PROMPT = (
    "Emisora de radio en español de Colombia. Noticias y locución. "
    "Nombres propios, lugares, alcaldías, gobernaciones y marcas."
)
