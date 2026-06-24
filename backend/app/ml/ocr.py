"""OCR module - Extract text from images using Tesseract + OpenCV preprocessing."""

from __future__ import annotations

import io

import cv2
import numpy as np
import pytesseract
import structlog
from pytesseract import TesseractNotFoundError
from PIL import Image, ImageSequence

from app.config import settings
from app.ml.errors import ExtractionEngineError

logger = structlog.stdlib.get_logger()

# Configure Tesseract path if provided
if settings.TESSERACT_CMD:
    pytesseract.pytesseract.tesseract_cmd = settings.TESSERACT_CMD


def _tesseract_available() -> bool:
    """Best-effort check that the tesseract binary is resolvable."""
    try:
        pytesseract.get_tesseract_version()
        return True
    except Exception as exc:  # noqa: BLE001
        logger.critical("tesseract_unresolvable_at_startup", error=str(exc))
        return False


def _upscale_if_small(image: np.ndarray, min_height: int = 800, max_height: int = 4000) -> np.ndarray:
    """Upscale small images so Tesseract has enough pixels to work with."""
    h, w = image.shape[:2]
    if h < min_height:
        scale = min(min_height / h, max_height / h)
        new_h = int(h * scale)
        new_w = int(w * scale)
        if new_h * new_w > 4_000_000:
            return image
        image = cv2.resize(image, None, fx=scale, fy=scale, interpolation=cv2.INTER_CUBIC)
    return image


def _deskew(image: np.ndarray) -> np.ndarray:
    """Correct slight rotation in scanned documents."""
    coords = np.column_stack(np.where(image > 0))
    if len(coords) < 10:
        return image
    angle = cv2.minAreaRect(coords)[-1]
    # D5: minAreaRect's angle range differs across OpenCV versions
    # (pre-4.5 returns [-90, 0); 4.5+ returns (0, 90]). Fold the raw angle
    # into [-45, 45] so the correction direction is version-independent, then
    # clamp so a degenerate rect can never trigger a large (wrong-way) rotation.
    angle = angle % 90.0
    if angle > 45.0:
        angle -= 90.0
    angle = -angle
    angle = max(-45.0, min(45.0, angle))
    if abs(angle) > 0.5:
        (h, w) = image.shape[:2]
        center = (w // 2, h // 2)
        M = cv2.getRotationMatrix2D(center, angle, 1.0)
        image = cv2.warpAffine(
            image, M, (w, h),
            flags=cv2.INTER_CUBIC,
            borderMode=cv2.BORDER_REPLICATE,
        )
    return image


def preprocess_image(image: np.ndarray) -> np.ndarray:
    """
    Preprocess image for better OCR accuracy.
    Steps: upscale → grayscale → denoise → CLAHE contrast → Otsu threshold → deskew.
    """
    image = _upscale_if_small(image)

    if len(image.shape) == 3:
        gray = cv2.cvtColor(image, cv2.COLOR_BGR2GRAY)
    else:
        gray = image.copy()

    denoised = cv2.bilateralFilter(gray, 9, 75, 75)

    clahe = cv2.createCLAHE(clipLimit=2.0, tileGridSize=(8, 8))
    enhanced = clahe.apply(denoised)

    _, thresh = cv2.threshold(enhanced, 0, 255, cv2.THRESH_BINARY + cv2.THRESH_OTSU)

    kernel = cv2.getStructuringElement(cv2.MORPH_RECT, (2, 2))
    thresh = cv2.morphologyEx(thresh, cv2.MORPH_OPEN, kernel, iterations=1)

    thresh = _deskew(thresh)
    return thresh


# Maximum decoded image size (pixels) to prevent memory exhaustion.
# A 6000x6000 RGB image is ~100 MB in memory; this caps at ~108 MP.
_MAX_IMAGE_PIXELS = 108_000_000


def _tesseract_extract_text_from_image(image_bytes: bytes) -> str:
    """Extract text from image bytes using Tesseract OCR with preprocessing."""
    try:
        nparr = np.frombuffer(image_bytes, np.uint8)
        image = cv2.imdecode(nparr, cv2.IMREAD_COLOR)
        del nparr  # free compressed buffer

        if image is None:
            # cv2 cannot decode every valid image (notably GIF, and some
            # animated/odd WebP). Fall back to PIL, which can, then hand a BGR
            # array to the cv2 preprocessing path below. Only a genuinely
            # undecodable blob falls through to "".
            try:
                pil = Image.open(io.BytesIO(image_bytes))
                pil.seek(0)  # first frame for animated GIF/WebP
                image = cv2.cvtColor(np.array(pil.convert("RGB")), cv2.COLOR_RGB2BGR)
            except Exception:
                return ""

        # Guard against extremely large images that would blow up memory
        h, w = image.shape[:2]
        channels = image.shape[2] if len(image.shape) == 3 else 1
        if h * w * channels > _MAX_IMAGE_PIXELS:
            scale = (_MAX_IMAGE_PIXELS / (h * w * channels)) ** 0.5
            image = cv2.resize(image, (int(w * scale), int(h * scale)), interpolation=cv2.INTER_AREA)
            logger.warning("image_downscaled_for_memory", original_h=h, original_w=w, new_h=image.shape[0], new_w=image.shape[1])

        processed = preprocess_image(image)

        # Try multiple PSM modes and pick the best result
        best_text = ""
        for psm in (6, 3, 4):
            candidate = pytesseract.image_to_string(
                processed, config=f"--oem 3 --psm {psm}",
            ).strip()
            if len(candidate) > len(best_text):
                best_text = candidate
        del processed  # free preprocessed buffer

        # Also try on original grayscale (preprocessing can hurt clean images)
        if len(image.shape) == 3:
            gray_orig = cv2.cvtColor(image, cv2.COLOR_BGR2GRAY)
        else:
            gray_orig = image
        del image  # free original color image
        gray_orig = _upscale_if_small(gray_orig)
        raw_text = pytesseract.image_to_string(
            gray_orig, config="--oem 3 --psm 3"
        ).strip()
        del gray_orig  # free grayscale buffer
        if len(raw_text) > len(best_text):
            best_text = raw_text

        return best_text

    except TesseractNotFoundError as e:
        # Engine-unavailable = operational/retryable. Surfacing this as an
        # empty string would silently mark the document COMPLETED with no
        # content; raise so the task layer retries / marks FAILED.
        logger.critical("tesseract_not_found", error=str(e))
        raise ExtractionEngineError("tesseract_not_found") from e
    except Exception as e:
        logger.error("ocr_extraction_failed", error=str(e))
        return ""


# Cap multi-frame TIFF OCR to bound memory/time, mirroring the PDF page cap.
MAX_TIFF_FRAMES = 200


def extract_text_from_tiff(image_bytes: bytes) -> str:
    """Extract text from a (possibly multi-page) TIFF.

    cv2.imdecode only decodes the first frame, silently dropping pages 2+.
    Iterate frames via PIL.ImageSequence and OCR each, joining results.
    """
    try:
        with Image.open(io.BytesIO(image_bytes)) as img:
            parts: list[str] = []
            for frame_no, frame in enumerate(ImageSequence.Iterator(img)):
                if frame_no >= MAX_TIFF_FRAMES:
                    logger.warning(
                        "tiff_frame_limit_reached",
                        frame_limit=MAX_TIFF_FRAMES,
                    )
                    break
                frame_text = extract_text_from_pil_image(frame.convert("RGB"))
                if frame_text:
                    parts.append(frame_text)
        return "\n\n".join(parts)
    except ExtractionEngineError:
        raise
    except Exception as e:
        logger.error("tiff_extraction_failed", error=str(e))
        return ""


def _tesseract_extract_text_from_pil_image(pil_image: Image.Image) -> str:
    """Extract text from a PIL Image object."""
    try:
        image = np.array(pil_image)
        if len(image.shape) == 3 and image.shape[2] == 4:
            image = cv2.cvtColor(image, cv2.COLOR_RGBA2BGR)

        processed = preprocess_image(image)
        text = pytesseract.image_to_string(processed, config="--oem 3 --psm 6")
        return text.strip()
    except TesseractNotFoundError as e:
        logger.critical("tesseract_not_found", error=str(e))
        raise ExtractionEngineError("tesseract_not_found") from e
    except Exception as e:
        logger.error("ocr_pil_extraction_failed", error=str(e))
        return ""


# ---------------------------------------------------------------------------
# Engine dispatch: Unlimited-OCR (vision-language model) with Tesseract fallback.
# The public extract_* names below preserve the existing bytes/PIL -> str contract
# so every caller (Celery task, PDF fallback, notices, compliance) is unchanged.
# ---------------------------------------------------------------------------


def _pil_to_png_bytes(pil_image: Image.Image) -> bytes:
    buf = io.BytesIO()
    pil_image.convert("RGB").save(buf, format="PNG")
    return buf.getvalue()


def _ocr_via_unlimited(image_bytes: bytes) -> str:
    """Run OCR through the Unlimited-OCR service. Fall back to Tesseract if the
    service is unreachable (and fallback is enabled); otherwise raise so the task
    layer retries instead of silently completing a document with no content."""
    from app.ml import unlimited_ocr_client as uoc

    try:
        return uoc.ocr_image_bytes(image_bytes)
    except uoc.UnlimitedOCRUnavailable as exc:
        if settings.OCR_FALLBACK_TESSERACT and _tesseract_available():
            logger.warning("unlimited_ocr_fallback_to_tesseract", error=str(exc))
            return _tesseract_extract_text_from_image(image_bytes)
        logger.critical("unlimited_ocr_unavailable_no_fallback", error=str(exc))
        raise ExtractionEngineError("unlimited_ocr_unavailable") from exc


def extract_text_from_image(image_bytes: bytes) -> str:
    """Extract text from image bytes (engine selected by settings.OCR_ENGINE)."""
    if settings.OCR_ENGINE == "unlimited":
        return _ocr_via_unlimited(image_bytes)
    return _tesseract_extract_text_from_image(image_bytes)


def extract_text_from_pil_image(pil_image: Image.Image) -> str:
    """Extract text from a PIL image (engine selected by settings.OCR_ENGINE)."""
    if settings.OCR_ENGINE == "unlimited":
        return _ocr_via_unlimited(_pil_to_png_bytes(pil_image))
    return _tesseract_extract_text_from_pil_image(pil_image)
