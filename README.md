# Finance OS

**The compliance operating system for Indian finance teams.** Every GST, Income-Tax, MCA, RBI and SEBI notice your clients receive — ingested, OCR'd, classified, risk-scored, deadline-tracked, drafted against, approved and audited, in one dark-first workbench with an AI copilot that has read everything.

Finance OS is multi-tenant: a CA firm (or an in-house finance team) manages many client entities, each with row-level-security isolation, its own team, branding and AI credentials.

---

## What's inside

| Module | What it does |
|---|---|
| **Command Center** | Executive dashboard: total financial exposure in ₹ by authority, deadline radar (overdue / 7-day / 30-day), risk mix, pipeline stages, urgent notices |
| **Notices** | Full lifecycle for regulatory notices: upload → OCR → AI field extraction → classification → risk scoring → assignment → response → resolution |
| **Review queue** | Triage workbench for low-confidence classifications, with confirm / re-classify / manual-flag actions |
| **Calendar** | Statutory deadline calendar (45 pre-seeded 2026 filings), holiday-aware deadline adjustment, **.ics export** to Google/Outlook |
| **Responses** | AI-drafted replies (BYOK) through a 4-stage Drafter → Reviewer → Legal → CFO approval chain with segregation of duties |
| **Reports** | Penalty by authority, volume by status, response-time percentiles — all downloadable as CSV |
| **Documents** | General document management: OCR ([Unlimited-OCR](https://huggingface.co/baidu/Unlimited-OCR) vision-language model, Tesseract fallback), ML classification, full-text + semantic search, sharing |
| **Search** | Hybrid retrieval: PostgreSQL FTS + pgvector embeddings fused with Reciprocal Rank Fusion; ask in plain language |
| **AI Copilot** | 8 specialist agents (GST, Income Tax, risk, deadlines…) with a tool-calling loop over your live data; answers carry validated citations |
| **Workflows** | If-this-then-that automation on notice events (status change, deadline proximity, risk tier) with full run history |
| **Knowledge graph** | Force-directed map of clients ↔ notices ↔ documents ↔ statutes |
| **Email center** | Gmail OAuth ingestion: regulatory senders auto-create notices, vendor invoices routed to the invoice dashboard |
| **Admin** | Users, roles, MFA, early access, audit log, AI provider config, organization settings |

**Stack:** FastAPI + SQLAlchemy + PostgreSQL 15 (pgvector) + Redis + Celery · Next.js 15 + React 19 + Tailwind · Ollama / OpenAI / Anthropic / Gemini for AI · [Unlimited-OCR](https://huggingface.co/baidu/Unlimited-OCR) VLM (host-native GPU service) for OCR, Tesseract fallback.

---

## Quickstart (local, Docker)

### Prerequisites

- Docker + Docker Compose v2
- ~4 GB free RAM for the stack
- *(optional, for AI features)* [Ollama](https://ollama.com) running on the host

### 1. Clone and configure

```bash
git clone https://github.com/10srav/sdms-compliance-os.git
cd sdms-compliance-os
```

Create `.env` in the repo root:

```env
# Required
SECRET_KEY=<openssl rand -hex 32>
POSTGRES_USER=postgres
POSTGRES_PASSWORD=<choose a password>
POSTGRES_DB=financeos
REDIS_PASSWORD=<choose a password>
DATABASE_URL=postgresql://postgres:<password>@db:5432/financeos

# Optional — encrypts MFA secrets + BYOK AI keys at rest
# (required before MFA or tenant AI-credential features will work)
FERNET_KEY=<python -c "from cryptography.fernet import Fernet; print(Fernet.generate_key().decode())">

# Optional — override host ports (defaults shown)
FINANCEOS_DB_PORT=5433
FINANCEOS_BACKEND_PORT=8010
FINANCEOS_FRONTEND_PORT=3010
```

### 2. Start the stack

```bash
docker compose up -d --build
```

Six containers come up under the `financeos` project: `db` (Postgres + pgvector), `cache` (Redis), `backend` (FastAPI), `worker` + `compliance-worker` (Celery), `frontend` (Next.js).

> **OCR engine (optional, host-native).** Primary OCR uses the [Unlimited-OCR](https://huggingface.co/baidu/Unlimited-OCR) vision-language model, which needs a GPU and so runs **on the host**, not in a container — the Celery worker calls it over HTTP at `host.docker.internal:8009`. Start it from [`ocr_service/`](ocr_service/README.md) (`bash ocr_service/run.sh`). If it isn't running, OCR automatically falls back to Tesseract (`OCR_FALLBACK_TESSERACT=true`), so the stack is fully functional without a GPU.

### 3. Migrate and seed

```bash
# Apply all database migrations
docker compose exec backend alembic upgrade head

# Seed demo users + a demo client with realistic notices
docker compose exec backend python scripts/seed_demo_users.py
docker compose exec backend python scripts/seed_demo_notices.py
```

### 4. Log in

Open **http://localhost:3010** and sign in with a demo account (all passwords `demo1234`):

| Email | App role | Compliance role |
|---|---|---|
| `ca.demo@financeos.local` | admin | CA consultant (full access) |
| `cfo.demo@financeos.local` | editor | CFO (final approval stage) |
| `legal.demo@financeos.local` | editor | Legal team |
| `staff.demo@financeos.local` | editor | Staff (drafting) |
| `auditor.demo@financeos.local` | viewer | Auditor (read + cross-client) |

After login, pick the demo client in the **SCOPE** block at the top of the sidebar — everything in the workbench is scoped to that client.

> On a fresh database the first `/register` becomes the bootstrap admin; after that, self-registration requires an early-access invitation approved from the admin panel (an emailed 7-day single-use link).

### 5. Enable AI (optional but recommended)

The default AI provider is **Ollama on the host** (free, private, no key). Pull the models the platform uses:

```bash
ollama pull qwen2.5:3b          # copilot chat + agents (qwen2.5:7b is better if you have RAM)
ollama pull nomic-embed-text    # semantic-search embeddings
```

Then index existing content into the vector store:

```bash
docker compose exec backend python scripts/backfill_embeddings.py
```

To use a hosted provider instead, set `FINANCEOS_LLM_PROVIDER=openai` (or `anthropic`, `gemini`) plus the matching API key in `.env` and restart. Tenants can also bring their own key per client at **Settings → AI** (stored Fernet-encrypted).

---

## Terminal client (CLI)

Finance OS ships a zero-dependency command-line client so the same data
is one keystroke away without leaving the terminal. It needs only Python
3.8+ — no `pip install`.

```bash
# put the launcher on your PATH (or symlink it)
export PATH="$PWD/bin:$PATH"

financeos login                      # prompts for email/password (+ MFA if enrolled)
financeos status                     # command-center: exposure, deadline radar, risk mix
financeos notices --status received  # filterable notices table
financeos notice 22                  # one notice in full
financeos deadlines                  # soonest-first deadline list
financeos search "fake invoicing" --mode semantic
financeos ask "which GST notices are due this week?" --agent gst
financeos calendar export -o deadlines.ics
financeos web /dashboard/compliance  # open the matching web page
```

Point it at a non-default server with `financeos login --url https://…`
or the `FINANCEOS_URL` env var. The session (tokens + active client) is
stored at `~/.config/financeos/session.json` with `0600` permissions;
`financeos logout` clears it. Output is colourised on a TTY and plain
when piped (honours `NO_COLOR`). Run `financeos --help` for everything.

## How each feature works

### Command Center (`/dashboard`)
The landing surface after login. Aggregates the active client's open notices into **financial exposure** (tax + interest + penalty on open notices, broken down by authority), a **deadline radar** (overdue / due ≤ 7 days / due ≤ 30 days), risk-tier mix, pipeline distribution and the urgent list. Every figure deep-links into the notices module.

### Clients and multi-tenancy (`/dashboard/compliance/clients`)
Admins create client entities (name, GSTIN/PAN, industry, branding logo). Each user holds a **membership** per client with one of 7 compliance roles (staff, legal_team, cfo, ca_consultant, auditor…) mapped to a 16-permission matrix. PostgreSQL **row-level security** enforces isolation at the database layer; senior auditors can be flagged *cross-client eligible* to view the whole portfolio in aggregate.

### Notice lifecycle (`/dashboard/compliance`)
1. **Intake** — create manually, upload a PDF/image at `/dashboard/compliance/notices/new`, or let Gmail ingestion auto-create from regulatory senders.
2. **Extraction** — a Celery worker calls the host-native Unlimited-OCR GPU service (Tesseract fallback) for text, then the AI extraction service pulls 14 canonical fields (notice number, authority, deadlines, tax demand, GSTIN…), each with a confidence score. High-confidence extractions auto-apply; anything below the gate routes to the review queue.
3. **Classification + risk** — authority/type classification, then a 0–100 risk score and tier (low → critical) with factor explanations. Critical notices auto-escalate.
4. **Work** — assign an owner, move the status through the pipeline (received → under review → response drafting → submitted → resolved), attach evidence, draft an AI response, run the approval chain.
5. **Close** — resolution is audited; the notice drops out of exposure and deadline feeds.

### Review queue (`/dashboard/compliance/review`)
Low-confidence classifications land here with reason buckets. Reviewers see segmented confidence bars against the 75% threshold and can **Confirm**, **Re-classify** or open the notice. Any member can manually flag a notice they believe the classifier got wrong.

### Calendar (`/dashboard/compliance/calendar`)
Month view merging your notices' response/hearing/appeal deadlines with the **statutory regulatory calendar** (GST returns, advance tax, MCA/RBI/SEBI filings, Indian public holidays). Deadline adjustment is holiday-aware. **Export `.ics`** (`GET /api/compliance/calendar/feed.ics`) downloads every live deadline as an iCalendar file for Google Calendar / Outlook.

### Responses and approvals (`/dashboard/compliance/notices/{id}/response`)
Draft manually or generate with AI (the draft quotes extracted figures verbatim and cites statute sections). Versioned drafts move through **Drafter → Reviewer → Legal → CFO** with segregation of duties — no self-approval, no single user clearing two stages.

### Reports (`/dashboard/compliance/reports`)
Penalty exposure by authority, notice volume by status, and response-time percentiles for the active client — viewable in-app, exportable as CSV.

### Audit log (`/dashboard/compliance/audit`)
Every consequential action (status transitions, approvals, AI calls, exports) writes an immutable audit row — a database trigger blocks UPDATE/DELETE even for the application role. AI audit rows are PII-redacted: hashes and field-key lists, never raw text.

### Documents (`/dashboard/documents`)
General-purpose DMS: PDF/PNG/JPG/TIFF/DOCX upload returns HTTP 202 and processes asynchronously (Unlimited-OCR vision-language model with automatic Tesseract fallback, ML categorization into bills/invoices/tax forms/bank statements/receipts/tickets). Full-text indexed, shareable with per-user permissions.

### Search (`/dashboard/search`)
Three modes: **keyword** (PostgreSQL FTS), **semantic** (pgvector cosine over `nomic-embed-text` embeddings), **hybrid** (both, fused with Reciprocal Rank Fusion). Semantic mode finds "show-cause notice about fake invoicing" even when those words never appear in the text. One query spans notices and documents, tenancy-filtered.

### AI Copilot (⌘K or the copilot panel)
A provider-agnostic agent loop with 8 specialists (GST agent, Income-Tax agent, deadline strategist, risk analyst…). Agents call **read-only tools** (search notices, fetch deadlines, aggregate exposure) and must cite tool results — citations are validated server-side against what the tools actually returned, so the copilot cannot invent sources. Works fully offline on Ollama.

### Workflows (`/dashboard/workflows`)
Rule builder: *when* (notice created / status changed / deadline within N days / risk tier ≥ X) → *then* (set status, assign, raise alert). Rules execute with the **rule author's** permissions, never the triggering user's. Every execution lands in the runs ledger; a nightly sweep catches deadline-proximity triggers.

### Knowledge graph (`/dashboard/graph`)
Zero-dependency force-directed SVG of the active client's compliance universe — notices cluster around statutes and documents; node size tracks liability. Click any node to deep-link.

### Email center (`/dashboard/email`)
Connect Gmail via OAuth (refresh tokens Fernet-encrypted). A scheduled scanner ingests attachments, auto-creates notices for regulatory senders, and routes vendor invoices to the invoice dashboard with T-3/T-1/overdue reminders.

### Admin (user menu → Admin panel)
User management with soft-delete + PII anonymization, MFA enrollment (TOTP), early-access invitations, organization settings, server AI-provider config, security posture page and the admin audit trail.

---

## Production deployment

`docker-compose.prod.yml` is the hardened variant (no source mounts, restart policies, healthchecks, resource limits). It **refuses to start** unless `SECRET_KEY`, `POSTGRES_PASSWORD`, `REDIS_PASSWORD` and `DATABASE_URL` are set.

```bash
docker compose -f docker-compose.prod.yml up -d --build
docker compose -f docker-compose.prod.yml exec backend alembic upgrade head
```

Prod ports default to backend `:8000`, frontend `:3000`. `NEXT_PUBLIC_API_URL` is baked into the frontend at **build** time — set it to the public backend URL before building. Terminate TLS in front (Caddy / nginx / ALB).

### Configuration reference

| Variable | Required | Purpose |
|---|---|---|
| `SECRET_KEY` | yes | JWT signing key |
| `DATABASE_URL` | yes | Postgres DSN (`postgresql://…@db:5432/…` inside compose) |
| `POSTGRES_USER/PASSWORD/DB` | yes | Database bootstrap |
| `REDIS_PASSWORD` | yes | Redis auth (cache, Celery broker, WebSocket pub/sub) |
| `FERNET_KEY` | for MFA/BYOK | At-rest encryption for MFA secrets + tenant AI keys |
| `FINANCEOS_LLM_PROVIDER` | no (default `ollama`) | Server-default AI provider: `ollama`, `openai`, `anthropic`, `gemini` |
| `FINANCEOS_LLM_TIMEOUT` | no (default `180`) | LLM call timeout in seconds (CPU inference is slow) |
| `OLLAMA_BASE_URL` | no | Defaults to `http://host.docker.internal:11434` |
| `OPENAI_API_KEY` etc. | per provider | Key for the chosen hosted provider |
| `GOOGLE_CLIENT_ID/SECRET` | for OAuth/Gmail | Google SSO + Gmail ingestion |
| `SMTP_HOST/PORT/USERNAME/PASSWORD/FROM_EMAIL` | for email | Invitation + alert email delivery (Gmail App Password works well; `SMTP_FROM_EMAIL` must equal `SMTP_USERNAME` on Gmail) |
| `FINANCEOS_*_PORT` | no | Host port overrides (dev defaults: 5433 / 8010 / 3010) |

See `backend/.env.example` for the full list. If SMTP is unset, invitation approval still succeeds and (in `DEBUG=true`) the registration link is logged to the backend console.

---

## Security model

- **AuthN:** JWT access tokens + opaque rotating refresh tokens stored **hashed** with reuse detection; bcrypt passwords; optional TOTP MFA; OAuth SSO (Google/Microsoft); rate limiting on every auth route.
- **AuthZ:** three app roles (admin/editor/viewer) × seven compliance roles via per-client memberships and a 16-permission registry, enforced per route.
- **Tenancy:** PostgreSQL row-level security on every compliance table plus explicit `client_id` predicates in queries (defense in depth); documents use owner + explicit share grants.
- **Audit:** immutability enforced by DB trigger + `REVOKE`; AI audit rows store hashes, never content.
- **Secrets:** tenant AI keys and MFA secrets Fernet-encrypted at rest; `.env` never committed.
- **Uploads:** extension + magic-byte validation; SVG rejected on logo upload (XSS).

Details in [`docs/security/SECURITY.md`](docs/security/SECURITY.md).

---

## Development

```bash
# Backend tests (needs Postgres on :5433 and Redis on :6379)
docker run -d --rm --name financeos-test-redis -p 6379:6379 redis:7-alpine
cd backend && pytest

# Frontend type-check + build
cd frontend && npx tsc --noEmit && npm run build
```

Repository layout:

```
backend/
  app/                 FastAPI app — routers, services, models
  app/compliance/      the compliance OS: 18 routers, RLS models, agents, workflows
  alembic/versions/    45+ migrations (0044 pgvector, 0045 workflows)
  scripts/             demo seeders + embedding backfill
  tests/               700+ tests
frontend/
  src/app/             Next.js App Router — landing, auth, /dashboard/**
  src/components/      design system (PageHeader, ledger tables) + feature components
  src/lib/api/         typed API clients
docs/                  architecture, security, deployment, status reports
```

Design system: dark-first **"Obsidian Ledger"** — OKLCH viridian-graphite tokens in `globals.css`, Newsreader display serif, IBM Plex Mono data type, hairline ledger tables. Light theme available from the topbar toggle.

---

## Troubleshooting

| Symptom | Fix |
|---|---|
| Copilot returns 412 "No AI provider" | Set `FINANCEOS_LLM_PROVIDER` or add a BYOK key at Settings → AI; for Ollama, make sure it's running on the host |
| Copilot times out | CPU inference is slow — raise `FINANCEOS_LLM_TIMEOUT` or pull a smaller model (`qwen2.5:3b`) |
| Semantic search returns nothing | `ollama pull nomic-embed-text`, then run `scripts/backfill_embeddings.py` |
| MFA / AI-credential endpoints 500 | Set `FERNET_KEY` |
| Frontend can't reach the API | `NEXT_PUBLIC_API_URL` is baked at build time — rebuild the frontend image after changing it |
| Port already in use | Override `FINANCEOS_DB_PORT` / `FINANCEOS_BACKEND_PORT` / `FINANCEOS_FRONTEND_PORT` |

Historical engineering logs and audit reports live under [`docs/status/`](docs/status/).

---

## Team

**Sravan** (10srav) — Development Lead
**Jyothika** — core member

Built for **Product Labs, IIIT Hyderabad**.
