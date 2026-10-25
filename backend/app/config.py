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

# "base" = más rápido que "small", buena calidad en español de radio
# "tiny" = aún más rápido, menos preciso
WHISPER_MODEL = "base"
WHISPER_DEVICE = "cuda"
WHISPER_COMPUTE = "float16"
WHISPER_BEAM_SIZE = 1  # 1 = más rápido; 5 = más preciso/lento
