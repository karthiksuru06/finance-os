"""HTTP client for the host-native Unlimited-OCR service.

The Unlimited-OCR vision-language model (~3.3B params) runs as a separate GPU
process because it cannot fit inside the memory-capped Celery workers. This is a
thin client: on any connectivity/server failure it raises UnlimitedOCRUnavailable
so the OCR layer can fall back to Tesseract rather than silently losing content.
"""
from __future__ import annotations

import threading
import time

import requests
import structlog

from app.config import settings

logger = structlog.stdlib.get_logger()


class UnlimitedOCRUnavailable(RuntimeError):
    """The OCR service is unreachable, still loading, or returned an error."""


_health = {"ok": False, "ts": 0.0}
_health_lock = threading.Lock()
_HEALTH_TTL = 30.0


def available() -> bool:
    """Cached readiness probe (30s TTL) so we don't hammer /health per page."""
    now = time.monotonic()
    with _health_lock:
        if now - _health["ts"] < _HEALTH_TTL:
            return _health["ok"]
    ok = False
    try:
        r = requests.get(f"{settings.OCR_SERVICE_URL}/health", timeout=5)
        ok = r.status_code == 200 and r.json().get("status") == "ready"
    except Exception as exc:  # noqa: BLE001
        logger.warning("unlimited_ocr_health_failed", error=str(exc))
    with _health_lock:
        _health.update(ok=ok, ts=now)
    return ok


def ocr_image_bytes(image_bytes: bytes, filename: str = "page.png") -> str:
    """POST image bytes to the OCR service and return the parsed markdown text.

    Raises UnlimitedOCRUnavailable on connectivity or server errors.
    """
    url = f"{settings.OCR_SERVICE_URL}/v1/ocr"
    try:
        resp = requests.post(
            url,
            files={"file": (filename, image_bytes, "application/octet-stream")},
            timeout=settings.OCR_SERVICE_TIMEOUT,
        )
    except requests.RequestException as exc:
        raise UnlimitedOCRUnavailable(f"request_failed: {exc}") from exc

    if resp.status_code == 503:
        raise UnlimitedOCRUnavailable(f"service_not_ready: {resp.text[:200]}")
    if resp.status_code != 200:
        raise UnlimitedOCRUnavailable(f"http_{resp.status_code}: {resp.text[:200]}")
    try:
        return (resp.json().get("text") or "").strip()
    except ValueError as exc:
        raise UnlimitedOCRUnavailable(f"bad_json: {exc}") from exc
