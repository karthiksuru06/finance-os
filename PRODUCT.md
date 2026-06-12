# Finance OS — Product Context

**Register:** product (dashboard app). The landing page at `/` is the one brand-register surface.

## What it is

AI-powered compliance operating system for Indian regulatory work. Ingests GST / Income Tax / MCA / RBI / SEBI notices (email, upload), classifies and risk-scores them, tracks statutory deadlines, drafts responses through a 4-stage approval chain, and keeps an immutable audit trail. Multi-tenant: one CA firm manages many client entities, each with its own GSTIN/PAN and team.

## Users

- **CA / tax consultant** triaging notices across many clients. Lives in the notices table and calendar. Bright office, daytime, dense data, deadline pressure.
- **Compliance head / CFO** approving responses, reading the executive dashboard.
- **Legal / finance team members** drafting, reviewing, attaching evidence.
- **Auditors** (time-bound, read-only).

## Tone

Institutional confidence: a well-kept ledger. Calm, precise, never playful, never shouty. Numbers are first-class citizens (amounts, GSTINs, deadlines, confidence scores) — always tabular, always legible. Urgency is communicated by hierarchy and one warm danger color, not by noise.

## Anti-references

- Generic SaaS admin template (blue accent, icon-in-tinted-square stat cards, identical card grids).
- Crypto/fintech dark-neon, glassmorphism, navy + gold "premium" reflex.
- Startup-landing gradient text and purple-on-white.

## Strategic principles

1. The data is the interface — chrome recedes, tables and documents lead.
2. One committed accent (ledger-green ink); danger (burnt sienna) is reserved exclusively for risk/overdue.
3. Light-first (daytime office work), dark mode is a true sibling, warm not blue-black.
4. Preserve the codebase's accessibility discipline (focus rings, reduced motion, ARIA) — it is above average and must not regress.
