"""Command handlers for the Finance OS CLI."""
from __future__ import annotations

import getpass
import os
import re
import sys
import webbrowser
from typing import Optional

_TAG = re.compile(r"<[^>]+>")


def _clean_snippet(text: str) -> str:
    """ts_headline marks matches with <b>…</b>; render them as accent
    highlight in the terminal and drop any other stray markup."""
    text = text.replace("<b>", r.ACCENT).replace("</b>", r.RESET)
    return _TAG.sub("", text)

from . import render as r
from .http import ApiClient, ApiError, AuthExpired
from .session import Session

# ── tone maps mirroring the web app ────────────────────────────────
RISK_TONE = {"critical": "danger", "high": "danger", "medium": "warning", "low": "success"}
STATUS_LABEL = {
    "received": "Received",
    "under_review": "Under review",
    "response_drafted": "Drafted",
    "submitted": "Submitted",
    "resolved": "Resolved",
    "dismissed": "Dismissed",
}


def _require_auth(session: Session) -> None:
    if not session.is_authenticated:
        r.error("not signed in — run `financeos login`")
        sys.exit(2)


def _require_scope(session: Session) -> None:
    if session.active_client_id is None:
        r.error("no active client — run `financeos clients` then `financeos use <id>`")
        sys.exit(2)


def _days_chip(days_left: Optional[int], overdue: bool) -> str:
    if days_left is None:
        return r.chip("—")
    if overdue:
        return r.chip(f"{abs(days_left)}d over", "danger")
    if days_left <= 7:
        return r.chip(f"{days_left}d left", "warning")
    return r.chip(f"{days_left}d left", "default")


# ── auth ───────────────────────────────────────────────────────────

def cmd_login(args, session: Session, api: ApiClient) -> int:
    if args.url:
        session.base_url = args.url
    email = args.email or input("Email: ").strip()
    # Read the password interactively, or from an env var for automation —
    # never from a command-line flag, which `ps` would expose to other users.
    password = os.environ.get("FINANCEOS_PASSWORD") or getpass.getpass("Password: ")
    try:
        data = api.post(
            "/api/auth/login",
            body={"email": email, "password": password},
            auth=False,
        )
    except ApiError as e:
        r.error(f"login failed: {e.detail}")
        return 1

    if data.get("mfa_required"):
        code = (os.environ.get("FINANCEOS_MFA_CODE") or input("MFA code: ")).strip()
        try:
            data = api.post(
                "/api/auth/mfa/verify",
                body={"mfa_token": data["mfa_token"], "code": code},
                auth=False,
            )
        except ApiError as e:
            r.error(f"MFA verification failed: {e.detail}")
            return 1

    user = data.get("user") or {}
    session.set_tokens(
        data["access_token"], data.get("refresh_token"), user.get("email", email)
    )
    session.save()
    r.ok(f"signed in as {r.ACCENT}{user.get('email', email)}{r.RESET}")

    # Auto-select the only client if there's exactly one membership.
    try:
        memberships = api.get("/api/compliance/clients/me", tenant=False)
        if isinstance(memberships, list) and len(memberships) == 1:
            session.active_client_id = memberships[0]["client_id"]
            session.save()
            r.ok(f"active client set to #{session.active_client_id}")
        elif isinstance(memberships, list) and memberships:
            print(f"  {r.DIM}{len(memberships)} clients available — "
                  f"`financeos clients` then `financeos use <id>`{r.RESET}")
    except ApiError:
        pass
    return 0


def cmd_logout(args, session: Session, api: ApiClient) -> int:
    if session.refresh_token:
        try:
            api.post("/api/auth/logout", body={"refresh_token": session.refresh_token})
        except ApiError:
            pass
    session.clear()
    r.ok("signed out")
    return 0


def cmd_whoami(args, session: Session, api: ApiClient) -> int:
    _require_auth(session)
    r.header("Session", session.email or "unknown")
    print(r.field("server", session.base_url))
    print(r.field("active client", str(session.active_client_id or "—")))
    print()
    return 0


# ── clients / scope ────────────────────────────────────────────────

def cmd_clients(args, session: Session, api: ApiClient) -> int:
    _require_auth(session)
    memberships = api.get("/api/compliance/clients/me", tenant=False)
    rows = []
    for m in memberships or []:
        cid = m["client_id"]
        active = "→" if cid == session.active_client_id else ""
        rows.append([active, f"#{cid}", m.get("compliance_role", "—")])
    r.header("Clients", "Your memberships")
    r.table(["", "client", "role"], rows)
    print(f"\n  {r.DIM}select with `financeos use <id>`{r.RESET}\n")
    return 0


def cmd_use(args, session: Session, api: ApiClient) -> int:
    _require_auth(session)
    session.active_client_id = args.client_id
    session.save()
    r.ok(f"active client set to #{args.client_id}")
    return 0


# ── command center ─────────────────────────────────────────────────

def cmd_status(args, session: Session, api: ApiClient) -> int:
    _require_auth(session)
    _require_scope(session)
    d = api.get("/api/compliance/command-center", tenant=True)

    r.header("Command center", f"Client #{session.active_client_id}")
    exposure = d.get("exposure", {})
    dl = d.get("deadlines", {})
    print(r.field("open notices", str(d.get("open_total", 0)), "accent"))
    print(r.field("exposure", r.inr(exposure.get("total")), "gold"))
    print(r.field("overdue", str(dl.get("overdue", 0)),
                  "danger" if dl.get("overdue") else "default"))
    print(r.field("due ≤ 7d", str(dl.get("next_7", 0)),
                  "warning" if dl.get("next_7") else "default"))
    print(r.field("due ≤ 30d", str(dl.get("next_30", 0))))

    # exposure by authority
    by_auth = exposure.get("by_authority", {})
    if by_auth:
        print(f"\n  {r.kicker('exposure by authority')}")
        total = sum(float(v) for v in by_auth.values()) or 1.0
        for auth, val in sorted(by_auth.items(), key=lambda kv: -float(kv[1])):
            meter = r.bar(float(val), total, 18, "gold")
            print(f"  {auth:<6} {meter}  {r.inr(val)}")

    # risk mix
    tiers = d.get("counts", {}).get("by_risk_tier", {})
    if tiers:
        print(f"\n  {r.kicker('risk mix')}")
        for tier in ("critical", "high", "medium", "low"):
            if tier in tiers:
                print(f"  {r.chip(tier.title(), RISK_TONE.get(tier, 'default')):<22} {tiers[tier]}")

    # urgent
    urgent = dl.get("urgent", [])
    if urgent:
        print(f"\n  {r.kicker('urgent deadlines')}")
        rows = []
        for n in urgent[:8]:
            rows.append([
                f"#{n['id']}",
                n["notice_number"],
                n["authority"],
                _days_chip(n.get("days_left"), n.get("overdue", False)),
                r.inr(n.get("total_liability")),
            ])
        r.table(["id", "notice", "auth", "deadline", "liability"], rows,
                aligns=["l", "l", "l", "l", "r"])
    print()
    return 0


# ── notices ────────────────────────────────────────────────────────

def cmd_notices(args, session: Session, api: ApiClient) -> int:
    _require_auth(session)
    _require_scope(session)
    data = api.get(
        "/api/compliance/notices",
        tenant=True,
        params={
            "status": args.status,
            "authority": args.authority,
            "page_size": args.limit,
        },
    )
    items = data.get("items", [])
    r.header("Notices", f"{data.get('total', len(items))} total · client #{session.active_client_id}")
    rows = []
    for n in items:
        rows.append([
            f"#{n['id']}",
            n["notice_number"],
            n["authority"],
            r.chip(STATUS_LABEL.get(n["status"], n["status"]),
                   "accent" if n["status"] not in ("resolved", "dismissed") else "default"),
            r.chip((n.get("risk_tier") or "—").title(), RISK_TONE.get(n.get("risk_tier"), "default")),
            n.get("response_deadline") or "—",
            r.inr(n.get("total_liability")),
        ])
    r.table(
        ["id", "notice", "auth", "status", "risk", "deadline", "liability"],
        rows,
        aligns=["l", "l", "l", "l", "l", "l", "r"],
    )
    print()
    return 0


def cmd_notice(args, session: Session, api: ApiClient) -> int:
    _require_auth(session)
    _require_scope(session)
    try:
        n = api.get(f"/api/compliance/notices/{args.notice_id}", tenant=True)
    except ApiError as e:
        r.error(f"notice #{args.notice_id}: {e.detail}")
        return 1

    r.header(f"Notice #{n['id']}", n["notice_number"])
    print(r.field("authority", n["authority"]))
    print(r.field("status", STATUS_LABEL.get(n["status"], n["status"]), "accent"))
    tier = n.get("risk_tier")
    print(r.field("risk", f"{(tier or '—').title()} ({n.get('risk_score') or '—'})",
                  RISK_TONE.get(tier, "default")))
    print(r.field("received", str(n.get("received_date") or "—")))
    print(r.field("response due", str(n.get("response_deadline") or "—")))
    if n.get("hearing_date"):
        print(r.field("hearing", str(n["hearing_date"])))
    if n.get("appeal_deadline"):
        print(r.field("appeal due", str(n["appeal_deadline"])))
    print()
    print(r.field("tax demand", r.inr(n.get("tax_demand"))))
    print(r.field("interest", r.inr(n.get("interest"))))
    print(r.field("penalty", r.inr(n.get("penalty"))))
    print(r.field("total", r.inr(n.get("total_liability")), "gold"))
    sections = n.get("legal_sections") or []
    if sections:
        print()
        print(r.field("sections", ", ".join(sections)))
    print(f"\n  {r.DIM}open in app: {session.base_url.replace('8010','3010')}"
          f"/dashboard/compliance/notices/{n['id']}{r.RESET}\n")
    return 0


def cmd_deadlines(args, session: Session, api: ApiClient) -> int:
    _require_auth(session)
    _require_scope(session)
    d = api.get("/api/compliance/command-center", tenant=True)
    urgent = d.get("deadlines", {}).get("urgent", [])
    r.header("Deadlines", "Soonest first")
    rows = []
    for n in urgent:
        rows.append([
            f"#{n['id']}",
            n["notice_number"],
            n["authority"],
            _days_chip(n.get("days_left"), n.get("overdue", False)),
            n.get("response_deadline") or "—",
            r.inr(n.get("total_liability")),
        ])
    r.table(["id", "notice", "auth", "when", "date", "liability"], rows,
            aligns=["l", "l", "l", "l", "l", "r"])
    print()
    return 0


# ── search ─────────────────────────────────────────────────────────

def cmd_search(args, session: Session, api: ApiClient) -> int:
    _require_auth(session)
    _require_scope(session)
    data = api.get(
        "/api/compliance/search/unified",
        tenant=True,
        params={"q": args.query, "mode": args.mode, "page_size": args.limit},
    )
    hits = data.get("items", [])
    mode = data.get("effective_mode") or data.get("mode") or args.mode
    r.header("Search", f'"{args.query}" · {mode}')
    if not hits:
        print(f"  {r.DIM}no matches{r.RESET}\n")
        return 0
    for h in hits:
        etype = h.get("entity_type", "?")
        ref = f"#{h.get('entity_id')}" if h.get("entity_id") else ""
        title = _clean_snippet(h.get("title") or "(untitled)")
        print(f"  {r.chip(etype.upper(), 'accent')} {r.BOLD}{title}{r.RESET} {r.SUBTLE}{ref}{r.RESET}")
        snippet = h.get("snippet")
        if snippet and snippet != h.get("title"):
            print(f"    {r.DIM}{_clean_snippet(snippet)[:160]}{r.RESET}")
    print()
    return 0


# ── copilot ────────────────────────────────────────────────────────

def cmd_agents(args, session: Session, api: ApiClient) -> int:
    _require_auth(session)
    _require_scope(session)
    agents = api.get("/api/compliance/copilot/agents", tenant=True)
    r.header("Copilot agents", f"{len(agents)} specialists")
    for a in agents:
        print(f"  {r.chip(a['key'], 'accent'):<26} {r.BOLD}{a.get('title', '')}{r.RESET}")
        if a.get("tagline"):
            print(f"    {r.DIM}{a['tagline']}{r.RESET}")
    print()
    return 0


def cmd_ask(args, session: Session, api: ApiClient) -> int:
    _require_auth(session)
    _require_scope(session)
    question = " ".join(args.question)
    r.header("Copilot", args.agent or "auto")
    print(f"  {r.DIM}thinking… (local inference can take a moment){r.RESET}")
    try:
        resp = api.post(
            "/api/compliance/copilot/chat",
            tenant=True,
            # The copilot runs a multi-step tool loop against the LLM; on local
            # CPU inference a turn can take well over a minute, so allow more
            # than the default request timeout (matches the server LLM ceiling).
            timeout=200,
            body={
                "messages": [{"role": "user", "content": question}],
                "agent": args.agent,
            },
        )
    except ApiError as e:
        if e.status == 412:
            r.error("no AI provider configured — set FINANCEOS_LLM_PROVIDER "
                    "or add a key at Settings → AI")
        else:
            r.error(f"copilot: {e.detail}")
        return 1
    print("\033[1A\033[2K", end="")  # clear the "thinking" line
    print(f"  {resp.get('answer', '(no answer)')}\n")
    for c in resp.get("citations", []):
        label = c.get("label") or c.get("title") or c.get("ref") or "source"
        print(f"  {r.DIM}↳ {label}{r.RESET}")
    print()
    return 0


# ── calendar export ────────────────────────────────────────────────

def cmd_calendar(args, session: Session, api: ApiClient) -> int:
    _require_auth(session)
    _require_scope(session)
    blob = api.get("/api/compliance/calendar/feed.ics", tenant=True, raw=True)
    out = args.output or "financeos-deadlines.ics"
    with open(out, "wb") as fh:
        fh.write(blob)
    events = blob.count(b"BEGIN:VEVENT")
    r.ok(f"wrote {events} deadline events to {r.ACCENT}{out}{r.RESET}")
    return 0


# ── web ────────────────────────────────────────────────────────────

def cmd_web(args, session: Session, api: ApiClient) -> int:
    if not session.base_url.startswith(("http://", "https://")):
        r.error("session server URL is not http(s) — run `financeos login --url`")
        return 1
    url = session.base_url.replace("8010", "3010")
    path = args.path or "/dashboard"
    # Reject protocol-relative ("//host") or non-rooted paths so a crafted
    # path can't redirect the browser to another origin.
    if not path.startswith("/") or path.startswith("//"):
        r.error("path must start with a single '/'")
        return 1
    full = url + path
    r.ok(f"opening {full}")
    try:
        webbrowser.open(full)
    except Exception:
        print(f"  {r.DIM}open manually: {full}{r.RESET}")
    return 0
