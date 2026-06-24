"""Regression tests for OCR engine dispatch.

Verifies that app.ml.ocr routes to the Unlimited-OCR service, falls back to
Tesseract when the service is unreachable, and preserves the bytes/PIL -> str
contract. GPU-independent: the service client and tesseract impls are mocked.
"""
import io
from types import SimpleNamespace
from unittest.mock import patch

import pytest
from PIL import Image

from app.ml import ocr
from app.ml import unlimited_ocr_client as uoc
from app.ml.errors import ExtractionEngineError


def _settings(engine="unlimited", fallback=True):
    return SimpleNamespace(OCR_ENGINE=engine, OCR_FALLBACK_TESSERACT=fallback)


def test_unlimited_engine_routes_to_service():
    with patch.object(ocr, "settings", _settings()), \
         patch.object(uoc, "ocr_image_bytes", return_value="# Parsed markdown") as m:
        out = ocr.extract_text_from_image(b"rawbytes")
    assert out == "# Parsed markdown"
    m.assert_called_once_with(b"rawbytes")


def test_unlimited_falls_back_to_tesseract_when_unavailable():
    with patch.object(ocr, "settings", _settings(fallback=True)), \
         patch.object(uoc, "ocr_image_bytes", side_effect=uoc.UnlimitedOCRUnavailable("down")), \
         patch.object(ocr, "_tesseract_available", return_value=True), \
         patch.object(ocr, "_tesseract_extract_text_from_image", return_value="tess text") as t:
        out = ocr.extract_text_from_image(b"rawbytes")
    assert out == "tess text"
    t.assert_called_once_with(b"rawbytes")


def test_unlimited_raises_when_unavailable_and_no_fallback():
    with patch.object(ocr, "settings", _settings(fallback=False)), \
         patch.object(uoc, "ocr_image_bytes", side_effect=uoc.UnlimitedOCRUnavailable("down")):
        with pytest.raises(ExtractionEngineError):
            ocr.extract_text_from_image(b"rawbytes")


def test_unlimited_raises_when_fallback_enabled_but_tesseract_missing():
    with patch.object(ocr, "settings", _settings(fallback=True)), \
         patch.object(uoc, "ocr_image_bytes", side_effect=uoc.UnlimitedOCRUnavailable("down")), \
         patch.object(ocr, "_tesseract_available", return_value=False):
        with pytest.raises(ExtractionEngineError):
            ocr.extract_text_from_image(b"rawbytes")


def test_tesseract_engine_bypasses_service():
    with patch.object(ocr, "settings", _settings(engine="tesseract")), \
         patch.object(uoc, "ocr_image_bytes") as m, \
         patch.object(ocr, "_tesseract_extract_text_from_image", return_value="tess") as t:
        out = ocr.extract_text_from_image(b"rawbytes")
    assert out == "tess"
    m.assert_not_called()
    t.assert_called_once()


def test_pil_image_routed_and_png_serialized():
    img = Image.new("RGB", (20, 10), "white")
    with patch.object(ocr, "settings", _settings()), \
         patch.object(uoc, "ocr_image_bytes", return_value="md") as m:
        out = ocr.extract_text_from_pil_image(img)
    assert out == "md"
    (sent_bytes,), _ = m.call_args
    assert isinstance(sent_bytes, bytes) and sent_bytes[:8] == b"\x89PNG\r\n\x1a\n"
