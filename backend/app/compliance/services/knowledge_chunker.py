"""Deterministic paragraph chunker for the embedding pipeline.

Pure function, no model dependency: the same text always yields the same
chunks, so re-indexing is idempotent and the UNIQUE(source_type, source_id,
chunk_index) constraint can do its job.
"""

MAX_CHARS = 1200
OVERLAP = 200
# Below this, a fragment carries no retrievable signal and just pollutes
# nearest-neighbor results.
MIN_CHUNK_CHARS = 20


def chunk_text(text: str, max_chars: int = MAX_CHARS, overlap: int = OVERLAP) -> list[str]:
    if not text:
        return []
    normalized = text.replace("\r\n", "\n").replace("\r", "\n").strip()
    if len(normalized) < MIN_CHUNK_CHARS:
        return []

    paragraphs = [p.strip() for p in normalized.split("\n\n") if p.strip()]
    chunks: list[str] = []
    buffer = ""

    def flush() -> None:
        nonlocal buffer
        if len(buffer.strip()) >= MIN_CHUNK_CHARS:
            chunks.append(buffer.strip())
        buffer = ""

    for para in paragraphs:
        if len(para) > max_chars:
            flush()
            # Window-slice oversized paragraphs; the overlap keeps sentences
            # that straddle a boundary retrievable from both sides.
            step = max(max_chars - overlap, 1)
            for start in range(0, len(para), step):
                piece = para[start : start + max_chars].strip()
                if len(piece) >= MIN_CHUNK_CHARS:
                    chunks.append(piece)
                if start + max_chars >= len(para):
                    break
            continue
        if buffer and len(buffer) + len(para) + 2 > max_chars:
            flush()
        buffer = f"{buffer}\n\n{para}" if buffer else para
    flush()
    return chunks
