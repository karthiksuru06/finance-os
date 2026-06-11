"""Boot-time configuration sanity checks.

Pure function: inspects settings, logs structlog warnings, and returns the
warning strings. Deliberately never raises and never mutates anything —
the caller (app.main lifespan) decides what to do with the result.
"""

import structlog

logger = structlog.stdlib.get_logger()

_LOCAL_HOSTS = ("localhost", "127.0.0.1", "0.0.0.0", "[::1]")


def _looks_like_production(frontend_url: str) -> bool:
    url = (frontend_url or "").lower()
    return bool(url) and not any(host in url for host in _LOCAL_HOSTS)


def run_startup_checks(settings) -> list[str]:
    """Return human-readable warnings for misconfigurations that would
    otherwise only surface as request-time 500s or silent security gaps."""
    warnings: list[str] = []

    if not settings.FERNET_KEY:
        warnings.append(
            "FERNET_KEY is unset: MFA (TOTP secrets, backup codes), Gmail/IMAP "
            "credential storage, BYOK AI credentials and PII field encryption "
            "will fail with HTTP 500 at request time. Set FERNET_KEY before "
            "enabling any of these features."
        )

    if not settings.REDIS_SSL_VERIFY:
        warnings.append(
            "REDIS_SSL_VERIFY is disabled: Redis TLS certificate verification "
            "is off for the app, rate limiter, Celery and the access-token "
            "cache, exposing Redis traffic to man-in-the-middle interception."
        )

    if settings.DEBUG and _looks_like_production(settings.FRONTEND_URL):
        warnings.append(
            f"DEBUG=true but FRONTEND_URL ({settings.FRONTEND_URL}) does not "
            "look like a local environment: /docs and /redoc are exposed, "
            "HSTS is disabled, and /api/auth/oauth/diag is public. Set "
            "DEBUG=false in production."
        )

    for warning in warnings:
        logger.warning("startup_check_failed", detail=warning)

    return warnings
