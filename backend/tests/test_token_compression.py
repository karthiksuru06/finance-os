"""Tests for app/services/token_compression.py — the fail-open headroom wrapper.

The contract under test: compression NEVER raises and NEVER changes the input
unless headroom is importable, enabled, and the text clears the min_chars bar.
headroom itself is faked via sys.modules so the suite runs without the
optional dependency installed.
"""

import sys
import types
from types import SimpleNamespace

import pytest

from app.services import token_compression


LONG_TEXT = "GST demand notice under section 73, tax period FY24. " * 100


@pytest.fixture(autouse=True)
def _reset_import_cache():
    """The headroom import is attempted once per process and cached; reset
    around every test so each one controls its own fake module."""
    token_compression._import_attempted = False
    token_compression._compress_fn = None
    yield
    token_compression._import_attempted = False
    token_compression._compress_fn = None


def _install_fake_headroom(monkeypatch, compress_fn):
    mod = types.ModuleType("headroom")
    mod.compress = compress_fn
    monkeypatch.setitem(sys.modules, "headroom", mod)


def _result(content):
    """Shape-compatible stand-in for headroom.CompressResult."""
    return SimpleNamespace(messages=[{"role": "user", "content": content}])


class TestCompressText:
    def test_headroom_missing_returns_input_unchanged(self, monkeypatch):
        # None in sys.modules makes `from headroom import compress` raise.
        monkeypatch.setitem(sys.modules, "headroom", None)
        monkeypatch.setattr(token_compression.settings, "HEADROOM_ENABLED", True)
        assert token_compression.compress_text(LONG_TEXT) == LONG_TEXT

    def test_disabled_flag_skips_compression_entirely(self, monkeypatch):
        def _boom(*args, **kwargs):
            raise AssertionError("compress must not be called when disabled")

        _install_fake_headroom(monkeypatch, _boom)
        monkeypatch.setattr(token_compression.settings, "HEADROOM_ENABLED", False)
        assert token_compression.compress_text(LONG_TEXT) == LONG_TEXT

    def test_below_min_chars_passes_through(self, monkeypatch):
        def _boom(*args, **kwargs):
            raise AssertionError("compress must not run under min_chars")

        _install_fake_headroom(monkeypatch, _boom)
        monkeypatch.setattr(token_compression.settings, "HEADROOM_ENABLED", True)
        short = "x" * 100
        assert token_compression.compress_text(short) == short  # default 2000
        assert (
            token_compression.compress_text(
                LONG_TEXT, min_chars=len(LONG_TEXT) + 1
            )
            == LONG_TEXT
        )

    def test_compresses_over_threshold_with_user_message_wrapping(
        self, monkeypatch
    ):
        captured = {}

        def _fake(messages, **kwargs):
            captured["messages"] = messages
            captured["kwargs"] = kwargs
            return _result("COMPRESSED")

        _install_fake_headroom(monkeypatch, _fake)
        monkeypatch.setattr(token_compression.settings, "HEADROOM_ENABLED", True)
        out = token_compression.compress_text(LONG_TEXT, min_chars=10)
        assert out == "COMPRESSED"
        # Text-in/text-out adaptation over headroom's message-oriented API.
        assert captured["messages"] == [{"role": "user", "content": LONG_TEXT}]
        assert captured["kwargs"]["compress_user_messages"] is True
        assert captured["kwargs"]["protect_recent"] == 0

    def test_inner_exception_never_propagates(self, monkeypatch):
        def _fake(messages, **kwargs):
            raise RuntimeError("tokenizer exploded")

        _install_fake_headroom(monkeypatch, _fake)
        monkeypatch.setattr(token_compression.settings, "HEADROOM_ENABLED", True)
        assert (
            token_compression.compress_text(LONG_TEXT, min_chars=10) == LONG_TEXT
        )

    @pytest.mark.parametrize(
        "bad_result",
        [
            SimpleNamespace(messages=[]),
            SimpleNamespace(messages=None),
            SimpleNamespace(messages=[{"role": "user", "content": None}]),
            SimpleNamespace(messages=[{"role": "user", "content": ""}]),
            SimpleNamespace(messages=[{"role": "user"}]),
        ],
    )
    def test_malformed_result_falls_back(self, monkeypatch, bad_result):
        _install_fake_headroom(monkeypatch, lambda messages, **kwargs: bad_result)
        monkeypatch.setattr(token_compression.settings, "HEADROOM_ENABLED", True)
        assert (
            token_compression.compress_text(LONG_TEXT, min_chars=10) == LONG_TEXT
        )

    def test_non_string_input_passes_through(self, monkeypatch):
        _install_fake_headroom(
            monkeypatch, lambda messages, **kwargs: _result("X")
        )
        monkeypatch.setattr(token_compression.settings, "HEADROOM_ENABLED", True)
        assert token_compression.compress_text(None) is None  # type: ignore[arg-type]


class TestCompressChatMessages:
    def test_only_long_contents_change_roles_and_extras_survive(
        self, monkeypatch
    ):
        monkeypatch.setattr(token_compression.settings, "HEADROOM_MIN_CHARS", 50)
        monkeypatch.setattr(
            token_compression,
            "compress_text",
            lambda text, *, min_chars=2000: (
                "MARK:" + text if len(text) >= min_chars else text
            ),
        )
        long_content = "y" * 100
        msgs = [
            {"role": "user", "content": "short"},
            {"role": "assistant", "content": long_content, "extra": 1},
        ]
        out = token_compression.compress_chat_messages(msgs)
        assert out[0] == {"role": "user", "content": "short"}
        assert out[1] == {
            "role": "assistant",
            "content": "MARK:" + long_content,
            "extra": 1,
        }
        # Input list must not be mutated.
        assert msgs[1]["content"] == long_content

    def test_headroom_missing_is_a_noop(self, monkeypatch):
        monkeypatch.setitem(sys.modules, "headroom", None)
        monkeypatch.setattr(token_compression.settings, "HEADROOM_ENABLED", True)
        monkeypatch.setattr(token_compression.settings, "HEADROOM_MIN_CHARS", 10)
        msgs = [{"role": "user", "content": "z" * 500}]
        assert token_compression.compress_chat_messages(msgs) == msgs

    def test_non_string_content_is_left_alone(self, monkeypatch):
        monkeypatch.setattr(
            token_compression,
            "compress_text",
            lambda text, *, min_chars=2000: "MARK:" + text,
        )
        msgs = [{"role": "user", "content": None}, {"role": "user"}]
        assert token_compression.compress_chat_messages(msgs) == msgs
