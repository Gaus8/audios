from io import BytesIO
from typing import Literal
from xml.sax.saxutils import escape

from .transcribe import fmt_ts


def transcript_blocks(segments: list[dict], timestamps: bool) -> list[str]:
    blocks: list[list[str]] = []
    paragraph_start = 0.0
    for segment in segments:
        start = float(segment["start"])
        if not blocks or start - paragraph_start >= 50:
            blocks.append([])
            paragraph_start = start
        text = segment["text"].strip()
        if timestamps:
            label = segment.get("start_label") or fmt_ts(start)
            text = f"({label}) {text}"
        blocks[-1].append(text)
    return [" ".join(block) for block in blocks]


def render_document(
    title: str, blocks: list[str], format: Literal["pdf", "docx"]
) -> bytes:
    buffer = BytesIO()
    if format == "docx":
        from docx import Document

        document = Document()
        document.core_properties.title = title
        document.add_heading(title, level=1)
        for block in blocks:
            document.add_paragraph(block)
        document.save(buffer)
    else:
        from reportlab.lib.pagesizes import A4
        from reportlab.lib.styles import getSampleStyleSheet
        from reportlab.platypus import Paragraph, SimpleDocTemplate

        styles = getSampleStyleSheet()
        body = [Paragraph(escape(title), styles["Title"])]
        body.extend(Paragraph(escape(block), styles["BodyText"]) for block in blocks)
        SimpleDocTemplate(buffer, pagesize=A4, title=title).build(body)
    return buffer.getvalue()
