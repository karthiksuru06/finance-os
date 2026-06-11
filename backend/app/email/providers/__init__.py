"""Email Intelligence provider abstraction — provider-agnostic ingestion.

Providers normalize Gmail / IMAP / Microsoft Graph mailboxes into
NormalizedMessage objects so the scan + ingest pipeline stays
provider-neutral. Cursors are opaque strings owned by each provider
(Gmail historyId, IMAP "uidvalidity:lastseenuid", Graph deltaLink).
"""
from app.email.providers.base import (
    EmailAuthError,
    EmailProvider,
    EmailProviderError,
    NormalizedAttachment,
    NormalizedMessage,
)
from app.email.providers.factory import build_email_provider

__all__ = [
    "EmailAuthError",
    "EmailProvider",
    "EmailProviderError",
    "NormalizedAttachment",
    "NormalizedMessage",
    "build_email_provider",
]
