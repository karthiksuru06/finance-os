#!/usr/bin/env bash
# Robust, resumable provisioning: install deps (with retries), then download weights.
# Run serially to avoid the bandwidth-contention timeouts seen when run concurrently.
set -uo pipefail
cd "$(dirname "$0")"
HF=/home/sraav/headroom/.venv/bin/hf

echo "[resume] $(date '+%H:%M:%S') installing python deps (torch/cuda/bnb)"
INSTALL_RC=1
for i in 1 2 3; do
  if UV_HTTP_TIMEOUT=600 bash setup_env.sh; then INSTALL_RC=0; break; fi
  echo "[resume] install attempt $i failed; retry in 10s (uv cache makes this fast)"
  sleep 10
done
echo "[resume] install exit=$INSTALL_RC"

echo "[resume] $(date '+%H:%M:%S') downloading model weights (resumes partial cache)"
for i in 1 2 3; do
  if UV_HTTP_TIMEOUT=600 "$HF" download baidu/Unlimited-OCR --local-dir models/Unlimited-OCR; then break; fi
  echo "[resume] download attempt $i failed; retry in 10s"
  sleep 10
done
echo "[resume] model size: $(du -sh models/Unlimited-OCR 2>/dev/null | cut -f1)"
echo "[resume] ALL DONE $(date '+%H:%M:%S') install_rc=$INSTALL_RC"
