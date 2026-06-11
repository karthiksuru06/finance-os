"""Email multi-provider columns on gmail_credentials.

Revision ID: 0041_email_multi_provider
Revises: 0040_audit_logs_rls_policies
Create Date: 2026-06-11

Adds provider discrimination (gmail | imap | microsoft_graph) plus IMAP
connection fields and an opaque sync_cursor to gmail_credentials, then
backfills sync_cursor from last_history_id so existing Gmail credentials
resume incrementally after deploy. last_history_id is retained for
back-compat reads; new code writes sync_cursor only.

NAMING DEBT: table names keep their gmail_ prefix (gmail_credentials,
gmail_message_log, gmail_fetch_log, gmail_filter_rules) even though rows
may now belong to IMAP or Microsoft Graph mailboxes. Renaming would force
a churn of the Phase 9/15 RLS policies (tenant_isolation +
cross_client_view are bound per-table) for zero behavioral gain; revisit
if/when an RLS policy rewrite is otherwise scheduled.
"""
from alembic import op
import sqlalchemy as sa


revision = "0041_email_multi_provider"
down_revision = "0040_audit_logs_rls_policies"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column(
        "gmail_credentials",
        sa.Column(
            "provider",
            sa.String(16),
            nullable=False,
            server_default="gmail",
        ),
    )
    op.add_column(
        "gmail_credentials",
        sa.Column("imap_host", sa.String(255), nullable=True),
    )
    op.add_column(
        "gmail_credentials",
        sa.Column("imap_port", sa.Integer, nullable=True),
    )
    op.add_column(
        "gmail_credentials",
        sa.Column("imap_username", sa.String(255), nullable=True),
    )
    op.add_column(
        "gmail_credentials",
        sa.Column("email_address", sa.String(255), nullable=True),
    )
    op.add_column(
        "gmail_credentials",
        sa.Column("sync_cursor", sa.String(255), nullable=True),
    )
    # Existing Gmail credentials keep their incremental anchor.
    op.execute(
        "UPDATE gmail_credentials "
        "SET sync_cursor = last_history_id "
        "WHERE last_history_id IS NOT NULL"
    )
    op.create_check_constraint(
        "ck_gmail_credentials_provider",
        "gmail_credentials",
        "provider IN ('gmail','imap','microsoft_graph')",
    )


def downgrade() -> None:
    op.drop_constraint(
        "ck_gmail_credentials_provider",
        "gmail_credentials",
        type_="check",
    )
    op.drop_column("gmail_credentials", "sync_cursor")
    op.drop_column("gmail_credentials", "email_address")
    op.drop_column("gmail_credentials", "imap_username")
    op.drop_column("gmail_credentials", "imap_port")
    op.drop_column("gmail_credentials", "imap_host")
    op.drop_column("gmail_credentials", "provider")
