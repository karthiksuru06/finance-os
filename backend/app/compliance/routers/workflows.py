"""Workflow automation CRUD + run history.

Reads need NOTICE_VIEW; mutations need CLIENT_MANAGE_TEAM (rules can move
notices through the lifecycle on behalf of their author, so authoring them
is an administrative power, held by compliance_head and ca_consultant).
"""
from datetime import datetime
from typing import Literal, Optional

from fastapi import APIRouter, Body, Depends, HTTPException, Query, status
from pydantic import BaseModel, Field, field_validator
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.compliance.dependencies import (
    get_active_client_id,
    require_compliance_permission,
)
from app.compliance.models.membership import ClientMembership
from app.compliance.models.notice import ComplianceNotice
from app.compliance.models.workflow import (
    WORKFLOW_ACTION_TYPES,
    WorkflowRule,
    WorkflowRun,
)
from app.compliance.services.permission_registry import CompliancePermission
from app.compliance.services.workflow_engine import matches
from app.database import get_db
from app.models.user import User
from app.utils.security import get_current_user

router = APIRouter(prefix="/workflows", tags=["compliance-workflows"])

ALLOWED_CONDITION_KEYS = {
    "authority",
    "risk_tier",
    "status",
    "source",
    "min_total_liability",
    "days_before",
}

_ACTION_REQUIRED_KEY = {
    "set_status": "status",
    "assign": "user_id",
    "add_tag": "tag",
    "notify": None,
}


class WorkflowRuleIn(BaseModel):
    name: str = Field(..., min_length=1, max_length=200)
    description: Optional[str] = Field(None, max_length=2000)
    trigger: Literal["notice_created", "notice_status_changed", "deadline_within"]
    conditions: dict = Field(default_factory=dict)
    actions: list[dict] = Field(..., min_length=1, max_length=10)
    client_id: Optional[int] = None
    enabled: bool = True

    @field_validator("conditions")
    @classmethod
    def conditions_known_keys(cls, v: dict) -> dict:
        unknown = set(v) - ALLOWED_CONDITION_KEYS
        if unknown:
            raise ValueError(
                f"unknown condition keys: {sorted(unknown)} "
                f"(allowed: {sorted(ALLOWED_CONDITION_KEYS)})"
            )
        return v

    @field_validator("actions")
    @classmethod
    def actions_valid(cls, v: list[dict]) -> list[dict]:
        for action in v:
            a_type = action.get("type")
            if a_type not in WORKFLOW_ACTION_TYPES:
                raise ValueError(
                    f"unsupported action type {a_type!r} "
                    f"(allowed: {list(WORKFLOW_ACTION_TYPES)})"
                )
            required = _ACTION_REQUIRED_KEY[a_type]
            if required and not action.get(required):
                raise ValueError(f"action '{a_type}' requires '{required}'")
        return v


class WorkflowRulePatch(BaseModel):
    name: Optional[str] = Field(None, min_length=1, max_length=200)
    description: Optional[str] = Field(None, max_length=2000)
    conditions: Optional[dict] = None
    actions: Optional[list[dict]] = Field(None, min_length=1, max_length=10)
    enabled: Optional[bool] = None

    _check_conditions = field_validator("conditions")(
        WorkflowRuleIn.conditions_known_keys.__func__
    )
    _check_actions = field_validator("actions")(WorkflowRuleIn.actions_valid.__func__)


class WorkflowRuleOut(BaseModel):
    id: int
    client_id: Optional[int]
    name: str
    description: Optional[str]
    trigger: str
    conditions: dict
    actions: list[dict]
    enabled: bool
    created_by_user_id: Optional[int]
    last_run_at: Optional[datetime]
    created_at: datetime

    model_config = {"from_attributes": True}


class WorkflowRunOut(BaseModel):
    id: int
    rule_id: int
    notice_id: Optional[int]
    trigger: str
    status: str
    result: Optional[dict]
    error: Optional[str]
    created_at: datetime

    model_config = {"from_attributes": True}


def _scoped_rules_stmt(client_id: Optional[int]):
    stmt = select(WorkflowRule).order_by(WorkflowRule.created_at.desc())
    if client_id is not None:
        stmt = stmt.where(
            (WorkflowRule.client_id == client_id) | (WorkflowRule.client_id.is_(None))
        )
    return stmt


def _get_rule_scoped(db: Session, rule_id: int, client_id: Optional[int]) -> WorkflowRule:
    rule = db.get(WorkflowRule, rule_id)
    if rule is None or (
        client_id is not None
        and rule.client_id is not None
        and rule.client_id != client_id
    ):
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail="Workflow rule not found."
        )
    return rule


@router.get("", response_model=list[WorkflowRuleOut])
def list_rules(
    membership: ClientMembership = Depends(
        require_compliance_permission(CompliancePermission.NOTICE_VIEW)
    ),
    active_client_id: Optional[int] = Depends(get_active_client_id),
    db: Session = Depends(get_db),
):
    rules = db.execute(_scoped_rules_stmt(active_client_id)).scalars().all()
    return [WorkflowRuleOut.model_validate(r) for r in rules]


@router.post("", response_model=WorkflowRuleOut, status_code=status.HTTP_201_CREATED)
def create_rule(
    payload: WorkflowRuleIn = Body(...),
    current_user: User = Depends(get_current_user),
    membership: ClientMembership = Depends(
        require_compliance_permission(CompliancePermission.CLIENT_MANAGE_TEAM)
    ),
    active_client_id: Optional[int] = Depends(get_active_client_id),
    db: Session = Depends(get_db),
):
    client_id = payload.client_id
    active = active_client_id
    if client_id is None and active is not None:
        # default new rules to the active client; explicit null in
        # cross-client mode creates a firm-wide rule
        client_id = active
    # Tenant guard (CRIT-1): the body must not widen scope past the active
    # client — a client-A manager could otherwise plant automation that
    # mutates client B's notices. RLS WITH CHECK only backstops this when
    # DB_ENFORCE_RLS is on, so the explicit check here is the primary layer.
    if client_id is not None and active is not None and client_id != active:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="client_id must match the active client scope.",
        )
    rule = WorkflowRule(
        client_id=client_id,
        name=payload.name,
        description=payload.description,
        trigger=payload.trigger,
        conditions=payload.conditions,
        actions=payload.actions,
        enabled=payload.enabled,
        created_by_user_id=int(current_user.id),
    )
    db.add(rule)
    db.commit()
    db.refresh(rule)
    return WorkflowRuleOut.model_validate(rule)


@router.patch("/{rule_id}", response_model=WorkflowRuleOut)
def update_rule(
    rule_id: int,
    payload: WorkflowRulePatch = Body(...),
    membership: ClientMembership = Depends(
        require_compliance_permission(CompliancePermission.CLIENT_MANAGE_TEAM)
    ),
    active_client_id: Optional[int] = Depends(get_active_client_id),
    db: Session = Depends(get_db),
):
    rule = _get_rule_scoped(db, rule_id, active_client_id)
    for field_name in ("name", "description", "conditions", "actions", "enabled"):
        value = getattr(payload, field_name)
        if value is not None:
            setattr(rule, field_name, value)
    db.commit()
    db.refresh(rule)
    return WorkflowRuleOut.model_validate(rule)


@router.delete("/{rule_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_rule(
    rule_id: int,
    membership: ClientMembership = Depends(
        require_compliance_permission(CompliancePermission.CLIENT_MANAGE_TEAM)
    ),
    active_client_id: Optional[int] = Depends(get_active_client_id),
    db: Session = Depends(get_db),
):
    rule = _get_rule_scoped(db, rule_id, active_client_id)
    db.delete(rule)
    db.commit()


@router.get("/runs", response_model=list[WorkflowRunOut])
def list_runs(
    rule_id: Optional[int] = Query(None),
    limit: int = Query(50, ge=1, le=200),
    membership: ClientMembership = Depends(
        require_compliance_permission(CompliancePermission.NOTICE_VIEW)
    ),
    active_client_id: Optional[int] = Depends(get_active_client_id),
    db: Session = Depends(get_db),
):
    stmt = select(WorkflowRun).order_by(WorkflowRun.created_at.desc()).limit(limit)
    client_id = active_client_id
    if client_id is not None:
        stmt = stmt.where(
            (WorkflowRun.client_id == client_id) | (WorkflowRun.client_id.is_(None))
        )
    if rule_id is not None:
        stmt = stmt.where(WorkflowRun.rule_id == rule_id)
    return [WorkflowRunOut.model_validate(r) for r in db.execute(stmt).scalars().all()]


@router.post("/{rule_id}/test")
def test_rule(
    rule_id: int,
    notice_id: int = Query(..., description="Notice to dry-run the rule against"),
    membership: ClientMembership = Depends(
        require_compliance_permission(CompliancePermission.NOTICE_VIEW)
    ),
    active_client_id: Optional[int] = Depends(get_active_client_id),
    db: Session = Depends(get_db),
):
    """Dry run: evaluates conditions only, executes nothing."""
    rule = _get_rule_scoped(db, rule_id, active_client_id)
    stmt = select(ComplianceNotice).where(ComplianceNotice.id == notice_id)
    client_id = active_client_id
    if client_id is not None:
        stmt = stmt.where(ComplianceNotice.client_id == client_id)
    notice = db.execute(stmt).scalar_one_or_none()
    if notice is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail="Notice not found."
        )
    return {
        "rule_id": rule.id,
        "notice_id": notice.id,
        "matches": matches(rule.conditions or {}, notice),
        "would_execute": [a.get("type") for a in (rule.actions or [])],
    }
