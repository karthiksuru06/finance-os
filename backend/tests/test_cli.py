"""Unit tests for the Finance OS terminal client (pure logic only).

The CLI talks to the live API for everything else; these pin the
rendering and session helpers so a refactor can't silently corrupt
money formatting, snippet cleaning, or on-disk token storage.
"""
import os

import pytest

from cli import render
from cli.session import Session


# ── money formatting ───────────────────────────────────────────────

@pytest.mark.parametrize("value,expected", [
    (0, "₹0"),
    (35000, "₹35,000"),
    (99999, "₹99,999"),
    (100000, "₹1.0 L"),
    (747400, "₹7.5 L"),
    (10000000, "₹1.00 Cr"),
    (26847600, "₹2.68 Cr"),
    # rounding seam: a value just under a crore must not show "100.0 L"
    (9999999, "₹1.00 Cr"),
    (9999950, "₹1.00 Cr"),
    (None, "—"),
])
def test_inr(value, expected):
    assert render.inr(value) == expected


def test_inr_no_impossible_lakh_unit():
    # nothing in the lakh band may ever render the impossible "100.0 L"
    for v in range(9_990_000, 10_000_001, 1000):
        assert render.inr(v) != "₹100.0 L"


def test_inr_negative():
    assert render.inr(-500000).startswith("-₹")


def test_inr_handles_decimal_strings():
    assert render.inr("14000000.00") == "₹1.40 Cr"


# ── ansi-aware width ───────────────────────────────────────────────

def test_visible_len_ignores_ansi():
    plain = "Critical"
    coloured = f"\033[38;5;203m{plain}\033[0m"
    assert render._visible_len(coloured) == len(plain)


@pytest.mark.parametrize("s,expected", [
    ("\033[2KGST", 3),           # non-SGR CSI (clear-line) must not eat the tail
    ("a\033b", 2),               # lone ESC: skip only the ESC
    ("\033[1A\033[2Kxy", 2),     # multiple CSI sequences
    ("plain", 5),
])
def test_visible_len_malformed_ansi(s, expected):
    assert render._visible_len(s) == expected


def test_bar_clamps_to_width():
    bar = render.bar(50, 50, width=10)
    # all 10 cells filled, no overflow regardless of colour state
    assert render._visible_len(bar) == 10


# ── session round-trip + permissions ───────────────────────────────

def test_session_roundtrip_and_perms(tmp_path, monkeypatch):
    monkeypatch.setenv("XDG_CONFIG_HOME", str(tmp_path))
    # reload module so SESSION_PATH picks up the patched env
    import importlib

    import cli.session as session_mod
    importlib.reload(session_mod)

    s = session_mod.Session()
    s.base_url = "http://example.test:8010/"
    s.set_tokens("acc", "ref", "user@example.test")
    s.active_client_id = 7
    s.save()

    # base_url trailing slash stripped
    assert s.base_url == "http://example.test:8010"

    # persisted file is owner-only
    mode = os.stat(session_mod.SESSION_PATH).st_mode & 0o777
    assert mode == 0o600

    loaded = session_mod.Session.load()
    assert loaded.access_token == "acc"
    assert loaded.refresh_token == "ref"
    assert loaded.active_client_id == 7
    assert loaded.is_authenticated is True

    loaded.clear()
    assert not session_mod.SESSION_PATH.exists()
    assert loaded.is_authenticated is False


# ── snippet cleaning ───────────────────────────────────────────────

def test_socket_timeout_becomes_clean_api_error(monkeypatch):
    """A slow copilot turn raises socket TimeoutError; the client must turn
    that into an ApiError (clean message), not let it crash with a traceback."""
    import cli.http as http

    def boom(*a, **k):
        raise TimeoutError()

    monkeypatch.setattr(http.urllib.request, "urlopen", boom)
    client = http.ApiClient(Session({"base_url": "http://x:8010"}), timeout=5)
    with pytest.raises(http.ApiError) as ei:
        client.get("/api/anything", auth=False, timeout=7)
    assert "timed out" in str(ei.value).lower()
    assert ei.value.status == 0


def test_per_call_timeout_overrides_default(monkeypatch):
    import cli.http as http

    seen = {}

    class FakeResp:
        def __enter__(self): return self
        def __exit__(self, *a): return False
        def read(self): return b"{}"

    def fake_urlopen(req, timeout=None):
        seen["timeout"] = timeout
        return FakeResp()

    monkeypatch.setattr(http.urllib.request, "urlopen", fake_urlopen)
    client = http.ApiClient(Session({"base_url": "http://x:8010"}), timeout=5)
    client.get("/api/x", auth=False, timeout=123)
    assert seen["timeout"] == 123  # per-call override wins over the default 5


def test_clean_snippet_strips_markup(monkeypatch):
    import cli.commands as commands
    # force colour off so highlight markers collapse to empty strings
    monkeypatch.setattr(commands.r, "ACCENT", "")
    monkeypatch.setattr(commands.r, "RESET", "")
    out = commands._clean_snippet("a <b>GST</b> notice <i>x</i>")
    assert out == "a GST notice x"
