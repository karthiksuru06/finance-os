"""Zero-dependency HTTP client for the Finance OS CLI.

Uses only the standard library (urllib) so the CLI runs with a bare
Python 3.8+ — no pip install required. Adds the bearer token and the
active-client tenant header, transparently refreshes an expired access
token once, and raises a typed ApiError the command layer can render.
"""
from __future__ import annotations

import json
import socket
import urllib.error
import urllib.parse
import urllib.request
from typing import Any, Optional

from .session import Session


class ApiError(Exception):
    def __init__(self, status: int, detail: str):
        super().__init__(detail)
        self.status = status
        self.detail = detail


class AuthExpired(ApiError):
    """Raised when the session is unauthenticated and cannot refresh."""


class ApiClient:
    def __init__(self, session: Session, timeout: float = 30.0):
        self.s = session
        self.timeout = timeout

    # ── low-level ──
    def _do(
        self,
        method: str,
        path: str,
        *,
        params: Optional[dict] = None,
        body: Optional[dict] = None,
        auth: bool = True,
        tenant: bool = False,
        cross_client: bool = False,
        raw: bool = False,
        timeout: Optional[float] = None,
    ):
        url = self.s.base_url + path
        if params:
            clean = {k: v for k, v in params.items() if v is not None}
            if clean:
                url += "?" + urllib.parse.urlencode(clean)

        data = None
        headers = {"Accept": "application/json"}
        if body is not None:
            data = json.dumps(body).encode("utf-8")
            headers["Content-Type"] = "application/json"
        if auth and self.s.access_token:
            headers["Authorization"] = f"Bearer {self.s.access_token}"
        if tenant:
            if cross_client:
                headers["X-Client-Id"] = "*"
            elif self.s.active_client_id is not None:
                headers["X-Client-Id"] = str(self.s.active_client_id)

        req = urllib.request.Request(url, data=data, headers=headers, method=method)
        to = self.timeout if timeout is None else timeout
        try:
            with urllib.request.urlopen(req, timeout=to) as resp:
                payload = resp.read()
                if raw:
                    return payload
                if not payload:
                    return None
                return json.loads(payload.decode("utf-8"))
        except urllib.error.HTTPError as e:
            detail = _extract_detail(e)
            raise ApiError(e.code, detail) from None
        except (TimeoutError, socket.timeout):
            raise ApiError(0, f"request timed out after {to:.0f}s") from None
        except urllib.error.URLError as e:
            # A connect-phase timeout arrives wrapped in URLError.
            if isinstance(e.reason, (TimeoutError, socket.timeout)):
                raise ApiError(0, f"request timed out after {to:.0f}s") from None
            raise ApiError(0, f"cannot reach {self.s.base_url} ({e.reason})") from None

    # ── auth-aware request with one refresh retry ──
    def request(self, method: str, path: str, **kw) -> Any:
        try:
            return self._do(method, path, **kw)
        except ApiError as e:
            if e.status == 401 and kw.get("auth", True) and self.s.refresh_token:
                if self._refresh():
                    return self._do(method, path, **kw)
                raise AuthExpired(401, "session expired — run `financeos login`") from None
            raise

    def get(self, path, **kw):
        return self.request("GET", path, **kw)

    def post(self, path, **kw):
        return self.request("POST", path, **kw)

    def _refresh(self) -> bool:
        try:
            data = self._do(
                "POST",
                "/api/auth/refresh",
                body={"refresh_token": self.s.refresh_token},
                auth=False,
            )
        except ApiError:
            return False
        if not isinstance(data, dict):
            return False  # empty/204/non-JSON refresh body → treat as failure
        access = data.get("access_token")
        if not access:
            return False
        self.s.set_tokens(access, data.get("refresh_token"))
        self.s.save()
        return True


def _extract_detail(e: "urllib.error.HTTPError") -> str:
    try:
        payload = json.loads(e.read().decode("utf-8"))
        detail = payload.get("detail", payload)
        if isinstance(detail, list) and detail:
            # FastAPI validation errors
            first = detail[0]
            loc = ".".join(str(x) for x in first.get("loc", [])[1:])
            return f"{loc}: {first.get('msg', 'invalid')}"
        return str(detail)
    except Exception:
        return f"HTTP {e.code}"
