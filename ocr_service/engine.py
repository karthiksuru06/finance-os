"""Unlimited-OCR inference engine.

Loads baidu/Unlimited-OCR (DeepSeek-OCR lineage: DeepSeek-V2 MoE LM + SAM-B/CLIP-L
vision tower) once and serves OCR over a process-wide lock (single GPU, model
.infer() is not re-entrant).

Quantization: the model is ~3.3B params (~6.6 GB bf16) which does not fit the
4 GB RTX 2050. We load the DeepSeek MoE transformer in 4-bit NF4 (bitsandbytes)
and keep the vision tower, projector and lm_head in bf16 so OCR fidelity holds.
All tunables are env vars so memory can be dialled to the card without code edits.
"""
from __future__ import annotations

import logging
import os
import re
import threading
import time
from io import BytesIO

import torch
from PIL import Image

logger = logging.getLogger("uocr.engine")

_HERE = os.path.dirname(os.path.abspath(__file__))

# The "document parsing." prompt emits grounding annotations of the form
#   <|det|>label [x1, y1, x2, y2]<|/det|>actual text
# interleaved with the recognised text. The downstream compliance/LLM pipeline
# replaced plain-text Tesseract output, so strip the layout markers and any
# stray special tokens to hand back clean text/markdown.
_DET_RE = re.compile(r"<\|det\|>.*?<\|/det\|>", re.S)
_SPECIAL_RE = re.compile(r"<\|(?:ref|/ref|grounding|image|/image)\|>")


def _clean_output(text: str) -> str:
    text = _DET_RE.sub("", text)
    text = _SPECIAL_RE.sub("", text)
    # collapse the runs of spaces left where a marker was removed, per line
    lines = [re.sub(r"[ \t]{2,}", " ", ln).strip() for ln in text.splitlines()]
    # drop leading/trailing blank lines but keep internal structure
    return "\n".join(lines).strip()


def _env_bool(name: str, default: bool) -> bool:
    return os.getenv(name, str(default)).strip().lower() in {"1", "true", "yes", "on"}


class Settings:
    model_path: str = os.getenv("UOCR_MODEL_PATH", os.path.join(_HERE, "models", "Unlimited-OCR"))
    device: str = os.getenv("UOCR_DEVICE", "cuda")
    quantization: str = os.getenv("UOCR_QUANTIZATION", "4bit").lower()  # 4bit | none
    # base mode (crop_mode=False) uses a single global view -> lowest VRAM. Gundam
    # (crop_mode=True) tiles the page for higher fidelity but stacks many crops on
    # the GPU at once, which OOMs a 4 GB card on dense pages.
    crop_mode: bool = _env_bool("UOCR_CROP_MODE", False)
    base_size: int = int(os.getenv("UOCR_BASE_SIZE", "1024"))
    image_size: int = int(os.getenv("UOCR_IMAGE_SIZE", "1024"))
    max_length: int = int(os.getenv("UOCR_MAX_LENGTH", "8192"))
    no_repeat_ngram_size: int = int(os.getenv("UOCR_NO_REPEAT_NGRAM", "35"))
    ngram_window: int = int(os.getenv("UOCR_NGRAM_WINDOW", "128"))
    prompt: str = os.getenv("UOCR_PROMPT", "<image>document parsing.")
    # Hard cap on input dimension; oversized scans are downscaled before inference
    # (mirrors the backend's pixel guard and protects host RAM during PIL decode).
    max_pixels_side: int = int(os.getenv("UOCR_MAX_PIXELS_SIDE", "4000"))
    # When set (e.g. "3GiB"), spill overflow layers to CPU via accelerate instead
    # of OOMing at load. Slower for offloaded layers but guarantees a working load.
    max_gpu_mem: str = os.getenv("UOCR_MAX_GPU_MEM", "").strip()


SETTINGS = Settings()


class UnlimitedOCREngine:
    def __init__(self, settings: Settings = SETTINGS):
        self.s = settings
        self._lock = threading.Lock()
        self._tokenizer = None
        self._model = None
        self._loaded = False
        self._load_error: str | None = None

    # ---- lifecycle -------------------------------------------------------
    def load(self) -> None:
        from transformers import AutoModel, AutoTokenizer

        s = self.s
        t0 = time.time()
        logger.info("loading Unlimited-OCR from %s (device=%s quant=%s)", s.model_path, s.device, s.quantization)

        tokenizer = AutoTokenizer.from_pretrained(s.model_path, trust_remote_code=True)

        load_kwargs = dict(
            trust_remote_code=True,
            use_safetensors=True,
            torch_dtype=torch.bfloat16,
            attn_implementation="eager",  # no flash-attn -> no nvcc/compile needed
            low_cpu_mem_usage=True,
        )

        use_quant = s.quantization == "4bit" and s.device == "cuda"
        if use_quant:
            from transformers import BitsAndBytesConfig

            load_kwargs["quantization_config"] = BitsAndBytesConfig(
                load_in_4bit=True,
                bnb_4bit_quant_type="nf4",
                bnb_4bit_compute_dtype=torch.bfloat16,
                bnb_4bit_use_double_quant=True,
                # keep vision tower, projector and head in bf16 for OCR fidelity
                llm_int8_skip_modules=["sam_model", "vision_model", "projector", "lm_head"],
                llm_int8_enable_fp32_cpu_offload=bool(s.max_gpu_mem),
            )
            if s.max_gpu_mem:
                load_kwargs["device_map"] = "auto"
                load_kwargs["max_memory"] = {0: s.max_gpu_mem, "cpu": "24GiB"}
            else:
                load_kwargs["device_map"] = {"": 0}

        try:
            model = AutoModel.from_pretrained(s.model_path, **load_kwargs)
        except TypeError:
            # Older custom configs ignore attn_implementation kwarg; set it on the config.
            load_kwargs.pop("attn_implementation", None)
            from transformers import AutoConfig

            cfg = AutoConfig.from_pretrained(s.model_path, trust_remote_code=True)
            cfg._attn_implementation = "eager"
            model = AutoModel.from_pretrained(s.model_path, config=cfg, **load_kwargs)

        model.eval()
        if not use_quant:
            model = model.to(s.device)

        self._tokenizer = tokenizer
        self._model = model
        self._loaded = True
        logger.info("model ready in %.1fs | %s", time.time() - t0, self.vram_summary())

    def vram_summary(self) -> str:
        if not torch.cuda.is_available():
            return "cuda unavailable"
        alloc = torch.cuda.memory_allocated() / 1024**3
        reserved = torch.cuda.memory_reserved() / 1024**3
        free, total = torch.cuda.mem_get_info()
        return f"vram alloc={alloc:.2f}G reserved={reserved:.2f}G free={free/1024**3:.2f}G/{total/1024**3:.2f}G"

    @property
    def loaded(self) -> bool:
        return self._loaded

    # ---- inference -------------------------------------------------------
    def _prepare_image(self, image_bytes: bytes, tmp_dir: str) -> str:
        img = Image.open(BytesIO(image_bytes)).convert("RGB")
        cap = self.s.max_pixels_side
        if max(img.size) > cap:
            scale = cap / max(img.size)
            img = img.resize((max(1, int(img.width * scale)), max(1, int(img.height * scale))))
        path = os.path.join(tmp_dir, "input.png")
        img.save(path)
        return path

    def ocr_bytes(self, image_bytes: bytes, prompt: str | None = None) -> dict:
        if not self._loaded:
            raise RuntimeError(self._load_error or "model not loaded")
        import tempfile

        s = self.s
        with tempfile.TemporaryDirectory() as td:
            img_path = self._prepare_image(image_bytes, td)
            out_dir = os.path.join(td, "out")
            t0 = time.time()
            with self._lock:
                try:
                    with torch.no_grad():
                        text = self._model.infer(
                            self._tokenizer,
                            prompt=prompt or s.prompt,
                            image_file=img_path,
                            output_path=out_dir,
                            base_size=s.base_size,
                            image_size=s.image_size,
                            crop_mode=s.crop_mode,
                            max_length=s.max_length,
                            no_repeat_ngram_size=s.no_repeat_ngram_size,
                            ngram_window=s.ngram_window,
                            temperature=0.0,
                            eval_mode=True,  # returns the decoded markdown string
                        )
                finally:
                    if s.device == "cuda":
                        torch.cuda.empty_cache()
            return {"text": _clean_output(text or ""), "elapsed_s": round(time.time() - t0, 2)}


ENGINE = UnlimitedOCREngine()
