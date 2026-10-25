from __future__ import annotations

import re
from typing import Any

COMMERCIAL_HINTS = [
    r"descuento",
    r"patrocin",
    r"campaña",
    r"oferta",
    r"compra tus boletas",
    r"vigilado",
    r"términos y condiciones",
    r"aplicación",
    r"app store",
    r"play store",
    r"manzana postob[oó]n",
    r"super ?giros",
    r"wester",
    r"café águila",
    r"ana de nadie",
    r"canal rcn",
    r"clásico rcn",
    r"media maratón",
]

HEADLINE_HINTS = [
    r"\btitulares\b",
    r"atenci[oó]n titulares",
    r"seguimos con m[aá]s",
    r"mucha atenci[oó]n",
    r"pico y placa",
]

NEWS_HINTS = [
    r"noticias,? noticias",
    r"viaje de noticias",
    r"bloque de noticias",
    r"desarrollamos",
]

OPENING_HINTS = [
    r"buenos d[ií]as",
    r"alerta cartagena",
    r"estamos al aire",
    r"oyentes",
]


def _norm(text: str) -> str:
    return re.sub(r"\s+", " ", text.lower()).strip()


def _match_any(text: str, patterns: list[str]) -> bool:
    return any(re.search(p, text, re.IGNORECASE) for p in patterns)


def label_segment(text: str) -> str:
    t = _norm(text)
    if not t or len(t) < 8:
        return "otro"
    if _match_any(t, HEADLINE_HINTS):
        return "titulares"
    if _match_any(t, NEWS_HINTS):
        return "noticias"
    if _match_any(t, COMMERCIAL_HINTS):
        return "comercial"
    if _match_any(t, OPENING_HINTS):
        return "apertura"
    # Short punchy lines after "titulares" marker often are headlines
    if len(t) < 160 and re.search(r"\b(matan|captur|cay[oó]|pillaron|intervenir|feria de empleo|homicidio|incendio)\b", t):
        return "titulares"
    return "otro"


def enrich_segments(segments: list[dict[str, Any]]) -> list[dict[str, Any]]:
    enriched = []
    current = "comercial"
    seen_titulares = False
    seen_noticias = False

    for seg in segments:
        label = label_segment(seg["text"])
        if label == "titulares":
            seen_titulares = True
            current = "titulares"
        elif label == "noticias":
            seen_noticias = True
            current = "noticias"
        elif label == "comercial":
            if not seen_titulares:
                current = "comercial"
        elif label == "apertura":
            if not seen_titulares:
                current = "apertura"
        elif seen_noticias:
            current = "noticias"
        elif seen_titulares and label in ("otro", "titulares"):
            current = "titulares"

        item = {**seg, "section": current if label == "otro" else label}
        # sticky section for continuity
        if label == "otro":
            item["section"] = current
        enriched.append(item)
    return enriched


def extract_headlines(segments: list[dict[str, Any]]) -> list[dict[str, Any]]:
    headlines: list[dict[str, Any]] = []
    for seg in segments:
        if seg.get("section") != "titulares":
            continue
        text = seg["text"].strip()
        low = _norm(text)
        if len(text) < 25:
            continue
        if _match_any(low, [r"^titulares", r"atenci[oó]n titulares", r"^atenci[oó]n,?$", r"pico y placa"]):
            # keep pico y placa as useful local info
            if "pico y placa" not in low:
                continue
        # Split chained "y mucha atención..." style if needed
        parts = re.split(r"(?=\b(?:y )?mucha atenci[oó]n\b|\batenci[oó]n[,:]?\b)", text, flags=re.I)
        chunks = [p.strip(" .") for p in parts if p and len(p.strip()) > 25]
        if not chunks:
            chunks = [text]
        for chunk in chunks:
            headlines.append(
                {
                    "start": seg["start"],
                    "end": seg["end"],
                    "text": chunk,
                    "section": "titulares",
                }
            )
    # de-dup near-identical
    unique: list[dict[str, Any]] = []
    seen: set[str] = set()
    for h in headlines:
        key = _norm(h["text"])[:80]
        if key in seen:
            continue
        seen.add(key)
        unique.append(h)
    return unique
