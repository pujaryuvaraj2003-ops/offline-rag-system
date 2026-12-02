import re
from dataclasses import dataclass
from typing import Any, Dict, List, Optional

from app.ingestion.extractor import ExtractedSegment


@dataclass
class TextChunk:
    chunk_id: str
    text: str
    metadata: Dict[str, Any]


def _split_long_text(text: str, chunk_size: int, chunk_overlap: int) -> List[str]:
    """Split text cleanly along paragraph, line, or sentence boundaries."""
    text = text.strip()
    if not text:
        return []
    if len(text) <= chunk_size:
        return [text]

    # Tokenize into natural units (paragraphs first, then sentences if a paragraph exceeds chunk_size)
    paragraphs = [p.strip() for p in re.split(r"\n\s*\n", text) if p.strip()]
    units: List[str] = []
    for para in paragraphs:
        if len(para) <= chunk_size:
            units.append(para)
        else:
            sentences = [s.strip() for s in re.split(r"(?<=[.!?])\s+|\n", para) if s.strip()]
            for sent in sentences:
                if len(sent) <= chunk_size:
                    units.append(sent)
                else:
                    # Hard word-safe split for oversized lines (e.g. minified HTML/logs)
                    start = 0
                    while start < len(sent):
                        end = min(len(sent), start + chunk_size)
                        if end < len(sent):
                            space_idx = sent.rfind(" ", start, end)
                            if space_idx > start + int(chunk_size * 0.4):
                                end = space_idx
                        piece = sent[start:end].strip()
                        if piece:
                            units.append(piece)
                        if end >= len(sent):
                            break
                        start = max(end - chunk_overlap, start + 1)

    chunks: List[str] = []
    current_parts: List[str] = []
    current_len = 0

    for unit in units:
        sep_len = 2 if current_parts else 0
        if current_len + sep_len + len(unit) <= chunk_size:
            current_parts.append(unit)
            current_len += sep_len + len(unit)
        else:
            if current_parts:
                chunks.append("\n\n".join(current_parts))
                # Build overlap tail from previous chunk
                if chunk_overlap > 0:
                    overlap_parts: List[str] = []
                    ov_len = 0
                    for prev_unit in reversed(current_parts):
                        add_len = len(prev_unit) + (2 if overlap_parts else 0)
                        if ov_len + add_len <= chunk_overlap:
                            overlap_parts.insert(0, prev_unit)
                            ov_len += add_len
                        else:
                            break
                    current_parts = overlap_parts
                    current_len = ov_len
                else:
                    current_parts = []
                    current_len = 0

            sep_len = 2 if current_parts else 0
            if current_len + sep_len + len(unit) <= chunk_size:
                current_parts.append(unit)
                current_len += sep_len + len(unit)
            else:
                if current_parts:
                    chunks.append("\n\n".join(current_parts))
                current_parts = [unit]
                current_len = len(unit)

    if current_parts:
        chunks.append("\n\n".join(current_parts))

    return chunks


def build_chunks(
    document_id: str,
    filename: str,
    file_type: str,
    segments: List[ExtractedSegment],
    chunk_size: int = 700,
    chunk_overlap: int = 120,
    modality: str = "document",
) -> List[TextChunk]:
    chunk_overlap = min(chunk_overlap, max(0, chunk_size // 2))
    chunks: List[TextChunk] = []
    chunk_index = 0

    for seg in segments:
        pieces = _split_long_text(seg.text, chunk_size=chunk_size, chunk_overlap=chunk_overlap)
        for piece in pieces:
            meta: Dict[str, Any] = {
                "document_id": document_id,
                "filename": filename,
                "file_type": file_type.lower().lstrip("."),
                "modality": modality,
                "page_number": seg.page_number if seg.page_number is not None else -1,
                "section_heading": seg.section_heading or "",
                "chunk_index": chunk_index,
                "content_type": seg.content_type,
            }
            chunks.append(
                TextChunk(
                    chunk_id=f"{document_id}::chunk_{chunk_index}",
                    text=piece,
                    metadata=meta,
                )
            )
            chunk_index += 1

    return chunks
