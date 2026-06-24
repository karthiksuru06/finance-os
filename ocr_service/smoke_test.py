"""Standalone validation: load Unlimited-OCR 4-bit and OCR a synthetic document.

Run with the service venv AFTER deps + weights are in place:
    .venv/bin/python smoke_test.py
Confirms the model fits ~3.75 GB VRAM and returns sane markdown before the
backend is wired to it.
"""
from io import BytesIO

from PIL import Image, ImageDraw, ImageFont

from engine import ENGINE


def _font(size):
    for path in (
        "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf",
        "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf",
    ):
        try:
            return ImageFont.truetype(path, size)
        except Exception:
            continue
    return ImageFont.load_default()


def make_doc() -> bytes:
    img = Image.new("RGB", (1000, 620), "white")
    d = ImageDraw.Draw(img)
    title, body = _font(40), _font(26)
    lines = [
        ("ACME TAX SERVICES — INVOICE", title, 40),
        ("Invoice Number: INV-2026-00471", body, 130),
        ("Date: 24 June 2026", body, 170),
        ("Bill To: Globex Pvt Ltd, GSTIN 27AABCU9603R1ZX", body, 210),
        ("Description            Qty     Rate      Amount", body, 280),
        ("Advisory services       10     5,000     50,000", body, 320),
        ("GST @ 18%                                 9,000", body, 360),
        ("Total Due (INR)                          59,000", body, 410),
        ("Due Date: 15 July 2026", body, 470),
    ]
    for text, font, y in lines:
        d.text((50, y), text, fill="black", font=font)
    buf = BytesIO()
    img.save(buf, format="PNG")
    return buf.getvalue()


def main():
    print("loading model...")
    ENGINE.load()
    print("loaded |", ENGINE.vram_summary())

    png = make_doc()
    print(f"running OCR on synthetic invoice ({len(png)} bytes)...")
    res = ENGINE.ocr_bytes(png)
    text = res["text"]
    print(f"\n--- OCR output ({res['elapsed_s']}s) ---\n{text}\n--- end ---")
    print(ENGINE.vram_summary())

    hits = [w for w in ("INVOICE", "INV-2026", "59,000", "GST", "Total") if w.lower() in text.lower()]
    print(f"\nmatched tokens: {hits}")
    print("RESULT:", "PASS" if len(hits) >= 2 else "FAIL (low recall — check mode/resolution)")


if __name__ == "__main__":
    main()
