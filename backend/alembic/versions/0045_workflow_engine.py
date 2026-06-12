"""Workflow automation engine: compliance_workflow_rules + _runs.

Rules are tenant data (client_id, NULL = firm-wide) evaluated against
notice events by workflow_engine. Runs are the execution audit trail.
RLS follows the 0033/0044 idiom; the tenant_isolation policy includes the
client_id IS NULL arm so firm-wide rules are visible to every member —
deliberate single-firm semantics, not a tenancy hole.
"""
from alembic import op


revision = "0045_workflow_engine"
down_revision = "0044_knowledge_chunks_pgvector"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.execute("""
    CREATE TABLE compliance_workflow_rules (
        id SERIAL PRIMARY KEY,
        client_id INTEGER REFERENCES compliance_clients(id) ON DELETE CASCADE,
        name VARCHAR(200) NOT NULL,
        description TEXT,
        trigger VARCHAR(40) NOT NULL,
        conditions JSONB NOT NULL DEFAULT '{}'::jsonb,
        actions JSONB NOT NULL DEFAULT '[]'::jsonb,
        enabled BOOLEAN NOT NULL DEFAULT true,
        created_by_user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
        last_run_at TIMESTAMPTZ,
        created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
        CONSTRAINT ck_workflow_rule_trigger CHECK (
            trigger IN ('notice_created', 'notice_status_changed', 'deadline_within')
        )
    )
    """)
    op.execute(
        "CREATE INDEX ix_compliance_workflow_rules_client_id ON compliance_workflow_rules (client_id)"
    )
    op.execute(
        "CREATE INDEX ix_compliance_workflow_rules_trigger ON compliance_workflow_rules (trigger)"
    )

    op.execute("""
    CREATE TABLE compliance_workflow_runs (
        id BIGSERIAL PRIMARY KEY,
        rule_id INTEGER NOT NULL REFERENCES compliance_workflow_rules(id) ON DELETE CASCADE,
        notice_id INTEGER REFERENCES compliance_notices(id) ON DELETE SET NULL,
        client_id INTEGER,
        trigger VARCHAR(40) NOT NULL,
        status VARCHAR(20) NOT NULL,
        result JSONB,
        error TEXT,
        created_at TIMESTAMPTZ NOT NULL DEFAULT now()
    )
    """)
    op.execute(
        "CREATE INDEX ix_compliance_workflow_runs_rule_id ON compliance_workflow_runs (rule_id)"
    )
    op.execute(
        "CREATE INDEX ix_compliance_workflow_runs_notice_id ON compliance_workflow_runs (notice_id)"
    )
    op.execute(
        "CREATE INDEX ix_compliance_workflow_runs_client_id ON compliance_workflow_runs (client_id)"
    )

    # RLS follows the 0033/0044 idiom exactly: tenant_isolation covers
    # reads AND writes for the active client (plus firm-wide NULL rows);
    # cross-client portfolio access is a SEPARATE, SELECT-ONLY policy gated
    # on is_cross_client_eligible — cross-client mode must never grant
    # writes into other tenants' automation.
    for table, seq in (
        ("compliance_workflow_rules", "compliance_workflow_rules_id_seq"),
        ("compliance_workflow_runs", "compliance_workflow_runs_id_seq"),
    ):
        op.execute(f"""
        DO $do$
        BEGIN
            IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'app_runtime') THEN
                EXECUTE 'ALTER TABLE {table} ENABLE ROW LEVEL SECURITY';
                EXECUTE 'ALTER TABLE {table} FORCE ROW LEVEL SECURITY';
                EXECUTE 'GRANT SELECT, INSERT, UPDATE, DELETE ON {table} TO app_runtime';
                EXECUTE 'GRANT USAGE, SELECT ON SEQUENCE {seq} TO app_runtime';
                EXECUTE 'DROP POLICY IF EXISTS tenant_isolation ON {table}';
                EXECUTE $policy$
                CREATE POLICY tenant_isolation ON {table}
                AS PERMISSIVE FOR ALL TO app_runtime
                USING (
                    client_id IS NULL
                    OR client_id = NULLIF(current_setting('app.current_client_id', true), '')::int
                )
                WITH CHECK (
                    client_id IS NULL
                    OR client_id = NULLIF(current_setting('app.current_client_id', true), '')::int
                )
                $policy$;
            END IF;
        END $do$;
        """)
        op.execute(f"""
        DO $do$
        BEGIN
            IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'app_runtime')
               AND EXISTS (
                   SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
                   WHERE n.nspname = 'public' AND p.proname = 'is_cross_client_eligible'
               ) THEN
                EXECUTE 'DROP POLICY IF EXISTS cross_client_view ON {table}';
                EXECUTE $policy$
                CREATE POLICY cross_client_view ON {table}
                AS PERMISSIVE FOR SELECT TO app_runtime
                USING (
                    current_setting('app.cross_client_mode', true) = 'true'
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
    op.execute("DROP TABLE IF EXISTS compliance_workflow_runs")
    op.execute("DROP TABLE IF EXISTS compliance_workflow_rules")
