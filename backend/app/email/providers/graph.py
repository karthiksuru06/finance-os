"""Microsoft Graph provider — refresh-token grant + inbox delta query.

Cursor = the @odata.deltaLink returned by the previous delta round; first
run starts a fresh delta query (Graph then returns the current inbox
contents, deduplicated downstream by the message-log UNIQUE constraint).
"""
from __future__ import annotations

import base64
import logging
from datetime import datetime

import httpx

from app.email.providers.base import (
    EmailAuthError,
    EmailProvider,
    EmailProviderError,
    NormalizedAttachment,
    NormalizedMessage,
    strip_html,
)

logger = logging.getLogger(__name__)

TOKEN_URL = "https://login.microsoftonline.com/common/oauth2/v2.0/token"
GRAPH_BASE = "https://graph.microsoft.com/v1.0"
SCOPES = "Mail.Read offline_access"


def _parse_graph_datetime(value: str | None) -> datetime | None:
    if not value:
        return None
    try:
        return datetime.fromisoformat(value.replace("Z", "+00:00"))
    except ValueError:
        return None


class MicrosoftGraphProvider(EmailProvider):
    def __init__(
        self,
        *,
        refresh_token: str,
        client_id: str,
        client_secret: str,
        timeout: float = 20.0,
    ) -> None:
        self._refresh_token = refresh_token
        self._client_id = client_id
        self._client_secret = client_secret
        self._timeout = timeout
        self._access_token: str | None = None

    def _token(self) -> str:
        if self._access_token:
            return self._access_token
        with httpx.Client(timeout=self._timeout) as client:
            resp = client.post(
                TOKEN_URL,
                data={
                    "grant_type": "refresh_token",
                    "refresh_token": self._refresh_token,
                    "client_id": self._client_id,
                    "client_secret": self._client_secret,
                    "scope": SCOPES,
                },
            )
        if resp.status_code in (400, 401):
            # invalid_grant / consent revoked — reconnect required
            raise EmailAuthError(
                f"graph token refresh failed: HTTP {resp.status_code}"
            )
        if resp.status_code != 200:
            raise EmailProviderError(
                f"graph token refresh failed: HTTP {resp.status_code}"
            )
        token = resp.json().get("access_token")
        if not token:
            raise EmailProviderError("graph token response missing access_token")
        self._access_token = token
        return token

    def _get(self, url: str) -> dict:
        with httpx.Client(timeout=self._timeout) as client:
            resp = client.get(
                url, headers={"Authorization": f"Bearer {self._token()}"}
            )
        if resp.status_code == 401:
            raise EmailAuthError("graph HTTP 401")
        if resp.status_code >= 400:
            raise EmailProviderError(f"graph HTTP {resp.status_code}")
        return resp.json()

    def _list_attachments(self, message_id: str) -> list[NormalizedAttachment]:
        data = self._get(f"{GRAPH_BASE}/me/messages/{message_id}/attachments")
        out: list[NormalizedAttachment] = []
        for att in data.get("value", []):
            if not att.get("@odata.type", "").endswith("fileAttachment"):
                continue
            out.append(
                NormalizedAttachment(
                    attachment_id=att.get("id", ""),
                    filename=att.get("name", ""),
                    size=att.get("size") or 0,
                    mime_type=att.get("contentType") or "",
                )
            )
        return out

    def _normalize(self, item: dict) -> NormalizedMessage:
        body = item.get("body") or {}
        content = body.get("content") or item.get("bodyPreview") or ""
        if (body.get("contentType") or "").lower() == "html":
            content = strip_html(content)
        from_addr = (item.get("from") or {}).get("emailAddress") or {}
        address = from_addr.get("address", "")
        name = from_addr.get("name", "")
        sender = f"{name} <{address}>" if name and address else address
        message_id = item.get("id", "")
        attachments: list[NormalizedAttachment] = []
        if item.get("hasAttachments") and message_id:
            try:
                attachments = self._list_attachments(message_id)
            except EmailProviderError as e:
                logger.warning("graph attachment listing failed: %s", e)
        return NormalizedMessage(
            provider_message_id=message_id,
            thread_id=item.get("conversationId"),
            sender=sender,
            subject=item.get("subject") or "",
            # D-34: body lives only in this Python frame
            body_text=content,
            received_at=_parse_graph_datetime(item.get("receivedDateTime")),
            attachments=attachments,
        )

    def fetch_new_messages(
        self, cursor: str | None
    ) -> tuple[list[NormalizedMessage], str | None]:
        url: str | None = (
            cursor or f"{GRAPH_BASE}/me/mailFolders/inbox/messages/delta"
        )
        messages: list[NormalizedMessage] = []
        delta_link: str | None = None
        while url:
            data = self._get(url)
            for item in data.get("value", []):
                if item.get("@removed"):
                    continue
                messages.append(self._normalize(item))
            delta_link = data.get("@odata.deltaLink") or delta_link
            url = data.get("@odata.nextLink")
        return messages, delta_link or cursor

    def read_message(self, provider_message_id: str) -> NormalizedMessage:
        item = self._get(f"{GRAPH_BASE}/me/messages/{provider_message_id}")
        return self._normalize(item)

    def fetch_attachment(
        self, provider_message_id: str, attachment_id: str
    ) -> bytes:
        att = self._get(
            f"{GRAPH_BASE}/me/messages/{provider_message_id}"
            f"/attachments/{attachment_id}"
        )
        content = att.get("contentBytes")
        if not content:
            raise EmailProviderError(
                f"graph attachment {attachment_id} has no contentBytes"
            )
        return base64.b64decode(content)
