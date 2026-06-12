"""Embedding ingestion for semantic search (compliance_knowledge_chunks).

Contract:
  * FAIL-OPEN. A dead embedding backend degrades search to keyword-only;
    it must never block notice creation or document processing. Every
    public function catches its own errors, logs, and returns 0/None.
  * Call AFTER the business transaction commits. These functions commit
    (and on failure roll back) the session themselves; calling them with
    uncommitted business rows in the session would sweep those into the
    chunk transaction.
  * Idempotent per source: delete-then-insert under the active model, so
    re-indexing after edits or a model switch converges.
"""
import structlog
from sqlalchemy import delete
from sqlalchemy.exc import SQLAlchemyError

from app.config import settings
from app.compliance.models.knowledge_chunk import KnowledgeChunk
from app.compliance.services.embedding_providers import (
    DEFAULT_MODELS,
    EmbeddingError,
    build_embedding_provider,
)
from app.compliance.services.knowledge_chunker import chunk_text

logger = structlog.stdlib.get_logger()


def active_model() -> str:
    provider = (settings.EMBEDDING_PROVIDER or "ollama").lower()
    return settings.EMBEDDING_MODEL or DEFAULT_MODELS.get(provider, "unknown")


def _render(value, depth: int = 0) -> str:
    """Flatten JSONB payloads (extracted_fields, NER output) into indexable lines."""
    if value is None or depth > 3:
        return ""
    if isinstance(value, dict):
        parts = []
        for k, v in value.items():
            rendered = _render(v, depth + 1)
            if rendered:
                parts.append(f"{k}: {rendered}" if depth else f"{k}: {rendered}")
        return "; ".join(parts)
    if isinstance(value, (list, tuple)):
        return ", ".join(filter(None, (_render(v, depth + 1) for v in value)))
    return str(value)


def _notice_text(notice) -> str:
    lines = [
        f"{notice.authority} notice {notice.notice_number}",
        f"Status: {notice.status}; Risk tier: {notice.risk_tier or 'unscored'}",
    ]
    if notice.legal_sections:
        lines.append(f"Legal sections: {_render(notice.legal_sections)}")
    dates = []
    for label, val in (
        ("Received", notice.received_date),
        ("Response deadline", notice.response_deadline),
        ("Hearing", notice.hearing_date),
        ("Compliance date", notice.compliance_date),
        ("Appeal deadline", notice.appeal_deadline),
    ):
        if val:
            dates.append(f"{label}: {val}")
    if dates:
        lines.append("; ".join(dates))
    amounts = []
    for label, val in (
        ("Tax demand", notice.tax_demand),
        ("Interest", notice.interest),
        ("Penalty", notice.penalty),
        ("Total liability", notice.total_liability),
    ):
        if val is not None:
            amounts.append(f"{label}: {val}")
    if amounts:
        lines.append("; ".join(amounts))
    if notice.extracted_fields:
        lines.append(_render(notice.extracted_fields))
    if notice.ner_extracted_fields:
        lines.append(_render(notice.ner_extracted_fields))
    return "\n\n".join(filter(None, lines))


def _document_text(document) -> str:
    category = getattr(document.category, "value", document.category)
    header = f"Document: {document.original_filename} (category: {category})"
    body = document.extracted_text or ""
    return f"{header}\n\n{body}"


def delete_for_source(db, source_type: str, source_id: int) -> None:
    db.execute(
        delete(KnowledgeChunk).where(
            KnowledgeChunk.source_type == source_type,
            KnowledgeChunk.source_id == source_id,
        )
    )


def _index(
    db,
    *,
    source_type: str,
    source_id: int,
    text: str,
    client_id: int | None = None,
    owner_user_id: int | None = None,
    extra: dict | None = None,
) -> int:
    if not settings.SEMANTIC_SEARCH_ENABLED:
        return 0
    chunks = chunk_text(text)
    model = active_model()
    if chunks:
        try:
            vectors = build_embedding_provider().embed(chunks)
        except EmbeddingError as exc:
            logger.warning(
                "embedding_skipped",
                source=f"{source_type}:{source_id}",
                model=model,
                error=str(exc),
            )
            return 0
    else:
        vectors = []
    try:
        delete_for_source(db, source_type, source_id)
        for i, (content, vector) in enumerate(zip(chunks, vectors)):
            db.add(
                KnowledgeChunk(
                    source_type=source_type,
                    source_id=source_id,
                    chunk_index=i,
                    client_id=client_id,
                    owner_user_id=owner_user_id,
                    content=content,
                    embedding=vector,
                    embedding_model=model,
                    extra=extra,
                )
            )
        db.commit()
    except SQLAlchemyError as exc:
        db.rollback()
        logger.warning(
            "knowledge_index_write_failed",
            source=f"{source_type}:{source_id}",
            error=str(exc),
        )
        return 0
    return len(chunks)


def index_notice(db, notice) -> int:
    return _index(
        db,
        source_type="notice",
        source_id=notice.id,
        text=_notice_text(notice),
        client_id=notice.client_id,
        extra={
            "authority": notice.authority,
            "notice_number": notice.notice_number,
            "risk_tier": notice.risk_tier,
        },
    )


def index_document(db, document) -> int:
    category = getattr(document.category, "value", document.category)
    return _index(
        db,
        source_type="document",
        source_id=document.id,
        text=_document_text(document),
        owner_user_id=document.user_id,
        extra={"filename": document.original_filename, "category": str(category)},
    )


def embed_query(text: str) -> list[float] | None:
    """Embed a search query; None means 'fall back to keyword-only'."""
    if not settings.SEMANTIC_SEARCH_ENABLED or not text.strip():
        return None
    try:
        return build_embedding_provider().embed([text])[0]
    except EmbeddingError as exc:
        logger.warning("query_embedding_failed", error=str(exc))
        return None
