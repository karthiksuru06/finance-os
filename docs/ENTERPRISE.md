# Finance OS — Enterprise Readiness

What is implemented today, where it lives, and what remains for full
SOC 2 / GDPR programs. "Implemented" means shipped and tested in this repo.

## Security controls (implemented)

| Control | Implementation | Where |
|---|---|---|
| Multi-tenant isolation | PostgreSQL RLS (FORCE) on tenant tables + explicit per-endpoint client_id predicates (defense in depth) | migrations 0015–0019, 0033, 0044, 0045; `TenantContextMiddleware` |
| RBAC | 7 roles × 18 permissions, flat matrix, enforced at the route layer | `permission_registry.py`, `require_compliance_permission` |
| MFA | TOTP enrollment + backup codes, per-account brute-force lockout with doubling lock window | `app/routers/auth.py`, Phase MFA migrations |
| Session security | Short-lived JWT access tokens; refresh tokens SHA-256-hashed at rest (migration 0043) | `app/utils/security.py`, `refresh_token.py` |
| Audit trail | Append-only `audit_logs` with DB trigger immutability; UPDATE/DELETE have NO RLS policy (denied); dead-letter JSONL on write failure | `audit_service.py`, migrations 0040 |
| Encryption of secrets | Fernet (AES-128-CBC + HMAC) for PII, TOTP secrets and BYOK AI keys; key rotation support (`FERNET_KEY_OLD`) | `pii_encryption.py` |
| AI guardrails | Scope-locked system prompts; copilot tools are read-only; citations validated against actual tool results (no fabricated provenance); BYOK keys per tenant | `ai_service.py`, `copilot_service.py`, `copilot_tools.py` |
| Rate limiting | slowapi per-route limits (auth 5/min, AI chat 10–15/min, uploads 10/min) | `app/utils/rate_limiter.py` |
| Workflow automation safety | Rules act AS their author through the same state machine + audit log; tenant guard on rule creation; re-entrancy guard against rule loops | `workflow_engine.py`, `routers/workflows.py` |
| SSRF protection | `OLLAMA_BASE_URL` validated to loopback/RFC1918 at startup | `config.py` |
| Supply chain | pip-audit + npm audit (advisory) and Trivy image scan (blocking on CRITICAL) in CI | `.github/workflows/ci.yml` |

## SOC 2 mapping (Trust Services Criteria)

- **CC6 (logical access):** RBAC + MFA + RLS + hashed refresh tokens — implemented.
- **CC7 (system operations):** healthchecks, structured logging, audit
  dead-letter alerting — implemented; centralized log retention/alerting
  pipeline is deployment-specific (gap: pick a SIEM destination).
- **CC8 (change management):** CI gates (tests, type checks, image scan)
  — implemented; branch-protection + mandatory review is a GitHub org
  setting (operational gap, not code).
- **A1 (availability):** compose healthchecks + restart policies; DR/backup
  policy is deployment-specific (Supabase PITR covers the managed path).

## GDPR posture

- PII encrypted at rest (Fernet) and scoped by tenant (RLS).
- Right to erasure: `documents`/`compliance_notices` cascade deletes include
  knowledge chunks (FK ON DELETE CASCADE in 0044) — embeddings never outlive
  their source record.
- Data residency: self-host or pick the Postgres region (Supabase).
- Gap: a formal DPA template and a data-subject-request runbook are
  organizational artifacts, not code.

## SSO (roadmap — deliberately not shipped in this pass)

Decision: generic OIDC is the right shape (works for Azure AD, Okta, Google
Workspace). PyJWT already supports JWKS (`PyJWKClient`), so no new
dependency is required. Design:

1. `GET /api/auth/sso/login` → 302 to the IdP authorize URL
   (`OIDC_ISSUER` discovery), `state` + `nonce` in signed cookies.
2. `GET /api/auth/sso/callback` → code exchange, `id_token` verified via
   JWKS (issuer + audience + nonce), user matched by verified email,
   then the EXISTING session issuance path (refresh-token hashing, MFA
   policy decision: SSO bypasses local MFA only when `OIDC_TRUST_MFA=true`).
3. JIT provisioning behind `OIDC_AUTO_PROVISION` (default false).

It was not implemented in this pass because untested authentication code is
worse than absent authentication code; the local auth + MFA path remains
the supported login.
