"""IMAP provider — stdlib imaplib + email, app-password auth.

Cursor = "uidvalidity:lastseenuid". On UIDVALIDITY mismatch the cursor is
reset to the mailbox's current UIDNEXT-1 WITHOUT reprocessing the whole
mailbox (UIDs were renumbered; replaying them would mass-duplicate
ingestion). First connect anchors the same way so connecting a years-old
mailbox does not bulk-ingest its history.

Attachment ids are "uid:part_index" where part_index is the part's position
in email.message.Message.walk() order — stable for a stored message.
"""
from __future__ import annotations

import email
import imaplib
import logging
import re
from datetime import datetime
from email.header import decode_header, make_header
from email.message import Message
from email.utils import parsedate_to_datetime

from app.email.providers.base import (
    EmailAuthError,
    EmailProvider,
    EmailProviderError,
    NormalizedAttachment,
    NormalizedMessage,
    strip_html,
)

logger = logging.getLogger(__name__)

_STATUS_RE = re.compile(rb"UIDVALIDITY\s+(\d+).*?UIDNEXT\s+(\d+)", re.DOTALL)


def _decode_header_value(value: str | None) -> str:
    if not value:
        return ""
    try:
        return str(make_header(decode_header(value)))
    except Exception:
        return value


def _part_text(part: Message) -> str:
    payload = part.get_payload(decode=True)
    if payload is None:
        return ""
    charset = part.get_content_charset() or "utf-8"
    try:
        return payload.decode(charset, errors="replace")
    except LookupError:
        return payload.decode("utf-8", errors="replace")


def _extract_body(msg: Message) -> str:
    """Prefer text/plain; fall back to tag-stripped text/html."""
    plain: str | None = None
    html_body: str | None = None
    for part in msg.walk():
        if part.is_multipart() or part.get_filename():
            continue
        ctype = part.get_content_type()
        if ctype == "text/plain" and plain is None:
            plain = _part_text(part)
        elif ctype == "text/html" and html_body is None:
            html_body = _part_text(part)
    if plain:
        return plain
    if html_body:
        return strip_html(html_body)
    return ""


def _parse_message(uid: int, raw: bytes) -> NormalizedMessage:
    msg = email.message_from_bytes(raw)
    received_at: datetime | None = None
    date_header = msg.get("Date")
    if date_header:
        try:
            received_at = parsedate_to_datetime(date_header)
        except (TypeError, ValueError):
            received_at = None
    attachments: list[NormalizedAttachment] = []
    for idx, part in enumerate(msg.walk()):
        filename = part.get_filename()
        if not filename:
            continue
        payload = part.get_payload(decode=True) or b""
        attachments.append(
            NormalizedAttachment(
                attachment_id=f"{uid}:{idx}",
                filename=_decode_header_value(filename),
                size=len(payload),
                mime_type=part.get_content_type(),
            )
        )
    return NormalizedMessage(
        provider_message_id=str(uid),
        thread_id=None,
        sender=_decode_header_value(msg.get("From")),
        subject=_decode_header_value(msg.get("Subject")),
        # D-34: body lives only in this Python frame
        body_text=_extract_body(msg),
        received_at=received_at,
        attachments=attachments,
    )


class ImapProvider(EmailProvider):
    def __init__(
        self, *, host: str, port: int = 993, username: str, password: str
    ) -> None:
        self._host = host
        self._port = port
        self._username = username
        self._password = password

    def _login(self) -> imaplib.IMAP4_SSL:
        try:
            conn = imaplib.IMAP4_SSL(self._host, self._port)
        except (OSError, imaplib.IMAP4.error) as e:
            raise EmailProviderError(
                f"IMAP connect failed: {type(e).__name__}"
            ) from e
        try:
            conn.login(self._username, self._password)
        except imaplib.IMAP4.error as e:
            # PII: never include the password in logs or exception text
            raise EmailAuthError("IMAP login failed") from e
        return conn

    def verify(self) -> None:
        """Live login check for the connect endpoint. Raises EmailAuthError."""
        conn = self._login()
        try:
            conn.logout()
        except Exception:  # noqa: BLE001 — verification already succeeded
            pass

    @staticmethod
    def _logout(conn: imaplib.IMAP4_SSL) -> None:
        try:
            conn.logout()
        except Exception:  # noqa: BLE001 — best-effort close
            pass

    def _select_inbox(self, conn: imaplib.IMAP4_SSL) -> tuple[int, int]:
        """SELECT INBOX readonly; return (uidvalidity, uidnext)."""
        typ, _ = conn.select("INBOX", readonly=True)
        if typ != "OK":
            raise EmailProviderError("IMAP SELECT INBOX failed")
        typ, data = conn.status("INBOX", "(UIDVALIDITY UIDNEXT)")
        if typ != "OK" or not data:
            raise EmailProviderError("IMAP STATUS failed")
        m = _STATUS_RE.search(b" ".join(d for d in data if isinstance(d, bytes)))
        if not m:
            raise EmailProviderError("IMAP STATUS response unparseable")
        return int(m.group(1)), int(m.group(2))

    @staticmethod
    def _fetch_raw(conn: imaplib.IMAP4_SSL, uid: int) -> bytes | None:
        typ, data = conn.uid("fetch", str(uid), "(RFC822)")
        if typ != "OK" or not data:
            return None
        for item in data:
            if isinstance(item, tuple) and len(item) >= 2 and item[1]:
                return item[1]
        return None

    def fetch_new_messages(
        self, cursor: str | None
    ) -> tuple[list[NormalizedMessage], str | None]:
        conn = self._login()
        try:
            uidvalidity, uidnext = self._select_inbox(conn)
            anchor = f"{uidvalidity}:{max(uidnext - 1, 0)}"
            last_uid: int | None = None
            if cursor:
                try:
                    cur_uv_s, last_uid_s = cursor.split(":", 1)
                    if int(cur_uv_s) == uidvalidity:
                        last_uid = int(last_uid_s)
                except ValueError:
                    last_uid = None
                if last_uid is None:
                    # UIDVALIDITY changed: UIDs were renumbered. Re-anchor at
                    # the current high-water mark instead of replaying the
                    # whole mailbox.
                    logger.warning(
                        "imap uidvalidity changed for %s; resetting cursor "
                        "without reprocessing",
                        self._host,
                    )
                    return [], anchor
            else:
                # First connect: anchor without bulk-ingesting mailbox history.
                return [], anchor

            typ, data = conn.uid("search", None, f"UID {last_uid + 1}:*")
            if typ != "OK":
                raise EmailProviderError("IMAP UID SEARCH failed")
            raw_uids = data[0].split() if data and data[0] else []
            # "n:*" quirk: when nothing is newer, the server returns the last
            # existing UID itself — filter to strictly-new UIDs.
            uids = sorted(u for u in (int(x) for x in raw_uids) if u > last_uid)
            messages: list[NormalizedMessage] = []
            max_uid = last_uid
            for uid in uids:
                raw = self._fetch_raw(conn, uid)
                if raw is None:
                    logger.warning("imap fetch returned no data for uid %s", uid)
                    continue
                messages.append(_parse_message(uid, raw))
                max_uid = max(max_uid, uid)
            return messages, f"{uidvalidity}:{max_uid}"
        finally:
            self._logout(conn)

    def read_message(self, provider_message_id: str) -> NormalizedMessage:
        uid = int(provider_message_id)
        conn = self._login()
        try:
            self._select_inbox(conn)
            raw = self._fetch_raw(conn, uid)
            if raw is None:
                raise EmailProviderError(f"IMAP message {uid} not found")
            return _parse_message(uid, raw)
        finally:
            self._logout(conn)

    def fetch_attachment(
        self, provider_message_id: str, attachment_id: str
    ) -> bytes:
        try:
            _, _, idx_s = attachment_id.partition(":")
            part_index = int(idx_s)
            uid = int(provider_message_id)
        except ValueError as e:
            raise EmailProviderError(
                f"malformed imap attachment_id '{attachment_id}'"
            ) from e
        conn = self._login()
        try:
            self._select_inbox(conn)
            raw = self._fetch_raw(conn, uid)
            if raw is None:
                raise EmailProviderError(f"IMAP message {uid} not found")
            msg = email.message_from_bytes(raw)
            for idx, part in enumerate(msg.walk()):
                if idx == part_index:
                    return part.get_payload(decode=True) or b""
            raise EmailProviderError(
                f"IMAP attachment part {part_index} not found in uid {uid}"
            )
        finally:
            self._logout(conn)
