"""Server-side embedding providers for semantic search.

Deliberately NOT BYOK (unlike chat providers in ai_providers.py): every
tenant's chunks must live in ONE coherent vector space or cross-model
distances become meaningless and the index silently forks per credential.
The deployment operator picks the provider via EMBEDDING_PROVIDER; both
supported models emit 768-dim vectors so the vector(768) column never
depends on configuration.

Failures raise EmbeddingError. Callers (knowledge_index_service) are
fail-open: a dead embedding backend degrades search to keyword-only,
it never blocks ingestion.
"""
from abc import ABC, abstractmethod

import httpx
import structlog

from app.config import settings

logger = structlog.stdlib.get_logger()

DEFAULT_MODELS = {
    "ollama": "nomic-embed-text",
    "openai": "text-embedding-3-small",
}


class EmbeddingError(RuntimeError):
    """Embedding backend unavailable or returned malformed output."""


class EmbeddingProvider(ABC):
    model: str

    @abstractmethod
    def embed(self, texts: list[str]) -> list[list[float]]:
        """Embed a batch of texts; result order matches input order."""

    def _validate(self, vectors: list[list[float]], expected_count: int) -> list[list[float]]:
        if len(vectors) != expected_count:
            raise EmbeddingError(
                f"{self.model}: expected {expected_count} vectors, got {len(vectors)}"
            )
        for vec in vectors:
            if len(vec) != settings.EMBEDDING_DIM:
                raise EmbeddingError(
                    f"{self.model}: emitted {len(vec)} dims, schema requires "
                    f"{settings.EMBEDDING_DIM}. Use a 768-dim model "
                    "(nomic-embed-text / text-embedding-3-small)."
                )
        return vectors


class OllamaEmbeddingProvider(EmbeddingProvider):
    def __init__(self, model: str, base_url: str | None = None, timeout: int | None = None):
        self.model = model
        self.base_url = (base_url or settings.OLLAMA_BASE_URL).rstrip("/")
        self.timeout = timeout or settings.EMBEDDING_TIMEOUT_SECONDS

    def embed(self, texts: list[str]) -> list[list[float]]:
        try:
            resp = httpx.post(
                f"{self.base_url}/api/embed",
                json={"model": self.model, "input": texts},
                timeout=self.timeout,
            )
            resp.raise_for_status()
        except httpx.HTTPError as exc:
            raise EmbeddingError(f"Ollama embed failed: {exc}") from exc
        vectors = resp.json().get("embeddings")
        if not isinstance(vectors, list):
            raise EmbeddingError(
                f"Ollama returned no 'embeddings' field for model {self.model!r} "
                "(is the model pulled? `ollama pull nomic-embed-text`)"
            )
        return self._validate(vectors, len(texts))


class OpenAIEmbeddingProvider(EmbeddingProvider):
    def __init__(self, model: str, api_key: str | None = None, timeout: int | None = None):
        self.model = model
        self.api_key = api_key or settings.OPENAI_API_KEY
        self.timeout = timeout or settings.EMBEDDING_TIMEOUT_SECONDS
        if not self.api_key:
            raise EmbeddingError(
                "EMBEDDING_PROVIDER=openai requires OPENAI_API_KEY (server-level)."
            )

    def embed(self, texts: list[str]) -> list[list[float]]:
        from openai import OpenAI, OpenAIError

        try:
            client = OpenAI(api_key=self.api_key, timeout=self.timeout)
            # dimensions=768 truncates text-embedding-3-small's native 1536 to
            # match the vector(768) column (Matryoshka representation).
            resp = client.embeddings.create(
                model=self.model, input=texts, dimensions=settings.EMBEDDING_DIM
            )
        except OpenAIError as exc:
            raise EmbeddingError(f"OpenAI embed failed: {exc}") from exc
        ordered = sorted(resp.data, key=lambda d: d.index)
        return self._validate([d.embedding for d in ordered], len(texts))


def build_embedding_provider() -> EmbeddingProvider:
    provider = (settings.EMBEDDING_PROVIDER or "ollama").lower()
    model = settings.EMBEDDING_MODEL or DEFAULT_MODELS.get(provider, "")
    if provider == "openai":
        return OpenAIEmbeddingProvider(model=model)
    if provider == "ollama":
        return OllamaEmbeddingProvider(model=model)
    raise EmbeddingError(
        f"Unknown EMBEDDING_PROVIDER {settings.EMBEDDING_PROVIDER!r} (use 'ollama' or 'openai')."
    )
