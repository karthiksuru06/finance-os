"""Allow 'openai' in the ai_credentials provider check constraint.

Revision ID: 0042_ai_credentials_allow_openai
Revises: 0041_email_multi_provider
Create Date: 2026-06-11

Why:
    The Pydantic boundary (AICredentialCreate.provider, schemas/ai.py) accepts
    Literal["anthropic", "google", "openai"] and the adapter factory
    (ai_providers.build_provider) supports OpenAI, but the DB check constraint
    from migration 0032 was never relaxed past ('anthropic', 'google'). A
    tenant saving an OpenAI BYOK key passed API validation and then failed on
    INSERT with a check-constraint violation. Drop + recreate the constraint
    with 'openai' included, matching the ORM (models/ai_credential.py).

    downgrade() removes any persisted 'openai' rows first — the narrower
    constraint cannot be recreated while rows violating it exist. Affected
    tenants fall back to the server-default provider (resolve_credential)
    until they re-save a key, so no AI surface hard-breaks.
"""
from alembic import op


revision = "0042_ai_credentials_allow_openai"
down_revision = "0041_email_multi_provider"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.drop_constraint(
        "ck_ai_credentials_provider", "ai_credentials", type_="check"
    )
    op.create_check_constraint(
        "ck_ai_credentials_provider",
        "ai_credentials",
        "provider IN ('anthropic', 'google', 'openai')",
    )


def downgrade() -> None:
    op.execute("DELETE FROM ai_credentials WHERE provider = 'openai'")
    op.drop_constraint(
        "ck_ai_credentials_provider", "ai_credentials", type_="check"
    )
    op.create_check_constraint(
        "ck_ai_credentials_provider",
        "ai_credentials",
        "provider IN ('anthropic', 'google')",
    )
