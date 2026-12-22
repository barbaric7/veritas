"""Lightweight zero-dependency PDF forensic report builder (PDF 1.4)."""

from __future__ import annotations

from app.models.entities import AnalysisJob


def _pdf_escape(text: str) -> str:
    cleaned = text.encode("latin-1", "replace").decode("latin-1")
    return cleaned.replace("\\", "\\\\").replace("(", "\\(").replace(")", "\\)")


def _wrap(text: str, width: int = 86) -> list[str]:
    words = text.split()
    lines, cur = [], ""
    for w in words:
        if len(cur) + len(w) + 1 <= width:
            cur = f"{cur} {w}".strip()
        else:
            if cur:
                lines.append(cur)
            cur = w
    if cur:
        lines.append(cur)
    return lines or [""]


def build_analysis_pdf(job: AnalysisJob) -> bytes:
    lines: list[tuple[str, int]] = [
        ("VERITAS - FORENSIC ANALYSIS REPORT", 14),
        (f"File: {job.original_filename}", 10),
        (f"Job ID: {job.id}", 9),
        (f"Mode: {job.mode.upper()}   |   Status: {job.status.upper()}   |   Created: {job.created_at}", 9),
        (f"Verdict: {(job.verdict or 'inconclusive').replace('_', ' ').upper()}", 12),
        (
            f"Risk Score: {f'{job.fake_probability * 100:.1f}%' if job.fake_probability is not None else 'N/A'}   |   "
            f"Confidence: {f'{job.confidence_score * 100:.1f}%' if job.confidence_score is not None else 'N/A'}   |   "
            f"Duration: {f'{job.duration_seconds:.2f}s' if job.duration_seconds is not None else 'N/A'}",
            10,
        ),
        ("", 9),
        ("FINDINGS:", 11),
    ]
    for r in job.summary_reasons_json or ["No findings recorded."]:
        for part in _wrap(f"- {r}", 86):
            lines.append((part, 9))

    if job.error_message:
        lines.append(("", 9))
        lines.append(("ERROR:", 11))
        for part in _wrap(job.error_message, 86):
            lines.append((part, 9))

    if job.segments:
        lines.append(("", 9))
        lines.append(("ANALYZED SEGMENTS:", 11))
        for s in job.segments[:20]:
            row = f"[{s.modality.upper()}] {s.start_sec:.1f}s-{s.end_sec:.1f}s  |  {s.fake_score*100:.1f}% ({s.label})  |  {s.reason}"
            for part in _wrap(row, 88):
                lines.append((part, 8))

    lines.append(("", 9))
    lines.append(
        ("Note: Probability-based technical assessment; not absolute proof of authenticity.", 8)
    )

    content_cmds = ["BT"]
    y = 760
    for text, size in lines:
        if y < 48:
            break
        content_cmds.append(f"/F1 {size} Tf")
        content_cmds.append(f"1 0 0 1 48 {y} Tm")
        content_cmds.append(f"({_pdf_escape(text)}) Tj")
        y -= size + 5
    content_cmds.append("ET")
    stream = "\n".join(content_cmds).encode("latin-1")

    objs = [
        b"1 0 obj << /Type /Catalog /Pages 2 0 R >> endobj\n",
        b"2 0 obj << /Type /Pages /Kids [3 0 R] /Count 1 >> endobj\n",
        b"3 0 obj << /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >> endobj\n",
        b"4 0 obj << /Type /Font /Subtype /Type1 /BaseFont /Helvetica >> endobj\n",
        f"5 0 obj << /Length {len(stream)} >> stream\n".encode("latin-1") + stream + b"\nendstream endobj\n",
    ]
    pdf = bytearray(b"%PDF-1.4\n")
    offsets = [0]
    for obj in objs:
        offsets.append(len(pdf))
        pdf.extend(obj)
    xref_pos = len(pdf)
    pdf.extend(f"xref\n0 {len(offsets)}\n0000000000 65535 f \n".encode("latin-1"))
    for off in offsets[1:]:
        pdf.extend(f"{off:010d} 00000 n \n".encode("latin-1"))
    pdf.extend(
        f"trailer << /Size {len(offsets)} /Root 1 0 R >>\nstartxref\n{xref_pos}\n%%EOF\n".encode("latin-1")
    )
    return bytes(pdf)
