"""CSV formula-injection guard for compliance report exports."""
import pytest

from app.compliance.routers.reports import _csv_safe, _csv_stream


@pytest.mark.parametrize("payload", ["=cmd", "+1", "-1", "@SUM", "\t=x", "\rx"])
def test_formula_leaders_are_quoted(payload):
    out = _csv_safe(payload)
    assert out.startswith("'")
    assert out[1:] == payload


@pytest.mark.parametrize("safe", ["GST/2026/DRC-1", "Section 73", "", "1000", "a=b"])
def test_plain_values_unchanged(safe):
    assert _csv_safe(safe) == safe


def test_non_string_passes_through():
    assert _csv_safe(1234) == 1234
    assert _csv_safe(None) is None


def test_negative_numeric_is_quoted():
    # a negative liability (Decimal) stringifies to "-150000"; the leading
    # "-" is a formula leader, so it must be neutralised too.
    from decimal import Decimal

    assert _csv_safe(Decimal("-150000")) == "'-150000"
    assert _csv_safe(-42) == "'-42"


def test_stream_neutralises_injected_cell():
    payload = '=HYPERLINK("http://evil","x")'
    buf = _csv_stream(["notice_number"], [{"notice_number": payload}])
    body = buf.getvalue()
    # the dangerous cell is prefixed with a quote so Excel treats it as text
    assert "'=HYPERLINK" in body
