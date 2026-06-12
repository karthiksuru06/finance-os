"""Executive command center — one aggregate call for the post-login home.

Everything the page needs in a single round trip: lifecycle pipeline, risk
mix, deadline pressure, INR exposure, and the most urgent notices. Explicit
client_id predicates throughout (CRIT-1); cross-client mode (None) relies on
RLS like the rest of the platform.
"""
from datetime import date, timedelta
from typing import Optional

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy import func, select
from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.orm import Session

from app.compliance.dependencies import (
    get_active_client_id,
    require_compliance_permission,
)
from app.compliance.models.membership import ClientMembership
from app.compliance.models.notice import ComplianceNotice
from app.compliance.services.permission_registry import CompliancePermission
from app.database import get_db

router = APIRouter(prefix="/command-center", tags=["compliance-command-center"])

OPEN_STATUSES = ("received", "under_review", "response_drafted")
PIPELINE_ORDER = ("received", "under_review", "response_drafted", "submitted", "resolved", "dismissed")


def _scoped(stmt, client_id: Optional[int]):
    if client_id is not None:
        stmt = stmt.where(ComplianceNotice.client_id == client_id)
    return stmt


def _notice_brief(n: ComplianceNotice, today: date) -> dict:
    return {
        "id": n.id,
        "notice_number": n.notice_number,
        "authority": n.authority,
        "status": n.status,
        "risk_tier": n.risk_tier,
        "response_deadline": str(n.response_deadline) if n.response_deadline else None,
        "days_left": (n.response_deadline - today).days if n.response_deadline else None,
        "overdue": bool(n.response_deadline and n.response_deadline < today),
        "total_liability": str(n.total_liability) if n.total_liability is not None else None,
    }


@router.get("", summary="Aggregated compliance posture for the command center")
def command_center(
    membership: ClientMembership = Depends(
        require_compliance_permission(CompliancePermission.NOTICE_VIEW)
    ),
    active_client_id: Optional[int] = Depends(get_active_client_id),
    db: Session = Depends(get_db),
):
    today = date.today()
    try:
        counts: dict[str, dict[str, int]] = {}
        for label, column in (
            ("by_status", ComplianceNotice.status),
            ("by_risk_tier", ComplianceNotice.risk_tier),
            ("by_authority", ComplianceNotice.authority),
        ):
            stmt = _scoped(
                select(column, func.count(ComplianceNotice.id)).group_by(column),
                active_client_id,
            )
            counts[label] = {
                str(k or "unscored"): int(c) for k, c in db.execute(stmt).all()
            }
        open_total = sum(
            c for s, c in counts["by_status"].items() if s in OPEN_STATUSES
        )

        # Deadline pressure over OPEN notices only
        base = _scoped(
            select(ComplianceNotice).where(
                ComplianceNotice.status.in_(OPEN_STATUSES),
                ComplianceNotice.response_deadline.isnot(None),
            ),
            active_client_id,
        )
        dated = db.execute(base).scalars().all()
        overdue = [n for n in dated if n.response_deadline < today]
        next_7 = [n for n in dated if today <= n.response_deadline <= today + timedelta(days=7)]
        next_30 = [
            n
            for n in dated
            if today + timedelta(days=7) < n.response_deadline <= today + timedelta(days=30)
        ]
        urgent = sorted(dated, key=lambda n: n.response_deadline)[:8]

        # INR exposure: open notices with a quantified liability
        exp_stmt = _scoped(
            select(
                ComplianceNotice.authority,
                func.coalesce(func.sum(ComplianceNotice.total_liability), 0),
            )
            .where(ComplianceNotice.status.in_(OPEN_STATUSES))
            .group_by(ComplianceNotice.authority),
            active_client_id,
        )
        exposure_by_authority = {
            str(a): str(total) for a, total in db.execute(exp_stmt).all()
        }
        exposure_total = str(
            sum(float(v) for v in exposure_by_authority.values())
        )

        recent_stmt = _scoped(
            select(ComplianceNotice)
            .order_by(ComplianceNotice.created_at.desc())
            .limit(6),
            active_client_id,
        )
        recent = db.execute(recent_stmt).scalars().all()

        return {
            "as_of": str(today),
            "open_total": open_total,
            "counts": counts,
            "pipeline": [
                {"status": s, "count": counts["by_status"].get(s, 0)}
                for s in PIPELINE_ORDER
            ],
            "deadlines": {
                "overdue": len(overdue),
                "next_7": len(next_7),
                "next_30": len(next_30),
                "urgent": [_notice_brief(n, today) for n in urgent],
            },
            "exposure": {
                "total": exposure_total,
                "by_authority": exposure_by_authority,
            },
            "recent": [_notice_brief(n, today) for n in recent],
        }
    except SQLAlchemyError:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Command center query failed; try again shortly.",
        )
