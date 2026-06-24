"""FastAPI wrapper around the Unlimited-OCR engine.

Runs host-native on the GPU (no NVIDIA Docker runtime on this box). The Dockerized
backend reaches it over HTTP. The model loads in a background thread at startup so
/health is responsive during the (slow) first load; OCR requests 503 until ready.
"""
from __future__ import annotations

import logging
import os
import threading
from contextlib import asynccontextmanager

from fastapi import FastAPI, File, Form, HTTPException, UploadFile
from fastapi.responses import JSONResponse

from engine import ENGINE, SETTINGS

logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(name)s %(message)s")
logger = logging.getLogger("uocr.app")

_state = {"status": "loading", "error": None}


def _load_model():
    try:
        ENGINE.load()
        _state["status"] = "ready"
    except Exception as e:  # noqa: BLE001 - surface load failure via /health
        logger.exception("model load failed")
        _state["status"] = "error"
        _state["error"] = f"{type(e).__name__}: {e}"
        ENGINE._load_error = _state["error"]


@asynccontextmanager
async def lifespan(app: FastAPI):
    threading.Thread(target=_load_model, name="model-loader", daemon=True).start()
    yield


app = FastAPI(title="Unlimited-OCR Service", version="1.0.0", lifespan=lifespan)


@app.get("/health")
def health():
    body = {
        "status": _state["status"],
        "loaded": ENGINE.loaded,
        "device": SETTINGS.device,
        "quantization": SETTINGS.quantization,
        "mode": "gundam" if SETTINGS.crop_mode else "base",
        "image_size": SETTINGS.image_size,
        "error": _state["error"],
    }
    try:
        import torch

        if torch.cuda.is_available():
            body["vram"] = ENGINE.vram_summary()
    except Exception:
        pass
    code = 200 if _state["status"] in {"ready", "loading"} else 503
    return JSONResponse(body, status_code=code)


def _require_ready():
    if _state["status"] == "error":
        raise HTTPException(status_code=503, detail=f"model load failed: {_state['error']}")
    if not ENGINE.loaded:
        raise HTTPException(status_code=503, detail="model still loading")


@app.post("/v1/ocr")
async def ocr(file: UploadFile = File(...), prompt: str | None = Form(default=None)):
    _require_ready()
    image_bytes = await file.read()
    if not image_bytes:
        raise HTTPException(status_code=400, detail="empty file")
    try:
        result = ENGINE.ocr_bytes(image_bytes, prompt=prompt)
    except Exception as e:  # noqa: BLE001
        logger.exception("ocr failed")
        raise HTTPException(status_code=500, detail=f"{type(e).__name__}: {e}")
    result["engine"] = "unlimited-ocr"
    return result


@app.post("/v1/ocr/pdf")
async def ocr_pdf(file: UploadFile = File(...), dpi: int = Form(default=200),
                  max_pages: int = Form(default=50), prompt: str | None = Form(default=None)):
    """Standalone PDF convenience: render pages and OCR each. The backend normally
    renders pages itself and calls /v1/ocr per page; this exists for direct use."""
    _require_ready()
    import fitz  # pymupdf

    pdf_bytes = await file.read()
    if not pdf_bytes:
        raise HTTPException(status_code=400, detail="empty file")
    pages = []
    doc = fitz.open(stream=pdf_bytes, filetype="pdf")
    total_pages = len(doc)
    try:
        zoom = dpi / 72.0
        matrix = fitz.Matrix(zoom, zoom)
        for i, page in enumerate(doc):
            if i >= max_pages:
                break
            png = page.get_pixmap(matrix=matrix).tobytes("png")
            res = ENGINE.ocr_bytes(png, prompt=prompt)
            pages.append({"page": i + 1, "text": res["text"], "elapsed_s": res["elapsed_s"]})
    finally:
        doc.close()
    return {"engine": "unlimited-ocr", "pages": pages,
            "text": "\n\n".join(p["text"] for p in pages),
            "truncated": total_pages > max_pages}


if __name__ == "__main__":
    import uvicorn

    uvicorn.run(app, host=os.getenv("UOCR_HOST", "0.0.0.0"), port=int(os.getenv("UOCR_PORT", "8009")))
