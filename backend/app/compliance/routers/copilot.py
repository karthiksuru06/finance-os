"""Copilot + multi-agent endpoints.

POST /copilot/chat runs one agentic turn (tool loop over org data) and
GET /copilot/agents lists the registry for the agent picker. Same security
posture as /ai/chat: NOTICE_VIEW permission, per-tenant BYOK credential with
server-default fallback, rate-limited, scope-locked.
"""
import logging
from typing import Literal, Optional

from fastapi import APIRouter, Body, Depends, HTTPException, Request, Response, status
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from app.compliance.dependencies import (
    get_active_client_id,
    require_compliance_permission,
)
from app.compliance.models.membership import ClientMembership
from app.compliance.routers.ai import _map_ai_error, _require_credential
from app.compliance.services import copilot_service
from app.compliance.services.agents_registry import AGENTS
from app.compliance.services.ai_service import (
    AIAuthError,
    AIOutOfScopeError,
    AIProviderError,
    AIRateLimitError,
)
from app.compliance.services.permission_registry import CompliancePermission
from app.database import get_db
from app.models.user import User
from app.utils.rate_limiter import limiter
from app.utils.security import get_current_user

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/copilot", tags=["compliance-copilot"])


class CopilotMessage(BaseModel):
    role: Literal["user", "assistant"]
    content: str = Field(..., min_length=1, max_length=8000)


class CopilotChatRequest(BaseModel):
    messages: list[CopilotMessage] = Field(..., min_length=1, max_length=20)
    agent: Optional[str] = Field(None, max_length=40)


class CopilotCitation(BaseModel):
    type: str
    id: int
    label: str = ""


class CopilotToolCall(BaseModel):
    tool: str
    args: dict
    ok: bool


class CopilotChatResponse(BaseModel):
    answer: str
    citations: list[CopilotCitation]
    tool_trace: list[CopilotToolCall]
    agent: str
    out_of_scope: bool
    steps: int


class AgentOut(BaseModel):
    key: str
    title: str
    tagline: str
    tools: list[str]
    suggested_prompts: list[str]


@router.get("/agents", response_model=list[AgentOut])
def list_agents(
    membership: ClientMembership = Depends(
        require_compliance_permission(CompliancePermission.NOTICE_VIEW)
    ),
):
    return [
        AgentOut(
            key=a.key,
            title=a.title,
            tagline=a.tagline,
            tools=list(a.tools),
            suggested_prompts=list(a.suggested_prompts),
        )
        for a in AGENTS.values()
    ]


@router.post("/chat", response_model=CopilotChatResponse)
@limiter.limit("10/minute")
def copilot_chat(
    request: Request,
    # slowapi injects X-RateLimit headers through this param; omitting it
    # raises AFTER the handler runs and 500s an otherwise-successful turn.
    response: Response,
    payload: CopilotChatRequest = Body(...),
    current_user: User = Depends(get_current_user),
    membership: ClientMembership = Depends(
        require_compliance_permission(CompliancePermission.NOTICE_VIEW)
    ),
    # None in cross-client mode: tools then rely on the RLS cross-client
    # policies instead of an explicit client filter, same as the rest of
    # the platform.
    active_client_id: Optional[int] = Depends(get_active_client_id),
    db: Session = Depends(get_db),
):
    if payload.messages[-1].role != "user":
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="The last message must be from the user.",
        )
    cred = _require_credential(db, membership.client_id)
    client_id = active_client_id
    try:
        turn = copilot_service.run_copilot_turn(
            db,
            user_id=int(current_user.id),
            client_id=client_id,
            cred=cred,
            messages=[m.model_dump() for m in payload.messages],
            agent_key=payload.agent,
        )
    except (AIOutOfScopeError, AIAuthError, AIRateLimitError, AIProviderError) as e:
        raise _map_ai_error(e) from e
    return CopilotChatResponse(
        answer=turn.answer,
        citations=[CopilotCitation(**c) for c in turn.citations],
        tool_trace=[CopilotToolCall(**t) for t in turn.tool_trace],
        agent=turn.agent,
        out_of_scope=turn.out_of_scope,
        steps=turn.steps,
    )
