$ErrorActionPreference = "Stop"

Set-Location "$PSScriptRoot\backend"
$venvPython = Join-Path "$PSScriptRoot" ".venv\Scripts\python.exe"
if (Test-Path -LiteralPath $venvPython) {
  & $venvPython -m uvicorn app.main:app --reload --host 127.0.0.1 --port 8000
} else {
  py -3.12 -m uvicorn app.main:app --reload --host 127.0.0.1 --port 8000
}
