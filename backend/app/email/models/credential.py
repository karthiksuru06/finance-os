"""GmailCredential ORM — Phase 15 EMAIL-01, EMAIL-03; multi-provider (0041).

Per D-07: refresh_token_enc stores the provider secret Fernet-encrypted via
app.compliance.utils.pii_encryption (INFRA-06): a Google/Microsoft refresh
token for OAuth providers, the app password for IMAP. Access tokens are
never persisted — derived on demand and cached in Redis.

Per D-09: composite UNIQUE on (user_id, client_id) enforces a single
connected mailbox per user-client pair.

NAMING DEBT: class/table keep the Gmail name despite holding IMAP and
Microsoft Graph rows — renaming the table would churn the RLS policy set
(see migration 0041 docstring).
"""
from __future__ import annotations

from sqlalchemy import (
    CheckConstraint,
    Column,
    DateTime,
    ForeignKey,
    Integer,
    LargeBinary,
    String,
    Text,
    UniqueConstraint,
    func,
)
from sqlalchemy.orm import relationship

from app.database import Base


class GmailCredential(Base):
    __tablename__ = "gmail_credentials"

    STATUS_ACTIVE = "active"
    STATUS_REVOKED = "revoked"
    STATUS_DISABLED = "disabled"

    PROVIDER_GMAIL = "gmail"
    PROVIDER_IMAP = "imap"
    PROVIDER_MICROSOFT_GRAPH = "microsoft_graph"

    id = Column(Integer, primary_key=True, autoincrement=True)
    client_id = Column(
        Integer,
        ForeignKey("compliance_clients.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    user_id = Column(
        Integer,
        ForeignKey("users.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    provider = Column(
        String(16),
        nullable=False,
        server_default="gmail",
    )
    google_account_email = Column(String(254), nullable=True)
    email_address = Column(String(255), nullable=True)
    imap_host = Column(String(255), nullable=True)
    imap_port = Column(Integer, nullable=True)
    imap_username = Column(String(255), nullable=True)
    refresh_token_enc = Column(LargeBinary, nullable=False)
    scopes = Column(Text, nullable=True)
    status = Column(
        String(20),
        nullable=False,
        server_default="active",
    )
    # Back-compat read-only anchor; new code writes sync_cursor only (0041).
    last_history_id = Column(String(64), nullable=True)
    # Opaque provider cursor: Gmail historyId / IMAP "uidvalidity:lastuid" /
    # Graph deltaLink.
    sync_cursor = Column(String(255), nullable=True)
    cadence_minutes = Column(
        Integer,
        nullable=False,
        server_default="15",
    )
    last_scan_at = Column(DateTime(timezone=True), nullable=True)
    created_at = Column(
        DateTime(timezone=True),
        nullable=False,
        server_default=func.now(),
    )
    updated_at = Column(
        DateTime(timezone=True),
        nullable=False,
        server_default=func.now(),
        onupdate=func.now(),
    )

    __table_args__ = (
        UniqueConstraint(
            "user_id",
            "client_id",
            name="uq_gmail_credentials_user_client",
        ),
        CheckConstraint(
            "status IN ('active','revoked','disabled')",
            name="ck_gmail_credentials_status",
        ),
        CheckConstraint(
            "provider IN ('gmail','imap','microsoft_graph')",
            name="ck_gmail_credentials_provider",
        ),
        CheckConstraint(
            "cadence_minutes BETWEEN 5 AND 1440",
            name="ck_gmail_credentials_cadence",
        ),
    )

    filter_rules = relationship(
        "GmailFilterRule",
        back_populates="credential",
        cascade="all, delete-orphan",
    )
    message_logs = relationship(
        "GmailMessageLog",
        back_populates="credential",
        cascade="all, delete-orphan",
    )
    fetch_logs = relationship(
        "GmailFetchLog",
        back_populates="credential",
        cascade="all, delete-orphan",
    )

    def __repr__(self) -> str:
        return (
            f"<GmailCredential(id={self.id}, user_id={self.user_id}, "
            f"client_id={self.client_id}, status='{self.status}')>"
        )
