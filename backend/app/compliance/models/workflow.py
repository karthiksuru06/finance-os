"""Workflow automation engine tables (migration 0045).

A WorkflowRule is data, not code: trigger + conditions + actions as JSONB,
evaluated by workflow_engine against notice events. client_id NULL means
firm-wide (applies to every client the firm manages) — that is a deliberate
single-firm semantics, not a tenancy hole; the RLS policy exposes NULL-scoped
rules to all members alongside their client-scoped ones.
"""
from datetime import datetime, timezone

from sqlalchemy import (
    BigInteger,
    Boolean,
    Column,
    DateTime,
    ForeignKey,
    Integer,
    String,
    Text,
)
from sqlalchemy.dialects.postgresql import JSONB

from app.database import Base

WORKFLOW_TRIGGERS = ("notice_created", "notice_status_changed", "deadline_within")
WORKFLOW_ACTION_TYPES = ("set_status", "assign", "add_tag", "notify")


class WorkflowRule(Base):
    __tablename__ = "compliance_workflow_rules"

    id = Column(Integer, primary_key=True, autoincrement=True)
    client_id = Column(
        Integer,
        ForeignKey("compliance_clients.id", ondelete="CASCADE"),
        nullable=True,
        index=True,
    )
    name = Column(String(200), nullable=False)
    description = Column(Text, nullable=True)
    trigger = Column(String(40), nullable=False, index=True)
    conditions = Column(JSONB, nullable=False, default=dict)
    actions = Column(JSONB, nullable=False, default=list)
    enabled = Column(Boolean, nullable=False, default=True, server_default="true")
    # Automation acts ON BEHALF OF its author: set_status runs through
    # transition_notice_status as this user, so the audit trail names a
    # human accountable for every automated mutation.
    created_by_user_id = Column(
        Integer, ForeignKey("users.id", ondelete="SET NULL"), nullable=True
    )
    last_run_at = Column(DateTime(timezone=True), nullable=True)
    created_at = Column(
        DateTime(timezone=True),
        nullable=False,
        default=lambda: datetime.now(timezone.utc),
        server_default="now()",
    )
    updated_at = Column(
        DateTime(timezone=True),
        nullable=False,
        default=lambda: datetime.now(timezone.utc),
        onupdate=lambda: datetime.now(timezone.utc),
        server_default="now()",
    )


class WorkflowRun(Base):
    __tablename__ = "compliance_workflow_runs"

    id = Column(BigInteger, primary_key=True, autoincrement=True)
    rule_id = Column(
        Integer,
        ForeignKey("compliance_workflow_rules.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    notice_id = Column(
        Integer,
        ForeignKey("compliance_notices.id", ondelete="SET NULL"),
        nullable=True,
        index=True,
    )
    client_id = Column(Integer, nullable=True, index=True)
    trigger = Column(String(40), nullable=False)
    status = Column(String(20), nullable=False)  # completed | partial | failed
    result = Column(JSONB, nullable=True)  # per-action outcomes
    error = Column(Text, nullable=True)
    created_at = Column(
        DateTime(timezone=True),
        nullable=False,
        default=lambda: datetime.now(timezone.utc),
        server_default="now()",
    )
