from __future__ import annotations

from datetime import datetime
from pathlib import Path
from typing import Any

from openpyxl import Workbook


def export_headlines_xlsx(
    path: Path,
    *,
    station: str,
    source_file: str,
    headlines: list[dict[str, Any]],
) -> Path:
    wb = Workbook()
    ws = wb.active
    ws.title = "Titulares"
    ws.append(["Fecha", "Emisora", "Minuto", "Fin", "Titular", "Archivo"])
    today = datetime.now().strftime("%Y-%m-%d")
    for h in headlines:
        ws.append(
            [
                today,
                station,
                h.get("start_label") or _fmt(h.get("start", 0)),
                h.get("end_label") or _fmt(h.get("end", 0)),
                h.get("text", ""),
                source_file,
            ]
        )
    for col in ws.columns:
        max_len = 0
        letter = col[0].column_letter
        for cell in col:
            max_len = max(max_len, len(str(cell.value or "")))
        ws.column_dimensions[letter].width = min(max_len + 2, 80)
    path.parent.mkdir(parents=True, exist_ok=True)
    wb.save(path)
    return path


def _fmt(seconds: float) -> str:
    s = max(0, int(float(seconds)))
    m, sec = divmod(s, 60)
    h, m = divmod(m, 60)
    if h:
        return f"{h:02d}:{m:02d}:{sec:02d}"
    return f"{m:02d}:{sec:02d}"
