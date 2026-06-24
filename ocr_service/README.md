# Unlimited-OCR Service

Host-native GPU microservice wrapping [`baidu/Unlimited-OCR`](https://huggingface.co/baidu/Unlimited-OCR)
(DeepSeek-OCR lineage: DeepSeek-V2 MoE LM + SAM-B/CLIP-L vision tower). It replaces
Tesseract as the primary OCR engine for the compliance backend, returning **markdown
document parsing** (tables → HTML, formulas → LaTeX) instead of flat text.

## Why a separate process

- The model is ~3.3B params (~6.6 GB bf16) and cannot live inside the 512 MB-capped
  Celery workers; it loads **once** here and is shared over HTTP.
- This box has an RTX 2050 with ~3.75 GB free VRAM, so the model is loaded in
  **4-bit NF4** (bitsandbytes), keeping the vision tower / projector / lm_head in
  bf16 for fidelity. Tunable down further if VRAM is tight (see below).
- There is no NVIDIA Docker runtime here, so the service runs **on the host** and the
  Dockerized backend reaches it via `host.docker.internal:8009`.

## Setup

```bash
cd sdms/ocr_service
bash resume_setup.sh        # installs deps (torch cu126 + bitsandbytes) and downloads weights
# or, if weights already present: bash setup_env.sh
```

Provisions `.venv` (uv, Python 3.12) and downloads the 6.7 GB model to
`./models/Unlimited-OCR`.

## Run

```bash
cp .env.example .env        # optional; defaults are sane
bash run.sh                 # serves on 0.0.0.0:8009, loads model in background
```

First load takes ~1–2 min; `GET /health` reports `loading` then `ready`.

## Validate

```bash
.venv/bin/python smoke_test.py   # OCRs a synthetic invoice, prints output + VRAM
```

## Endpoints

| Method | Path          | Body                              | Returns |
|--------|---------------|-----------------------------------|---------|
| GET    | `/health`     | —                                 | `{status, loaded, device, vram, ...}` |
| POST   | `/v1/ocr`     | multipart `file` (image)          | `{text, elapsed_s, engine}` |
| POST   | `/v1/ocr/pdf` | multipart `file` (pdf), `dpi`, `max_pages` | `{pages[], text, truncated}` |

## Backend integration

The backend selects the engine via `app/config.py` (env-overridable):

```
OCR_ENGINE=unlimited                         # "unlimited" | "tesseract"
OCR_SERVICE_URL=http://host.docker.internal:8009
OCR_SERVICE_TIMEOUT=300
OCR_FALLBACK_TESSERACT=true                  # fall back if the service is down
```

`app/ml/ocr.py` keeps the `bytes/PIL -> str` contract, so the Celery pipeline, PDF
scanned-page fallback, notices auto-extract and compliance scoring are unchanged —
they just receive richer markdown. If the service is unreachable and fallback is on,
OCR transparently reverts to Tesseract; if both are unavailable it raises
`ExtractionEngineError` so the task retries (no silent empty documents).

## Tuning for low VRAM (`.env`)

| Symptom | Knob |
|---------|------|
| OOM at load | `UOCR_MAX_GPU_MEM=3GiB` (spills overflow layers to CPU RAM) |
| OOM mid-page / dense scans | lower `UOCR_IMAGE_SIZE` (1024 → 768 → 640) |
| Want higher fidelity (more VRAM) | `UOCR_CROP_MODE=true` (gundam tiling) |
| Have a bigger GPU | `UOCR_QUANTIZATION=none` (full bf16, ~7 GB) |
| No GPU at all | `UOCR_DEVICE=cpu` (slow; minutes/page) |
