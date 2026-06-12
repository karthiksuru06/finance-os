# Finance OS — Platform Blueprint

The architecture as it now stands after the Finance OS expansion
(semantic core, copilot, multi-agent layer, workflow engine, knowledge
graph, command palette, new landing). For enterprise controls see
`ENTERPRISE.md`; for visual rules see `/DESIGN.md`; for product
positioning see `/PRODUCT.md`.

## System architecture

```
┌────────────────────────── Next.js 15 (financeos-frontend) ─────────────────────────┐
│ Landing (dark marketing register)   Dashboard shell (Ledger Ink)                   │
│ ⌘K Command Palette ── hybrid search ── deep links                                  │
│ Copilot Panel ── 8 agents ── markdown + validated citations + tool trace           │
│ Pages: Command Center · Notices · Documents · Workflows · Knowledge Graph · ...    │
└──────────────┬─────────────────────────────────────────────────────────────────────┘
               │ REST /api (JWT + X-Client-Id tenant header)
┌──────────────┴────────────── FastAPI (financeos-backend) ──────────────────────────┐
│ TenantContextMiddleware → ContextVars → per-statement RLS session vars             │
│ RBAC route deps (7 roles × 18 permissions)        slowapi rate limits              │
│                                                                                     │
│ Copilot engine (provider-agnostic JSON tool loop, read-only tools)                 │
│   └─ agents_registry (8 specs) · copilot_tools · citation validation              │
│ Unified search: Postgres FTS ∪ pgvector cosine → RRF fusion                        │
│ Workflow engine: trigger → conditions → actions (as rule author, audited)         │
│ Graph service: relational rows → nodes/edges projection                            │
│ AI providers: Anthropic/OpenAI/Google/Ollama behind one ABC, BYOK + compression    │
└────┬───────────────┬──────────────────────────┬────────────────────────────────────┘
     │               │                          │
┌────┴────┐   ┌──────┴──────┐    ┌──────────────┴───────────────┐
│ Redis   │   │ Celery       │    │ PostgreSQL 16 + pgvector     │
│ broker  │   │ default queue│    │ RLS-forced tenant tables     │
└─────────┘   │ compliance   │    │ FTS tsvector + HNSW vectors  │
              │ queue (ML)   │    │ append-only audit_logs       │
              └──────────────┘    └──────────────────────────────┘
```

## Semantic core

- `compliance_knowledge_chunks` (migration 0044): one row per embedded
  chunk; `vector(768)`, HNSW cosine index; `embedding_model` per row so a
  model switch re-embeds lazily via `scripts/backfill_embeddings.py`.
- Asymmetric tenancy preserved (CRIT-1): notice chunks carry `client_id`
  (RLS), document chunks carry `owner_user_id` + `document_permissions`
  widening — the CHECK constraint makes unscoped rows unrepresentable.
- Embeddings are server-side (`EMBEDDING_PROVIDER`: ollama/openai, both
  768-dim) — deliberately NOT BYOK so all tenants share one vector space.
- Ingestion is fail-open and out-of-band: notice creation dispatches a
  Celery task; document OCR embeds in-worker post-commit.
- Retrieval: `hybrid_search()` = FTS legs ∪ vector leg → Reciprocal Rank
  Fusion (k=60), pagination after fusion, graceful keyword fallback with
  an honest `mode` field in the response.

## Copilot & agents

- One engine, eight agents (`agents_registry.py`) — an agent is a system
  addendum + tool subset, not a separate model. Scope-locked, OUT_OF_SCOPE
  contract preserved.
- Provider-agnostic JSON protocol (works on a 3B local model): one JSON
  object per turn, `{"action":"tool"|"final"}`; one corrective retry on
  malformed output; hard round cap.
- Tools are read-only by construction; mutations stay behind their
  permission-gated endpoints. Citations are validated against the tuples
  tools actually returned — fabricated provenance is dropped.

## Workflow engine

- Rules are data: trigger (`notice_created` / `notice_status_changed` /
  `deadline_within`) + JSONB conditions + JSONB actions (migration 0045).
- Actions execute AS THE RULE AUTHOR through `transition_notice_status`,
  so the state machine, timeline, and immutable audit all apply; a
  ContextVar re-entrancy guard prevents rule ping-pong.
- Time triggers run on Celery beat (daily sweep, deduped per rule+notice+day).
- Tenant guard at creation: a rule's client_id must match the caller's
  active client scope (security review finding, fixed).

## Deployment

- Compose project `financeos` — deliberately separate containers/volumes
  /ports from the legacy `smartdocs-*` stack so both products coexist
  (dev ports: db 5433, backend 8010, frontend 3010; override via
  `FINANCEOS_*_PORT`).
- DB image `pgvector/pgvector:pg16` everywhere (dev/prod/CI); Supabase
  ships pgvector natively for the managed path.
- CI: migrations + 767-test suite against real Postgres+pgvector, tsc +
  Next build, pip/npm audits, Trivy image scan.

## Scalability path

1. Vector search: HNSW already O(log n); shard by tenant only past ~10M chunks.
2. Copilot: stateless turns → horizontal API scaling; move tool execution
   behind a queue only if tool latency grows past interactive budgets.
3. FTS → external search engine remains a single-file swap
   (`unified_search_service` contract).
4. Workflow sweep is O(rules × open notices) daily — index-bound; move to
   event-sourced triggers if rule counts exceed thousands.

## Roadmap (not yet shipped)

- OIDC SSO (designed in `ENTERPRISE.md`)
- Workflow actions: AI response drafting + outbound email (needs approval-
  chain integration), webhooks
- Real-time collaboration (websocket presence on notice detail)
- Contract lifecycle module (CLM) on the same chunk/agent substrate
