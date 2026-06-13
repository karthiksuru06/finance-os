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
    (747400, "₹7.5 L"),
    (10000000, "₹1.00 Cr"),
    (26847600, "₹2.68 Cr"),
    (None, "—"),
])
def test_inr(value, expected):
    assert render.inr(value) == expected


def test_inr_negative():
    assert render.inr(-500000).startswith("-₹")


def test_inr_handles_decimal_strings():
    assert render.inr("14000000.00") == "₹1.40 Cr"


# ── ansi-aware width ───────────────────────────────────────────────

def test_visible_len_ignores_ansi():
    plain = "Critical"
    coloured = f"\033[38;5;203m{plain}\033[0m"
    assert render._visible_len(coloured) == len(plain)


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

def test_clean_snippet_strips_markup(monkeypatch):
    import cli.commands as commands
    # force colour off so highlight markers collapse to empty strings
    monkeypatch.setattr(commands.r, "ACCENT", "")
    monkeypatch.setattr(commands.r, "RESET", "")
    out = commands._clean_snippet("a <b>GST</b> notice <i>x</i>")
    assert out == "a GST notice x"
