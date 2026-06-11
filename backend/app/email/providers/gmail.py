"""Gmail provider — historyId incremental sync moved out of scanner_task.

Cursor = Gmail historyId string. On 404 (history pruned) falls back to a
full 100-message list and re-anchors the cursor from getProfile, mirroring
the original Phase 15 scanner behavior (Pattern 5 / G6).
"""
from __future__ import annotations

import base64
import logging
from datetime import datetime, timezone

from app.email.providers.base import (
    EmailAuthError,
    EmailProvider,
    EmailProviderError,
    NormalizedAttachment,
    NormalizedMessage,
)

logger = logging.getLogger(__name__)


def _b64url_decode(data: str) -> bytes:
    padding = "=" * (-len(data) % 4)
    return base64.urlsafe_b64decode(data + padding)


def _decode_body(payload: dict) -> str:
    """Decode Gmail message payload body. Walks parts recursively."""
    body_data = payload.get("body", {}).get("data")
    if body_data:
        try:
            return _b64url_decode(body_data).decode("utf-8", errors="replace")
        except Exception:
            return ""
    for part in payload.get("parts", []) or []:
        mime = part.get("mimeType", "")
        if mime.startswith("text/"):
            data = part.get("body", {}).get("data")
            if data:
                try:
                    return _b64url_decode(data).decode("utf-8", errors="replace")
                except Exception:
                    continue
        sub_body = _decode_body(part)
        if sub_body:
            return sub_body
    return ""


def _get_header(headers: list[dict], name: str) -> str:
    for h in headers:
        if h.get("name", "").lower() == name.lower():
            return h.get("value", "")
    return ""


def _extract_attachments(payload: dict) -> list[NormalizedAttachment]:
    out: list[NormalizedAttachment] = []

    def _walk(part: dict) -> None:
        if part.get("filename"):
            att_id = part.get("body", {}).get("attachmentId")
            if att_id:
                out.append(
                    NormalizedAttachment(
                        attachment_id=att_id,
                        filename=part["filename"],
                        size=part.get("body", {}).get("size") or 0,
                        mime_type=part.get("mimeType") or "",
                    )
                )
        for sub in part.get("parts", []) or []:
            _walk(sub)

    _walk(payload)
    return out


class GmailProvider(EmailProvider):
    def __init__(self, credentials) -> None:
        from googleapiclient.discovery import build

        self._service = build("gmail", "v1", credentials=credentials)

    @staticmethod
    def _mapped(e: Exception) -> Exception:
        status = getattr(getattr(e, "resp", None), "status", None)
        if status in (401, 403):
            return EmailAuthError(f"gmail HTTP {status}")
        return EmailProviderError(f"gmail HTTP {status or type(e).__name__}")

    def _anchor_history_id(self) -> str | None:
        from googleapiclient.errors import HttpError

        # G6: anchor to the mailbox's current historyId so the next scan is
        # incremental instead of repeating the full 100-message list.
        try:
            profile = self._service.users().getProfile(userId="me").execute()
            hid = profile.get("historyId")
            return str(hid) if hid else None
        except HttpError as pe:
            logger.warning("getProfile historyId anchor failed: %s", pe)
            return None

    def _full_list_ids(self) -> list[str]:
        full = (
            self._service.users()
            .messages()
            .list(userId="me", maxResults=100)
            .execute()
        )
        return [m["id"] for m in full.get("messages", [])]

    def fetch_new_messages(
        self, cursor: str | None
    ) -> tuple[list[NormalizedMessage], str | None]:
        from googleapiclient.errors import HttpError

        try:
            if cursor:
                try:
                    history = (
                        self._service.users()
                        .history()
                        .list(
                            userId="me",
                            startHistoryId=cursor,
                            historyTypes=["messageAdded"],
                        )
                        .execute()
                    )
                    message_ids = [
                        m["message"]["id"]
                        for r in history.get("history", [])
                        for m in r.get("messagesAdded", [])
                    ]
                    hid = history.get("historyId")
                    new_cursor = str(hid) if hid else None
                except HttpError as e:
                    if getattr(getattr(e, "resp", None), "status", None) == 404:
                        # Stale startHistoryId (history pruned) — full-list
                        # fallback + re-anchor (G6).
                        message_ids = self._full_list_ids()
                        new_cursor = self._anchor_history_id()
                    else:
                        raise
            else:
                message_ids = self._full_list_ids()
                new_cursor = self._anchor_history_id()

            messages = [self.read_message(mid) for mid in message_ids]
        except HttpError as e:
            raise self._mapped(e) from e
        return messages, new_cursor

    def read_message(self, provider_message_id: str) -> NormalizedMessage:
        from googleapiclient.errors import HttpError

        try:
            msg = (
                self._service.users()
                .messages()
                .get(userId="me", id=provider_message_id, format="full")
                .execute()
            )
        except HttpError as e:
            raise self._mapped(e) from e
        payload = msg.get("payload", {})
        headers = payload.get("headers", [])
        received_at: datetime | None = None
        internal_ms = msg.get("internalDate")
        if internal_ms:
            try:
                received_at = datetime.fromtimestamp(
                    int(internal_ms) / 1000, tz=timezone.utc
                )
            except (TypeError, ValueError):
                received_at = None
        return NormalizedMessage(
            provider_message_id=provider_message_id,
            thread_id=msg.get("threadId"),
            sender=_get_header(headers, "From"),
            subject=_get_header(headers, "Subject"),
            # D-34: body lives only in this Python frame
            body_text=_decode_body(payload),
            received_at=received_at,
            attachments=_extract_attachments(payload),
        )

    def fetch_attachment(
        self, provider_message_id: str, attachment_id: str
    ) -> bytes:
        from googleapiclient.errors import HttpError

        try:
            att = (
                self._service.users()
                .messages()
                .attachments()
                .get(
                    userId="me",
                    messageId=provider_message_id,
                    id=attachment_id,
                )
                .execute()
            )
        except HttpError as e:
            raise self._mapped(e) from e
        data = att.get("data", "")
        return _b64url_decode(data) if data else b""
