"""Token compression via headroom-ai — optional, fail-open.

headroom's `compress()` is message-oriented (it takes Anthropic/OpenAI-style
message dicts and returns a `CompressResult` whose `.messages` mirror the
input shape). We adapt it to a pure text-in/text-out transformation by
wrapping the text as a single user message and extracting the content back.

Failure policy: a missing package, a disabled flag (HEADROOM_ENABLED=False),
or ANY exception inside compression returns the input unchanged. Callers must
never see a compression error — this layer is a cost optimisation, not a
correctness dependency.
"""
from __future__ import annotations

from typing import Any, Callable, Optional

import structlog

from app.config import settings

logger = structlog.stdlib.get_logger()


# Import is attempted once per process; the warning fires once so a missing
# optional dependency doesn't flood logs on every AI call.
_import_attempted = False
_compress_fn: Optional[Callable[..., Any]] = None


def _load_compress() -> Optional[Callable[..., Any]]:
    global _import_attempted, _compress_fn
    if _import_attempted:
        return _compress_fn
    _import_attempted = True
    try:
        from headroom import compress as _headroom_compress
    except Exception as e:  # noqa: BLE001 — any import failure means "absent"
        logger.warning(
            "headroom_import_failed",
            error=str(e),
            hint="pip install headroom-ai to enable token compression",
        )
        _compress_fn = None
        return None
    _compress_fn = _headroom_compress
    return _compress_fn


def compress_text(text: str, *, min_chars: int = 2000) -> str:
    """Compress `text` with headroom; return it unchanged on any failure.

    Never raises. Never compresses inputs under `min_chars` chars.
    """
    if not isinstance(text, str) or len(text) < min_chars:
        return text
    if not settings.HEADROOM_ENABLED:
        return text
    compress = _load_compress()
    if compress is None:
        return text
    try:
        # Defaults skip user messages and protect the 4 most recent turns;
        # our single wrapped message needs both overridden.
        result = compress(
            [{"role": "user", "content": text}],
            compress_user_messages=True,
            protect_recent=0,
        )
        messages = getattr(result, "messages", None)
        if not messages:
            return text
        compressed = messages[0].get("content")
        if not isinstance(compressed, str) or not compressed:
            return text
        logger.debug(
            "headroom_compressed_text",
            chars_before=len(text),
            chars_after=len(compressed),
        )
        return compressed
    except Exception as e:  # noqa: BLE001 — compression must never propagate
        logger.debug("headroom_compress_fallback", error=str(e))
        return text


def compress_chat_messages(messages: list[dict]) -> list[dict]:
    """Compress each message's content independently; roles and any extra
    keys are preserved. Contents under HEADROOM_MIN_CHARS pass through.

    Never raises; on any failure the original message is kept.
    """
    out: list[dict] = []
    for m in messages:
        content = m.get("content") if isinstance(m, dict) else None
        if isinstance(content, str):
            compressed = compress_text(
                content, min_chars=settings.HEADROOM_MIN_CHARS
            )
            if compressed is not content:
                m = {**m, "content": compressed}
        out.append(m)
    return out
