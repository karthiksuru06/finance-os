"""Terminal rendering for the Finance OS CLI.

The web app speaks "Obsidian Ledger" — viridian accent, mono data type,
hairline rules. The CLI carries the same language into ANSI: a viridian
accent (256-colour 36/viridian), dim hairlines, mono-feel kickers, and
₹ figures abbreviated to Cr / L. Colour is suppressed when output is not
a TTY or NO_COLOR is set, so piping to a file stays clean.
"""
from __future__ import annotations

import os
import sys
from decimal import Decimal, InvalidOperation
from typing import Iterable, Sequence

# ── colour gate ────────────────────────────────────────────────────
_USE_COLOR = sys.stdout.isatty() and os.environ.get("NO_COLOR") is None


def _c(code: str) -> str:
    return code if _USE_COLOR else ""


ACCENT = _c("\033[38;5;43m")   # viridian
DIM = _c("\033[38;5;245m")
SUBTLE = _c("\033[38;5;240m")
BOLD = _c("\033[1m")
RESET = _c("\033[0m")
RED = _c("\033[38;5;203m")
AMBER = _c("\033[38;5;179m")
GREEN = _c("\033[38;5;78m")
GOLD = _c("\033[38;5;221m")

TONE = {
    "default": RESET,
    "accent": ACCENT,
    "danger": RED,
    "warning": AMBER,
    "success": GREEN,
    "gold": GOLD,
}


def supports_color() -> bool:
    return _USE_COLOR


# ── primitives ─────────────────────────────────────────────────────

def kicker(text: str) -> str:
    return f"{ACCENT}//{RESET} {DIM}{text.upper()}{RESET}"


def title(text: str) -> str:
    return f"{BOLD}{text}{RESET}"


def rule(width: int = 64) -> str:
    return f"{SUBTLE}{'─' * width}{RESET}"


def header(kick: str, name: str) -> None:
    print()
    print(kicker(kick))
    print(title(name))
    print(rule())


def field(label: str, value: str, tone: str = "default") -> str:
    col = TONE.get(tone, RESET)
    return f"  {DIM}{label:<16}{RESET}{col}{value}{RESET}"


def chip(text: str, tone: str = "default") -> str:
    col = TONE.get(tone, RESET)
    return f"{col}{text}{RESET}"


def warn(msg: str) -> None:
    print(f"{AMBER}!{RESET} {msg}", file=sys.stderr)


def error(msg: str) -> None:
    print(f"{RED}✗{RESET} {msg}", file=sys.stderr)


def ok(msg: str) -> None:
    print(f"{GREEN}✓{RESET} {msg}")


# ── money ──────────────────────────────────────────────────────────

def inr(value) -> str:
    """Format a rupee amount with Indian crore/lakh abbreviations.

    None (no value recorded) renders as an em dash rather than ₹0, so
    "unknown" reads differently from "explicitly nil".
    """
    if value is None:
        return "—"
    try:
        amt = Decimal(str(value))
    except (InvalidOperation, ValueError):
        return "—"
    neg = amt < 0
    amt = abs(amt)
    if amt >= Decimal("10000000"):
        out = f"₹{amt / Decimal('10000000'):.2f} Cr"
    elif amt >= Decimal("100000"):
        # Guard the rounding seam: a value a rupee under a crore rounds to
        # "100.0 L" — an impossible unit — so promote it to crore.
        lakhs = f"{amt / Decimal('100000'):.1f}"
        out = (
            f"₹{amt / Decimal('10000000'):.2f} Cr"
            if lakhs == "100.0"
            else f"₹{lakhs} L"
        )
    else:
        out = f"₹{amt:,.0f}"
    return f"-{out}" if neg else out


# ── table ──────────────────────────────────────────────────────────

def _visible_len(s: str) -> int:
    """Length ignoring ANSI escape sequences.

    Handles any CSI sequence (ESC [ … final-byte), not just SGR colour
    (…m): a stray ESC or a non-`m` escape like ESC[2K must not swallow
    the rest of the string and corrupt table-column alignment.
    """
    out, i, n = 0, 0, len(s)
    while i < n:
        if s[i] == "\033":
            i += 1
            if i < n and s[i] == "[":
                i += 1
                # consume parameter/intermediate bytes up to the final byte
                while i < n and not ("\x40" <= s[i] <= "\x7e"):
                    i += 1
                i += 1  # consume the final byte
            # lone ESC or non-CSI escape: skip just the ESC, keep the rest
            continue
        out += 1
        i += 1
    return out


def _pad(s: str, width: int, align: str) -> str:
    gap = max(0, width - _visible_len(s))
    if align == "r":
        return " " * gap + s
    return s + " " * gap


def table(
    columns: Sequence[str],
    rows: Iterable[Sequence[str]],
    aligns: Sequence[str] | None = None,
) -> None:
    """Render a hairline table with mono uppercase column heads."""
    rows = [list(map(str, r)) for r in rows]
    aligns = list(aligns or ["l"] * len(columns))
    widths = [_visible_len(c) for c in columns]
    for r in rows:
        for i, cell in enumerate(r):
            widths[i] = max(widths[i], _visible_len(cell))

    head = "  ".join(
        f"{DIM}{_pad(col.upper(), widths[i], aligns[i])}{RESET}"
        for i, col in enumerate(columns)
    )
    print(f"  {head}")
    print(f"  {SUBTLE}{'─' * (sum(widths) + 2 * (len(widths) - 1))}{RESET}")
    if not rows:
        print(f"  {SUBTLE}(none){RESET}")
        return
    for r in rows:
        line = "  ".join(_pad(cell, widths[i], aligns[i]) for i, cell in enumerate(r))
        print(f"  {line}")


def bar(value: float, total: float, width: int = 20, tone: str = "accent") -> str:
    """A unicode meter bar for distribution views."""
    frac = 0.0 if total <= 0 else max(0.0, min(1.0, value / total))
    filled = round(frac * width)
    col = TONE.get(tone, ACCENT)
    return f"{col}{'█' * filled}{SUBTLE}{'░' * (width - filled)}{RESET}"
