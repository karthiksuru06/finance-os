"""Provider interface for the Email Intelligence layer.

All providers return NormalizedMessage / NormalizedAttachment and raise the
typed exceptions below so the scanner can distinguish revoked-credential
failures (EmailAuthError -> revoke + alert) from transient provider faults
(EmailProviderError -> APScheduler retry).

D-34 still applies downstream: message bodies live only in Python frames;
providers never persist anything.
"""
from __future__ import annotations

import html
import re
from abc import ABC, abstractmethod
from dataclasses import dataclass, field
from datetime import datetime


class EmailAuthError(Exception):
    """Credential is invalid/revoked (OAuth 401/403, IMAP login failure)."""


class EmailProviderError(Exception):
    """Non-auth provider failure (network, 5xx, malformed response)."""


@dataclass
class NormalizedAttachment:
    attachment_id: str
    filename: str
    size: int
    mime_type: str


@dataclass
class NormalizedMessage:
    provider_message_id: str
    thread_id: str | None
    sender: str
    subject: str
    body_text: str
    received_at: datetime | None
    attachments: list[NormalizedAttachment] = field(default_factory=list)


_TAG_RE = re.compile(r"<[^>]+>")
_BLOCK_RE = re.compile(r"<(script|style)\b.*?</\1>", re.IGNORECASE | re.DOTALL)


def strip_html(text: str) -> str:
    """Best-effort HTML -> plain text for classification (not for display)."""
    if not text:
        return ""
    text = _BLOCK_RE.sub(" ", text)
    text = _TAG_RE.sub(" ", text)
    text = html.unescape(text)
    return re.sub(r"\s+", " ", text).strip()


class EmailProvider(ABC):
    """Mailbox access behind an opaque incremental-sync cursor."""

    @abstractmethod
    def fetch_new_messages(
        self, cursor: str | None
    ) -> tuple[list[NormalizedMessage], str | None]:
        """Return (new messages since cursor, new cursor).

        cursor=None means first scan; providers anchor a fresh cursor.
        A None new-cursor means "keep the previous cursor".
        """

    @abstractmethod
    def fetch_attachment(
        self, provider_message_id: str, attachment_id: str
    ) -> bytes:
        """Return raw attachment bytes."""

    @abstractmethod
    def read_message(self, provider_message_id: str) -> NormalizedMessage:
        """Fetch a single message on demand (view-source endpoint)."""

    def apply_label(self, provider_message_id: str, label: str) -> None:
        """Optional provider-side tagging. Default no-op (IMAP/Graph)."""
        return None
