#!/usr/bin/env bash
# Provision the Unlimited-OCR service venv (host-native, GPU).
set -euo pipefail
cd "$(dirname "$0")"
VENV=.venv

echo "[setup] creating venv with uv (python 3.12)"
uv venv --python 3.12 --clear "$VENV"

echo "[setup] installing torch 2.10 + torchvision (CUDA 12.6 wheels)"
uv pip install --python "$VENV/bin/python" \
  torch==2.10.0 torchvision==0.25.0 --index-url https://download.pytorch.org/whl/cu126

echo "[setup] installing remaining requirements"
uv pip install --python "$VENV/bin/python" -r requirements.txt

echo "[setup] verifying torch + cuda + bitsandbytes"
"$VENV/bin/python" - <<'PY'
import torch, transformers
print("torch", torch.__version__, "| cuda_available", torch.cuda.is_available(),
      "| device", torch.cuda.get_device_name(0) if torch.cuda.is_available() else None)
print("transformers", transformers.__version__)
try:
    import bitsandbytes as bnb
    print("bitsandbytes", bnb.__version__)
except Exception as e:
    print("bitsandbytes import FAILED:", e)
PY
echo "[setup] DONE"
