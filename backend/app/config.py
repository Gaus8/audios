from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
DATA = ROOT / "data"
UPLOADS = DATA / "uploads"
OUTPUTS = DATA / "outputs"
EXPORTS = DATA / "exports"
WAV_CACHE = DATA / "wav"

for path in (UPLOADS, OUTPUTS, EXPORTS, WAV_CACHE):
    path.mkdir(parents=True, exist_ok=True)

# small = modelo ligero que ya funcionaba en esta máquina
# medium / large-v3 = más precisos, pero tardan más en cargar y consumen más recursos
WHISPER_MODEL = "small"
WHISPER_DEVICE = "cuda"
# float16 = mejor calidad; si no hay VRAM, el código cae a int8_float16
WHISPER_COMPUTE = "float16"
WHISPER_BEAM_SIZE = 5
# True = salta música/silencio (tú omites eso a mano; además va más rápido)
WHISPER_VAD_FILTER = True
WHISPER_INITIAL_PROMPT = (
    "Transcripción literal de radio colombiana en español. "
    "Cartagena, Bolívar, Atlántico, Sucre, Córdoba. "
    "Alcaldía, gobernación, concejo, procuraduría, fiscalía, policía, "
    "hospital, avenida, barrio, corregimiento. "
    "Mantener nombres propios, cifras, horas y marcas tal cual se escuchan."
)
