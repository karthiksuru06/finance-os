"""Workflow automation engine — deterministic rule evaluation over notice events.

Triggers:
  notice_created          fired from process_notice_intake (via Celery)
  notice_status_changed   fired inline (fail-open) after a status transition
  deadline_within         fired by the daily sweep (Celery beat)

Conditions (all optional, AND-ed):
  authority: [..]   risk_tier: [..]   status: [..]   source: [..]
  min_total_liability: number
  days_before: int      (deadline_within only — window in days)

Actions (executed in order; each outcome recorded on the WorkflowRun):
  {"type": "set_status", "status": "<lifecycle status>"}
      Runs through transition_notice_status AS THE RULE AUTHOR, so the
      state machine, activity timeline, and immutable audit log all apply.
      An invalid transition records a failed action — it never bypasses
      the lifecycle.
  {"type": "assign", "user_id": <int>}
  {"type": "add_tag", "tag": "<label>"}
  {"type": "notify", "message": "<text>"}
      Writes a workflow_notification activity to the notice timeline.

Everything here is fail-open at the call sites: a broken rule must never
break notice intake or a status transition.
"""
import contextvars
from dataclasses import dataclass
from datetime import date, datetime, timezone

import structlog
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.compliance.models.notice import ComplianceNotice, NoticeTag
from app.compliance.models.workflow import (
    WORKFLOW_TRIGGERS,
    WorkflowRule,
    WorkflowRun,
)
from app.compliance.services.activity_service import log_activity
from app.compliance.services.notice_state_machine import NoticeStatus

logger = structlog.stdlib.get_logger()

OPEN_STATUSES = ("received", "under_review", "response_drafted")

# Re-entrancy guard: a set_status action goes through
# transition_notice_status, whose hook fires notice_status_changed —
# without this flag two rules could ping-pong a notice forever.
_in_workflow_execution: contextvars.ContextVar[bool] = contextvars.ContextVar(
    "in_workflow_execution", default=False
)


@dataclass
class ActionOutcome:
    type: str
    ok: bool
    detail: str = ""

    def as_dict(self) -> dict:
        return {"type": self.type, "ok": self.ok, "detail": self.detail}


def matches(conditions: dict, notice: ComplianceNotice, *, today: date | None = None) -> bool:
    """Pure condition matcher — the unit-testable heart of the engine."""
    conditions = conditions or {}
    today = today or date.today()

    def _in(cond_key: str, value) -> bool:
        allowed = conditions.get(cond_key)
        if not allowed:
            return True
        return value in allowed

    if not _in("authority", notice.authority):
        return False
    if not _in("risk_tier", notice.risk_tier):
        return False
    if not _in("status", notice.status):
        return False
    if not _in("source", notice.source):
        return False

    min_liability = conditions.get("min_total_liability")
    if min_liability is not None:
        if notice.total_liability is None:
            return False
        if float(notice.total_liability) < float(min_liability):
            return False

    days_before = conditions.get("days_before")
    if days_before is not None:
        if notice.response_deadline is None:
            return False
        delta = (notice.response_deadline - today).days
        if not (0 <= delta <= int(days_before)):
            return False
    return True


def _act_set_status(db: Session, rule: WorkflowRule, notice: ComplianceNotice, action: dict) -> ActionOutcome:
    from app.models.user import User
    from app.compliance.services.notice_service import (
        InvalidTransitionError,
        transition_notice_status,
    )

    target = str(action.get("status") or "")
    if rule.created_by_user_id is None:
        return ActionOutcome("set_status", False, "rule has no author to act as")
    author = db.get(User, rule.created_by_user_id)
    if author is None:
        return ActionOutcome("set_status", False, "rule author no longer exists")
    try:
        status_enum = NoticeStatus(target)
    except ValueError:
        return ActionOutcome("set_status", False, f"unknown status '{target}'")
    try:
        transition_notice_status(
            db,
            notice.id,
            status_enum,
            author,
            reason=f"workflow rule '{rule.name}' (#{rule.id})",
            client_id=notice.client_id,
        )
        return ActionOutcome("set_status", True, f"-> {target}")
    except InvalidTransitionError as exc:
        return ActionOutcome("set_status", False, str(exc)[:300])


def _act_assign(db: Session, rule: WorkflowRule, notice: ComplianceNotice, action: dict) -> ActionOutcome:
    try:
        user_id = int(action.get("user_id"))
    except (TypeError, ValueError):
        return ActionOutcome("assign", False, "user_id must be an integer")
    notice.assigned_user_id = user_id
    log_activity(
        db,
        notice_id=notice.id,
        user_id=rule.created_by_user_id,
        type="workflow_assignment",
        details={"rule": rule.name, "assigned_user_id": user_id},
    )
    db.commit()
    return ActionOutcome("assign", True, f"user {user_id}")


def _act_add_tag(db: Session, rule: WorkflowRule, notice: ComplianceNotice, action: dict) -> ActionOutcome:
    tag = str(action.get("tag") or "").strip()[:50]
    if not tag:
        return ActionOutcome("add_tag", False, "tag is required")
    exists = db.execute(
        select(NoticeTag.id).where(NoticeTag.notice_id == notice.id, NoticeTag.tag == tag)
    ).first()
    if exists:
        return ActionOutcome("add_tag", True, "already tagged")
    db.add(NoticeTag(notice_id=notice.id, tag=tag))
    db.commit()
    return ActionOutcome("add_tag", True, tag)


def _act_notify(db: Session, rule: WorkflowRule, notice: ComplianceNotice, action: dict) -> ActionOutcome:
    message = str(action.get("message") or f"Workflow rule '{rule.name}' matched.")[:500]
    log_activity(
        db,
        notice_id=notice.id,
        user_id=rule.created_by_user_id,
        type="workflow_notification",
        details={"rule": rule.name, "message": message},
    )
    db.commit()
    return ActionOutcome("notify", True, message[:80])


_ACTION_HANDLERS = {
    "set_status": _act_set_status,
    "assign": _act_assign,
    "add_tag": _act_add_tag,
    "notify": _act_notify,
}


def execute_rule(db: Session, rule: WorkflowRule, notice: ComplianceNotice, *, trigger: str) -> WorkflowRun:
    token = _in_workflow_execution.set(True)
    try:
        return _execute_rule_inner(db, rule, notice, trigger=trigger)
    finally:
        _in_workflow_execution.reset(token)


def _execute_rule_inner(
    db: Session, rule: WorkflowRule, notice: ComplianceNotice, *, trigger: str
) -> WorkflowRun:
    outcomes: list[ActionOutcome] = []
    for action in rule.actions or []:
        if not isinstance(action, dict):
            outcomes.append(ActionOutcome("unknown", False, "action must be an object"))
            continue
        handler = _ACTION_HANDLERS.get(str(action.get("type")))
        if handler is None:
            outcomes.append(
                ActionOutcome(str(action.get("type") or "unknown"), False, "unsupported action type")
            )
            continue
        try:
            outcomes.append(handler(db, rule, notice, action))
        except Exception as exc:  # one bad action must not kill the run
            db.rollback()
            logger.warning(
                "workflow_action_error", rule_id=rule.id, action=action.get("type"), error=str(exc)
            )
            outcomes.append(ActionOutcome(str(action.get("type")), False, str(exc)[:300]))

    ok_count = sum(1 for o in outcomes if o.ok)
    if not outcomes:
        run_status = "completed"
    elif ok_count == len(outcomes):
        run_status = "completed"
    elif ok_count == 0:
        run_status = "failed"
    else:
        run_status = "partial"

    run = WorkflowRun(
        rule_id=rule.id,
        notice_id=notice.id,
        client_id=notice.client_id,
        trigger=trigger,
        status=run_status,
        result={"actions": [o.as_dict() for o in outcomes]},
    )
    rule.last_run_at = datetime.now(timezone.utc)
    db.add(run)
    db.commit()
    db.refresh(run)
    return run


def evaluate_event(db: Session, *, trigger: str, notice: ComplianceNotice) -> list[WorkflowRun]:
    """Run every enabled rule for this trigger against one notice."""
    if trigger not in WORKFLOW_TRIGGERS:
        return []
    if _in_workflow_execution.get():
        return []
    rules = (
        db.execute(
            select(WorkflowRule).where(
                WorkflowRule.enabled.is_(True),
                WorkflowRule.trigger == trigger,
            )
        )
        .scalars()
        .all()
    )
    runs: list[WorkflowRun] = []
    for rule in rules:
        if rule.client_id is not None and rule.client_id != notice.client_id:
            continue
        if not matches(rule.conditions or {}, notice):
            continue
        runs.append(execute_rule(db, rule, notice, trigger=trigger))
    return runs


def run_deadline_sweep(db: Session) -> int:
    """Daily deadline_within evaluation. De-duplicated per (rule, notice, day)
    so beat retries and overlapping sweeps can't double-fire actions."""
    rules = (
        db.execute(
            select(WorkflowRule).where(
                WorkflowRule.enabled.is_(True),
                WorkflowRule.trigger == "deadline_within",
            )
        )
        .scalars()
        .all()
    )
    fired = 0
    today = date.today()
    for rule in rules:
        stmt = select(ComplianceNotice).where(
            ComplianceNotice.response_deadline.isnot(None),
            ComplianceNotice.status.in_(OPEN_STATUSES),
        )
        if rule.client_id is not None:
            stmt = stmt.where(ComplianceNotice.client_id == rule.client_id)
        for notice in db.execute(stmt).scalars().all():
            if not matches(rule.conditions or {}, notice, today=today):
                continue
            already = db.execute(
                select(WorkflowRun.id).where(
                    WorkflowRun.rule_id == rule.id,
                    WorkflowRun.notice_id == notice.id,
                    WorkflowRun.created_at >= datetime.now(timezone.utc).replace(
                        hour=0, minute=0, second=0, microsecond=0
                    ),
                )
            ).first()
            if already:
                continue
            execute_rule(db, rule, notice, trigger="deadline_within")
            fired += 1
    return fired
