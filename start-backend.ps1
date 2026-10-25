$ErrorActionPreference = "Stop"
$ff = "$env:LOCALAPPDATA\Microsoft\WinGet\Packages\Gyan.FFmpeg_Microsoft.Winget.Source_8wekyb3d8bbwe\ffmpeg-9.0.2-full_build\bin"
if (Test-Path $ff) { $env:Path = "$ff;$env:Path" }

$pyRoot = "$env:LOCALAPPDATA\Programs\Python\Python312\Lib\site-packages\nvidia"
Get-ChildItem $pyRoot -Directory -ErrorAction SilentlyContinue | ForEach-Object {
  $bin = Join-Path $_.FullName "bin"
  if (Test-Path $bin) { $env:Path = "$bin;$env:Path" }
}

Set-Location "$PSScriptRoot\backend"
py -3.12 -m uvicorn app.main:app --reload --host 127.0.0.1 --port 8000
