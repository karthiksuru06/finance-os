"""Semantic search foundation: pgvector extension + compliance_knowledge_chunks.

Why:
    Unified search is keyword-only (Postgres FTS). This migration adds the
    vector half of hybrid retrieval: one table of embedded text chunks
    sourced from compliance notices and documents, cosine-indexed with HNSW.

    The table mirrors the platform's ASYMMETRIC tenancy contract:
      * notice chunks carry client_id and fall under the same RLS
        tenant-isolation idiom as compliance_notices (0033 pattern);
      * document chunks carry owner_user_id because `documents` is NOT a
        tenant table — visibility is owner-or-shared, widened through
        document_permissions exactly like the explicit predicates in
        unified_search_service.
    The ck_knowledge_chunk_scope CHECK makes an unscoped row unrepresentable.

    embedding vector(768): both supported models emit 768 dims
    (nomic-embed-text natively; text-embedding-3-small via dimensions=768),
    so the column type is a schema fact, not configuration.

Requires:
    The `vector` extension. Dev/CI images use pgvector/pgvector:pg16;
    Supabase ships it. On a bare Postgres install:
        apt install postgresql-16-pgvector  (then re-run this migration)
"""
from alembic import op
from sqlalchemy import exc as sa_exc


revision = "0044_knowledge_chunks_pgvector"
down_revision = "0043_hash_refresh_tokens"
branch_labels = None
depends_on = None


def upgrade() -> None:
    try:
        op.execute("CREATE EXTENSION IF NOT EXISTS vector")
    except (sa_exc.OperationalError, sa_exc.ProgrammingError) as exc:
        raise RuntimeError(
            "The 'vector' PostgreSQL extension is not installed on this server. "
            "Use the pgvector/pgvector:pg16 image (docker-compose does), enable "
            "the extension in Supabase, or `apt install postgresql-16-pgvector`."
        ) from exc

    op.execute("""
    CREATE TABLE compliance_knowledge_chunks (
        id BIGSERIAL PRIMARY KEY,
        source_type VARCHAR(20) NOT NULL,
        source_id INTEGER NOT NULL,
        chunk_index INTEGER NOT NULL DEFAULT 0,
        client_id INTEGER REFERENCES compliance_clients(id) ON DELETE CASCADE,
        owner_user_id INTEGER REFERENCES users(id) ON DELETE CASCADE,
        content TEXT NOT NULL,
        embedding vector(768) NOT NULL,
        embedding_model VARCHAR(100) NOT NULL,
        extra JSONB,
        created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
        CONSTRAINT uq_knowledge_chunk_source
            UNIQUE (source_type, source_id, chunk_index),
        CONSTRAINT ck_knowledge_chunk_scope CHECK (
            (source_type = 'notice' AND client_id IS NOT NULL)
            OR (source_type = 'document' AND owner_user_id IS NOT NULL)
        )
    )
    """)
    op.execute(
        "CREATE INDEX ix_compliance_knowledge_chunks_client_id "
        "ON compliance_knowledge_chunks (client_id)"
    )
    op.execute(
        "CREATE INDEX ix_compliance_knowledge_chunks_owner_user_id "
        "ON compliance_knowledge_chunks (owner_user_id)"
    )
    op.execute(
        "CREATE INDEX idx_knowledge_chunks_source "
        "ON compliance_knowledge_chunks (source_type, source_id)"
    )
    # HNSW over IVFFlat: no training step, so it stays correct as rows arrive
    # (IVFFlat lists built on an empty table never rebalance).
    op.execute(
        "CREATE INDEX idx_knowledge_chunks_embedding ON compliance_knowledge_chunks "
        "USING hnsw (embedding vector_cosine_ops)"
    )

    # RLS + grants, 0033 idiom: guarded so this is a no-op on fresh dev
    # databases that pre-date the app_runtime role.
    op.execute("""
    DO $do$
    BEGIN
        IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'app_runtime') THEN
            EXECUTE 'ALTER TABLE compliance_knowledge_chunks ENABLE ROW LEVEL SECURITY';
            EXECUTE 'ALTER TABLE compliance_knowledge_chunks FORCE ROW LEVEL SECURITY';
            EXECUTE 'GRANT SELECT, INSERT, UPDATE, DELETE ON compliance_knowledge_chunks TO app_runtime';
            EXECUTE 'GRANT USAGE, SELECT ON SEQUENCE compliance_knowledge_chunks_id_seq TO app_runtime';
        END IF;
    END $do$;
    """)

    op.execute("""
    DO $do$
    BEGIN
        IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'app_runtime') THEN
            EXECUTE 'DROP POLICY IF EXISTS tenant_isolation ON compliance_knowledge_chunks';
            EXECUTE $policy$
            CREATE POLICY tenant_isolation ON compliance_knowledge_chunks
            AS PERMISSIVE FOR ALL TO app_runtime
            USING (
                (source_type = 'notice'
                 AND client_id = NULLIF(current_setting('app.current_client_id', true), '')::int)
                OR
                (source_type = 'document' AND (
                    owner_user_id = NULLIF(current_setting('app.user_id', true), '')::int
                    OR EXISTS (
                        SELECT 1 FROM document_permissions dp
                        WHERE dp.document_id = compliance_knowledge_chunks.source_id
                          AND dp.user_id = NULLIF(current_setting('app.user_id', true), '')::int
                    )
                ))
            )
            WITH CHECK (
                (source_type = 'notice'
                 AND client_id = NULLIF(current_setting('app.current_client_id', true), '')::int)
                OR
                (source_type = 'document'
                 AND owner_user_id = NULLIF(current_setting('app.user_id', true), '')::int)
            )
            $policy$;
        END IF;
    END $do$;
    """)

    # Cross-client mode widens NOTICE chunks only — documents are not
    # client-scoped, so cross-client eligibility must not widen them.
    op.execute("""
    DO $do$
    BEGIN
        IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'app_runtime')
           AND EXISTS (
               SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
               WHERE n.nspname = 'public' AND p.proname = 'is_cross_client_eligible'
           ) THEN
            EXECUTE 'DROP POLICY IF EXISTS cross_client_view ON compliance_knowledge_chunks';
            EXECUTE $policy$
            CREATE POLICY cross_client_view ON compliance_knowledge_chunks
            AS PERMISSIVE FOR SELECT TO app_runtime
            USING (
                source_type = 'notice'
                AND current_setting('app.cross_client_mode', true) = 'true'
                AND current_setting('app.user_id', true) IS NOT NULL
                AND current_setting('app.user_id', true) != ''
                AND is_cross_client_eligible(
                    current_setting('app.user_id', true)::int
                )
            )
            $policy$;
        END IF;
    END $do$;
    """)


def downgrade() -> None:
    op.execute("DROP TABLE IF EXISTS compliance_knowledge_chunks")
    # The extension is left installed: other objects may depend on it and
    # dropping it is an operator decision, not a migration side effect.
