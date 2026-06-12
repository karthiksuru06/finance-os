"""Tool registry for the Finance OS Copilot (provider-agnostic tool loop).

Each tool is a plain read-only function over org data. Handlers receive the
authenticated (user_id, client_id) pair from the route layer and apply the
SAME tenancy predicates as the rest of the platform (CRIT-1): explicit
client_id filters on compliance_notices (defense in depth on top of RLS),
owner/shared predicates on documents via the hybrid search service.

Tools are deliberately READ-ONLY. Mutations (status changes, drafts) stay
behind their dedicated permission-gated endpoints; an LLM loop must not
acquire write authority as a side effect of chat.
"""
from dataclasses import dataclass, field
from datetime import date, timedelta
from typing import Any, Callable

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.compliance.models.notice import ComplianceNotice
from app.compliance.services.unified_search_service import hybrid_search

OPEN_STATUSES = ("received", "under_review", "response_drafted")


@dataclass
class ToolSpec:
    name: str
    description: str
    parameters: dict  # JSON-schema-shaped, embedded in the system prompt
    handler: Callable[..., Any]
    # citations the executor can derive from this tool's result
    cites: bool = field(default=False)


def _num(v):
    return str(v) if v is not None else None


def _serialize_notice(n: ComplianceNotice, full: bool = False) -> dict:
    data = {
        "id": n.id,
        "notice_number": n.notice_number,
        "authority": n.authority,
        "status": n.status,
        "risk_tier": n.risk_tier,
        "risk_score": _num(n.risk_score),
        "received_date": _num(n.received_date),
        "response_deadline": _num(n.response_deadline),
        "total_liability": _num(n.total_liability),
        "source": n.source,
    }
    if full:
        data.update(
            {
                "hearing_date": _num(n.hearing_date),
                "compliance_date": _num(n.compliance_date),
                "appeal_deadline": _num(n.appeal_deadline),
                "tax_demand": _num(n.tax_demand),
                "interest": _num(n.interest),
                "penalty": _num(n.penalty),
                "legal_sections": n.legal_sections,
                "extracted_fields": n.extracted_fields,
                "assigned_user_id": n.assigned_user_id,
            }
        )
    return data


def _scoped(stmt, client_id: int | None):
    """Explicit tenant predicate. None = cross-client mode, where RLS's
    cross_client_view policy (or the head's portfolio view) governs."""
    if client_id is not None:
        stmt = stmt.where(ComplianceNotice.client_id == client_id)
    return stmt


def search_knowledge(
    db: Session, *, user_id: int, client_id: int | None, args: dict
) -> Any:
    query = str(args.get("query", "")).strip()
    if len(query) < 2:
        return {"error": "query must be at least 2 characters"}
    types = args.get("types") or ["notice", "document"]
    hits, mode = hybrid_search(
        db,
        query=query[:200],
        user_id=user_id,
        entity_types=[t for t in types if t in ("notice", "document")],
        page=1,
        page_size=min(int(args.get("limit", 8) or 8), 15),
        mode="hybrid",
    )
    return {
        "mode": mode,
        "results": [
            {
                "type": h.entity_type,
                "id": h.entity_id,
                "title": h.title,
                "snippet": h.snippet,
            }
            for h in hits
        ],
    }


def get_notice(db: Session, *, user_id: int, client_id: int | None, args: dict) -> Any:
    try:
        notice_id = int(args.get("notice_id"))
    except (TypeError, ValueError):
        return {"error": "notice_id must be an integer"}
    stmt = _scoped(
        select(ComplianceNotice).where(ComplianceNotice.id == notice_id), client_id
    )
    notice = db.execute(stmt).scalar_one_or_none()
    if notice is None:
        return {"error": f"notice {notice_id} not found in the active client scope"}
    return _serialize_notice(notice, full=True)


def list_deadlines(
    db: Session, *, user_id: int, client_id: int | None, args: dict
) -> Any:
    days = min(max(int(args.get("days", 14) or 14), 1), 120)
    horizon = date.today() + timedelta(days=days)
    stmt = _scoped(
        select(ComplianceNotice)
        .where(
            ComplianceNotice.response_deadline.isnot(None),
            ComplianceNotice.response_deadline <= horizon,
            ComplianceNotice.status.in_(OPEN_STATUSES),
        )
        .order_by(ComplianceNotice.response_deadline.asc())
        .limit(25),
        client_id,
    )
    notices = db.execute(stmt).scalars().all()
    today = date.today()
    return [
        {**_serialize_notice(n), "overdue": bool(n.response_deadline < today)}
        for n in notices
    ]


def compliance_stats(
    db: Session, *, user_id: int, client_id: int | None, args: dict
) -> Any:
    out: dict[str, Any] = {}
    for label, column in (
        ("by_status", ComplianceNotice.status),
        ("by_risk_tier", ComplianceNotice.risk_tier),
        ("by_authority", ComplianceNotice.authority),
    ):
        stmt = _scoped(
            select(column, func.count(ComplianceNotice.id)).group_by(column),
            client_id,
        )
        out[label] = {
            str(key or "unset"): int(count) for key, count in db.execute(stmt).all()
        }
    open_total = sum(
        count
        for status_key, count in out["by_status"].items()
        if status_key in OPEN_STATUSES
    )
    out["open_total"] = open_total
    return out


def list_recent_notices(
    db: Session, *, user_id: int, client_id: int | None, args: dict
) -> Any:
    limit = min(max(int(args.get("limit", 10) or 10), 1), 25)
    authority = args.get("authority")
    stmt = select(ComplianceNotice)
    if authority:
        stmt = stmt.where(ComplianceNotice.authority == str(authority).upper())
    stmt = _scoped(
        stmt.order_by(ComplianceNotice.created_at.desc()).limit(limit), client_id
    )
    return [_serialize_notice(n) for n in db.execute(stmt).scalars().all()]


TOOLS: dict[str, ToolSpec] = {
    "search_knowledge": ToolSpec(
        name="search_knowledge",
        description=(
            "Hybrid keyword+semantic search across the org's notices and "
            "documents. Use for any 'find/which/about' question."
        ),
        parameters={
            "query": "string (required) — natural-language search query",
            "types": "array of 'notice'|'document' (optional, default both)",
            "limit": "integer 1-15 (optional, default 8)",
        },
        handler=search_knowledge,
        cites=True,
    ),
    "get_notice": ToolSpec(
        name="get_notice",
        description="Full detail for one compliance notice by id (dates, amounts, sections, extracted fields).",
        parameters={"notice_id": "integer (required)"},
        handler=get_notice,
        cites=True,
    ),
    "list_deadlines": ToolSpec(
        name="list_deadlines",
        description="Open notices with response deadlines within N days (includes overdue).",
        parameters={"days": "integer 1-120 (optional, default 14)"},
        handler=list_deadlines,
        cites=True,
    ),
    "compliance_stats": ToolSpec(
        name="compliance_stats",
        description="Aggregate counts of notices by status, risk tier and authority for the active client scope.",
        parameters={},
        handler=compliance_stats,
    ),
    "list_recent_notices": ToolSpec(
        name="list_recent_notices",
        description="Most recently created notices, optionally filtered by authority (GST, IT, MCA, RBI, SEBI).",
        parameters={
            "limit": "integer 1-25 (optional, default 10)",
            "authority": "string (optional)",
        },
        handler=list_recent_notices,
        cites=True,
    ),
}


def catalog_text(tool_names: list[str]) -> str:
    """Render the allowed subset of the registry for the system prompt."""
    lines = []
    for name in tool_names:
        spec = TOOLS.get(name)
        if spec is None:
            continue
        params = (
            "; ".join(f"{k}: {v}" for k, v in spec.parameters.items()) or "no arguments"
        )
        lines.append(f"- {spec.name}: {spec.description} Args: {params}")
    return "\n".join(lines)
