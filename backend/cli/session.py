"""Session persistence for the Finance OS CLI.

The session (base URL, tokens, active client) lives in
``$XDG_CONFIG_HOME/financeos/session.json`` — or ``~/.config/...`` —
written with 0600 so a shared host cannot read another user's tokens.
The directory is created 0700.
"""
from __future__ import annotations

import json
import os
from pathlib import Path
from typing import Any, Optional


def _config_dir() -> Path:
    base = os.environ.get("XDG_CONFIG_HOME") or os.path.join(
        os.path.expanduser("~"), ".config"
    )
    return Path(base) / "financeos"


SESSION_PATH = _config_dir() / "session.json"

DEFAULT_BASE_URL = os.environ.get("FINANCEOS_URL", "http://localhost:8010")


class Session:
    def __init__(self, data: Optional[dict] = None):
        self._d: dict[str, Any] = data or {}

    # ── accessors ──
    @property
    def base_url(self) -> str:
        return self._d.get("base_url") or DEFAULT_BASE_URL

    @base_url.setter
    def base_url(self, v: str) -> None:
        self._d["base_url"] = v.rstrip("/")

    @property
    def access_token(self) -> Optional[str]:
        return self._d.get("access_token")

    @property
    def refresh_token(self) -> Optional[str]:
        return self._d.get("refresh_token")

    @property
    def email(self) -> Optional[str]:
        return self._d.get("email")

    @property
    def active_client_id(self) -> Optional[int]:
        return self._d.get("active_client_id")

    @active_client_id.setter
    def active_client_id(self, v: Optional[int]) -> None:
        self._d["active_client_id"] = v

    @property
    def is_authenticated(self) -> bool:
        return bool(self._d.get("access_token"))

    def set_tokens(self, access: str, refresh: Optional[str], email: Optional[str] = None) -> None:
        self._d["access_token"] = access
        if refresh is not None:
            self._d["refresh_token"] = refresh
        if email is not None:
            self._d["email"] = email

    # ── persistence ──
    @classmethod
    def load(cls) -> "Session":
        try:
            with open(SESSION_PATH, "r", encoding="utf-8") as fh:
                return cls(json.load(fh))
        except (FileNotFoundError, json.JSONDecodeError):
            return cls()

    def save(self) -> None:
        d = _config_dir()
        d.mkdir(parents=True, exist_ok=True)
        try:
            os.chmod(d, 0o700)
        except OSError:
            pass
        # write to a per-process temp file then rename so a crash never
        # leaves a half-written session and two concurrent invocations
        # don't truncate each other's temp file. Created 0600 from the start.
        tmp = SESSION_PATH.with_name(f"session.{os.getpid()}.tmp")
        try:
            fd = os.open(str(tmp), os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600)
            with os.fdopen(fd, "w", encoding="utf-8") as fh:
                json.dump(self._d, fh, indent=2)
            os.replace(tmp, SESSION_PATH)
        except BaseException:
            # don't litter a stray temp file if the write/rename fails
            try:
                os.remove(tmp)
            except OSError:
                pass
            raise

    def clear(self) -> None:
        self._d = {}
        try:
            os.remove(SESSION_PATH)
        except FileNotFoundError:
            pass
