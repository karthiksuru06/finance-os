"""Semantic core unit tests: chunker, RRF fusion, embedding validation.

Pure-function tests — no DB, no network. The vector SQL arm is covered by
the tenancy predicates mirroring unified search (CRIT-1), exercised in CI
against real Postgres via the search router tests.
"""
from unittest.mock import patch

import pytest

from app.compliance.services.embedding_providers import (
    EmbeddingError,
    OllamaEmbeddingProvider,
    build_embedding_provider,
)
from app.compliance.services.knowledge_chunker import (
    MIN_CHUNK_CHARS,
    chunk_text,
)
from app.compliance.services.unified_search_service import (
    UnifiedSearchHit,
    rrf_fuse,
)


# ───────────────────────── chunker ─────────────────────────

def test_chunk_text_empty_and_trivial():
    assert chunk_text("") == []
    assert chunk_text("   \n\n  ") == []
    assert chunk_text("short") == []  # under MIN_CHUNK_CHARS


def test_chunk_text_single_paragraph_roundtrip():
    text = "A GST DRC-01 show cause notice under section 73 demands tax."
    chunks = chunk_text(text)
    assert chunks == [text]


def test_chunk_text_is_deterministic():
    text = ("Paragraph one about an income tax demand under section 156.\n\n" * 8) + (
        "Paragraph two about penalty proceedings under 270A." * 40
    )
    assert chunk_text(text) == chunk_text(text)


def test_chunk_text_respects_max_chars_and_overlap():
    long_para = "x" * 5000
    chunks = chunk_text(long_para, max_chars=1200, overlap=200)
    assert all(len(c) <= 1200 for c in chunks)
    # window step is max_chars - overlap, so consecutive windows share content
    assert chunks[0][-100:] in chunks[1] if len(chunks) > 1 else True
    assert all(len(c) >= MIN_CHUNK_CHARS for c in chunks)


def test_chunk_text_groups_small_paragraphs():
    paras = [f"Paragraph number {i} with some compliance content." for i in range(10)]
    chunks = chunk_text("\n\n".join(paras), max_chars=200)
    # groups several paragraphs per chunk instead of one chunk each
    assert 1 < len(chunks) < 10
    assert all(len(c) <= 200 for c in chunks)


# ───────────────────────── RRF fusion ─────────────────────────

def _hit(entity_type: str, entity_id: int, rank: float = 1.0) -> UnifiedSearchHit:
    return UnifiedSearchHit(
        entity_type=entity_type,
        entity_id=entity_id,
        rank=rank,
        title=f"{entity_type}-{entity_id}",
        snippet="",
        metadata={},
    )


def test_rrf_overlapping_entity_wins():
    keyword = [_hit("notice", 1), _hit("notice", 2), _hit("notice", 3)]
    semantic = [_hit("notice", 3), _hit("notice", 4)]
    fused = rrf_fuse([keyword, semantic])
    # notice 3 appears in both legs -> highest fused score
    assert fused[0].entity_id == 3
    keys = [(h.entity_type, h.entity_id) for h in fused]
    assert len(keys) == len(set(keys)), "fusion must dedupe entities"


def test_rrf_preserves_first_seen_hit_payload():
    keyword = [_hit("notice", 7)]
    keyword[0].snippet = "keyword snippet with <b>headline</b>"
    semantic = [_hit("notice", 7)]
    semantic[0].snippet = "raw chunk prefix"
    fused = rrf_fuse([keyword, semantic])
    assert fused[0].snippet.startswith("keyword snippet")


def test_rrf_empty_legs():
    assert rrf_fuse([[], []]) == []
    only = [_hit("document", 9)]
    assert [h.entity_id for h in rrf_fuse([only, []])] == [9]


# ───────────────────────── embedding providers ─────────────────────────

def test_build_provider_rejects_unknown(monkeypatch):
    from app.config import settings
    monkeypatch.setattr(settings, "EMBEDDING_PROVIDER", "nonsense")
    with pytest.raises(EmbeddingError):
        build_embedding_provider()


def test_ollama_provider_validates_dimensions():
    provider = OllamaEmbeddingProvider(model="nomic-embed-text")
    with patch("app.compliance.services.embedding_providers.httpx.post") as post:
        post.return_value.json.return_value = {"embeddings": [[0.1, 0.2]]}
        post.return_value.raise_for_status.return_value = None
        with pytest.raises(EmbeddingError, match="dims"):
            provider.embed(["hello world"])


def test_ollama_provider_happy_path():
    provider = OllamaEmbeddingProvider(model="nomic-embed-text")
    vec = [0.0] * 768
    with patch("app.compliance.services.embedding_providers.httpx.post") as post:
        post.return_value.json.return_value = {"embeddings": [vec, vec]}
        post.return_value.raise_for_status.return_value = None
        out = provider.embed(["a" * 30, "b" * 30])
    assert len(out) == 2 and len(out[0]) == 768


def test_ollama_provider_count_mismatch():
    provider = OllamaEmbeddingProvider(model="nomic-embed-text")
    with patch("app.compliance.services.embedding_providers.httpx.post") as post:
        post.return_value.json.return_value = {"embeddings": [[0.0] * 768]}
        post.return_value.raise_for_status.return_value = None
        with pytest.raises(EmbeddingError, match="expected 2"):
            provider.embed(["one", "two"])
