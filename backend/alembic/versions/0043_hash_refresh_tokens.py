"""Hash refresh tokens at rest (SHA-256 hexdigest).

Why:
    refresh_tokens.token (and the rotation pointer replaced_by) stored the
    opaque token in PLAINTEXT, so a database read compromise yielded live
    7-day sessions. The application now writes/looks up
    sha256(token).hexdigest() (app.utils.security.hash_refresh_token); this
    migration converts every pre-existing row in place so outstanding
    sessions keep working across the deploy.

Safety:
    - Hashing is done in Python batches (keyset pagination on id), so no
      pgcrypto/digest() extension is required and memory stays bounded.
    - Idempotent: a value that is already a 64-char lowercase hex string is
      skipped, so re-running the migration cannot double-hash. Legacy
      plaintext tokens are token_urlsafe(64) (~86 chars, contains '-'/'_'),
      so the heuristic cannot misclassify them.
    - Uniqueness of token is preserved (SHA-256 of distinct inputs).
    - Column length: both columns are VARCHAR(500) >= 64 since the initial
      schema; a defensive check widens them if a fork ever narrowed them.
    - Downgrade is a deliberate no-op: hashes cannot be reversed. Running
      pre-0043 code against hashed rows just fails token lookup (401),
      forcing re-login — degraded, never insecure.
"""
import hashlib
import string

import sqlalchemy as sa
from alembic import op

revision = "0043_hash_refresh_tokens"
down_revision = "0042_ai_credentials_allow_openai"
branch_labels = None
depends_on = None

_BATCH_SIZE = 500
_HEX_DIGITS = set(string.hexdigits.lower())


def _is_sha256_hex(value: str) -> bool:
    return len(value) == 64 and set(value) <= _HEX_DIGITS


def _hash(value: str) -> str:
    return hashlib.sha256(value.encode("utf-8")).hexdigest()


def _ensure_min_length(bind, column: str) -> None:
    row = bind.execute(
        sa.text(
            "SELECT character_maximum_length FROM information_schema.columns "
            "WHERE table_name = 'refresh_tokens' AND column_name = :col"
        ),
        {"col": column},
    ).fetchone()
    # NULL max length means TEXT/unbounded — fine.
    if row is not None and row[0] is not None and row[0] < 64:
        op.alter_column(
            "refresh_tokens",
            column,
            type_=sa.String(500),
            existing_nullable=(column == "replaced_by"),
        )


def upgrade() -> None:
    bind = op.get_bind()

    _ensure_min_length(bind, "token")
    _ensure_min_length(bind, "replaced_by")

    last_id = 0
    while True:
        rows = bind.execute(
            sa.text(
                "SELECT id, token, replaced_by FROM refresh_tokens "
                "WHERE id > :last_id ORDER BY id LIMIT :limit"
            ),
            {"last_id": last_id, "limit": _BATCH_SIZE},
        ).fetchall()
        if not rows:
            break
        for row_id, token, replaced_by in rows:
            last_id = row_id
            updates = {}
            if token and not _is_sha256_hex(token):
                updates["token"] = _hash(token)
            if replaced_by and not _is_sha256_hex(replaced_by):
                updates["replaced_by"] = _hash(replaced_by)
            if not updates:
                continue
            set_clause = ", ".join(f"{col} = :{col}" for col in updates)
            bind.execute(
                sa.text(
                    f"UPDATE refresh_tokens SET {set_clause} WHERE id = :row_id"
                ),
                {**updates, "row_id": row_id},
            )


def downgrade() -> None:
    # Irreversible data migration: SHA-256 cannot be undone. Intentionally a
    # no-op so downgrades through this revision don't block; pre-0043 code
    # will simply fail to match hashed tokens (users must sign in again).
    pass
