"""iCalendar feed helpers — RFC 5545 escaping, folding, event shape.

The /calendar/feed.ics endpoint itself is exercised against the live
stack; these tests pin the pure helpers so a refactor cannot silently
produce feeds Google/Outlook reject.
"""
from datetime import date

from app.compliance.routers.calendar import _ics_escape, _ics_event, _ics_fold


def test_escape_special_characters():
    assert _ics_escape("a,b;c\\d") == "a\\,b\\;c\\\\d"
    assert _ics_escape("line1\nline2") == "line1\\nline2"


def test_escape_plain_text_unchanged():
    assert _ics_escape("GST/2026/DRC-7841") == "GST/2026/DRC-7841"


def test_escape_strips_carriage_return():
    # A stray CR must not survive — otherwise the content line could be
    # split and following text parsed as a new ICS property (injection).
    out = _ics_escape("notice\r\nATTACH:http://evil")
    assert "\r" not in out
    assert out == "notice\\nATTACH:http://evil"


def test_fold_short_line_unchanged():
    line = "SUMMARY:short"
    assert _ics_fold(line) == line


def test_fold_long_line_continuation():
    line = "DESCRIPTION:" + "x" * 200
    folded = _ics_fold(line)
    parts = folded.split("\r\n")
    assert len(parts) > 1
    # continuation lines start with a single space (RFC 5545 §3.1)
    assert all(p.startswith(" ") for p in parts[1:])
    # round-trip: unfolding restores the original content
    assert folded.replace("\r\n ", "") == line


def test_fold_never_splits_multibyte_sequence():
    # ₹ is 3 bytes in UTF-8; pack the line so a naive byte-split would
    # land mid-character.
    line = "DESCRIPTION:" + "₹" * 100
    folded = _ics_fold(line)
    for part in folded.split("\r\n"):
        # decodable per physical line proves no split inside a rune
        part.lstrip(" ").encode("utf-8").decode("utf-8")
    assert folded.replace("\r\n ", "") == line
    # every physical line obeys the 75-octet limit
    assert all(len(p.encode("utf-8")) <= 75 for p in folded.split("\r\n"))


def test_event_is_all_day_with_exclusive_end():
    lines = _ics_event(
        uid="fos-notice-1-response_deadline@financeos",
        day=date(2026, 6, 25),
        summary="[GST] Response due: GST/2026/DRC-7841",
        description="status received, liability ₹7,47,400",
        stamp="20260612T000000Z",
    )
    assert lines[0] == "BEGIN:VEVENT"
    assert lines[-1] == "END:VEVENT"
    assert "DTSTART;VALUE=DATE:20260625" in lines
    assert "DTEND;VALUE=DATE:20260626" in lines
    # commas in the description must arrive escaped
    assert any("\\," in l for l in lines if l.startswith("DESCRIPTION"))
