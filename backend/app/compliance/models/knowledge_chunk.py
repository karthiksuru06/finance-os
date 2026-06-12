"""Semantic-search knowledge chunks (migration 0044).

One row per embedded text chunk, sourced from either a compliance notice or
a document. The table honors the platform's ASYMMETRIC tenancy contract:

  * notice chunks  -> client_id (RLS tenant isolation, like compliance_notices)
  * document chunks -> owner_user_id (app-layer scoping, like documents,
    widened to shared users via document_permissions in both the RLS policy
    and the explicit query predicates)

The ck_knowledge_chunk_scope CHECK makes an unscoped chunk unrepresentable.
embedding_model is stored per row so a model migration can re-embed lazily:
queries filter on the active model and the backfill script replaces stale rows.
"""
from sqlalchemy import (
    BigInteger,
    CheckConstraint,
    Column,
    DateTime,
    ForeignKey,
    Index,
    Integer,
    String,
    Text,
    UniqueConstraint,
    func,
)
from sqlalchemy.dialects.postgresql import JSONB
from pgvector.sqlalchemy import Vector

from app.database import Base


class KnowledgeChunk(Base):
    __tablename__ = "compliance_knowledge_chunks"

    id = Column(BigInteger, primary_key=True, autoincrement=True)
    source_type = Column(String(20), nullable=False)  # 'notice' | 'document'
    source_id = Column(Integer, nullable=False)
    chunk_index = Column(Integer, nullable=False, default=0)
    client_id = Column(
        Integer,
        ForeignKey("compliance_clients.id", ondelete="CASCADE"),
        nullable=True,
        index=True,
    )
    owner_user_id = Column(
        Integer,
        ForeignKey("users.id", ondelete="CASCADE"),
        nullable=True,
        index=True,
    )
    content = Column(Text, nullable=False)
    # 768 is a schema fact, not configuration: both supported embedding models
    # (nomic-embed-text, text-embedding-3-small@dimensions=768) emit 768 dims.
    embedding = Column(Vector(768), nullable=False)
    embedding_model = Column(String(100), nullable=False)
    extra = Column(JSONB, nullable=True)
    created_at = Column(DateTime(timezone=True), server_default=func.now(), nullable=False)

    __table_args__ = (
        UniqueConstraint(
            "source_type", "source_id", "chunk_index", name="uq_knowledge_chunk_source"
        ),
        CheckConstraint(
            "(source_type = 'notice' AND client_id IS NOT NULL) "
            "OR (source_type = 'document' AND owner_user_id IS NOT NULL)",
            name="ck_knowledge_chunk_scope",
        ),
        Index("idx_knowledge_chunks_source", "source_type", "source_id"),
    )

    def __repr__(self):
        return (
            f"<KnowledgeChunk(id={self.id}, source={self.source_type}:{self.source_id}, "
            f"chunk={self.chunk_index}, model='{self.embedding_model}')>"
        )
