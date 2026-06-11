"""Provider factory — credential row -> EmailProvider instance.

gmail: refresh-token -> access token via the existing Redis-backed cache.
imap: refresh_token_enc holds the Fernet-encrypted app password.
microsoft_graph: refresh_token_enc holds the Fernet-encrypted refresh token.
"""
from __future__ import annotations

from sqlalchemy.orm import Session

from app.email.providers.base import EmailProvider, EmailProviderError
from app.email.providers.gmail import GmailProvider
from app.email.providers.graph import MicrosoftGraphProvider
from app.email.providers.imap import ImapProvider


def build_email_provider(db: Session, credential) -> EmailProvider:
    provider = getattr(credential, "provider", None) or "gmail"
    if provider == "gmail":
        from app.email.services.access_token_cache import (
            get_or_refresh_access_token,
        )

        creds = get_or_refresh_access_token(db, credential.id)
        return GmailProvider(creds)
    if provider == "imap":
        from app.compliance.utils.pii_encryption import decrypt_field

        return ImapProvider(
            host=credential.imap_host,
            port=credential.imap_port or 993,
            username=credential.imap_username or credential.email_address,
            password=decrypt_field(credential.refresh_token_enc),
        )
    if provider == "microsoft_graph":
        from app.compliance.utils.pii_encryption import decrypt_field
        from app.config import settings

        return MicrosoftGraphProvider(
            refresh_token=decrypt_field(credential.refresh_token_enc),
            client_id=settings.MICROSOFT_CLIENT_ID,
            client_secret=settings.MICROSOFT_CLIENT_SECRET,
        )
    raise EmailProviderError(f"unknown email provider '{provider}'")
