"""Backfill semantic-search embeddings for existing notices and documents.

Idempotent — skips sources that already have chunks under the ACTIVE
embedding model (knowledge_index_service.active_model()), so it doubles as
the migration path after switching EMBEDDING_PROVIDER/EMBEDDING_MODEL:
stale-model chunks are replaced, current-model chunks are left alone.
Use --force to re-embed everything.

Run inside the backend container:
    docker compose exec backend python /app/scripts/backfill_embeddings.py [--force]
"""
import argparse
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from sqlalchemy import select  # noqa: E402

from app.compliance.middleware.tenant_context import (  # noqa: E402
    set_tenant_context_for_celery,
)
from app.compliance.models.knowledge_chunk import KnowledgeChunk  # noqa: E402
from app.compliance.models.notice import ComplianceNotice  # noqa: E402
from app.compliance.services import knowledge_index_service  # noqa: E402
from app.database import SessionLocal  # noqa: E402
from app.models.document import Document, DocumentStatus  # noqa: E402


def _has_current_chunks(db, source_type: str, source_id: int, model: str) -> bool:
    stmt = (
        select(KnowledgeChunk.id)
        .where(
            KnowledgeChunk.source_type == source_type,
            KnowledgeChunk.source_id == source_id,
            KnowledgeChunk.embedding_model == model,
        )
        .limit(1)
    )
    return db.execute(stmt).first() is not None


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--force", action="store_true", help="re-embed even current-model sources")
    args = parser.parse_args()

    # System-wide maintenance crosses every tenant; per-row narrowing below.
    set_tenant_context_for_celery(client_id=None, user_id=None, cross_mode=True)
    db = SessionLocal()
    model = knowledge_index_service.active_model()
    done = skipped = failed = 0
    try:
        notice_ids = [r[0] for r in db.execute(select(ComplianceNotice.id)).all()]
        for nid in notice_ids:
            notice = db.get(ComplianceNotice, nid)
            set_tenant_context_for_celery(
                client_id=notice.client_id, user_id=None, cross_mode=False
            )
            if not args.force and _has_current_chunks(db, "notice", nid, model):
                skipped += 1
                continue
            chunks = knowledge_index_service.index_notice(db, notice)
            done += 1 if chunks else 0
            failed += 0 if chunks else 1
            set_tenant_context_for_celery(client_id=None, user_id=None, cross_mode=True)

        set_tenant_context_for_celery(client_id=None, user_id=None, cross_mode=True)
        doc_ids = [
            r[0]
            for r in db.execute(
                select(Document.id).where(Document.status == DocumentStatus.COMPLETED)
            ).all()
        ]
        for did in doc_ids:
            doc = db.get(Document, did)
            if not args.force and _has_current_chunks(db, "document", did, model):
                skipped += 1
                continue
            chunks = knowledge_index_service.index_document(db, doc)
            done += 1 if chunks else 0
            failed += 0 if chunks else 1
    finally:
        db.close()

    print(f"model={model} indexed={done} skipped={skipped} empty_or_failed={failed}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
