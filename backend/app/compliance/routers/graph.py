"""Knowledge graph endpoint — relational rows projected into nodes/edges."""
from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.orm import Session

from app.compliance.dependencies import (
    get_active_client_id,
    require_compliance_permission,
)
from app.compliance.models.membership import ClientMembership
from app.compliance.services.graph_service import build_graph
from app.compliance.services.permission_registry import CompliancePermission
from app.database import get_db
from app.models.user import User
from app.utils.security import get_current_user

router = APIRouter(prefix="/graph", tags=["compliance-graph"])


@router.get("", summary="Org knowledge graph (clients, notices, authorities, documents, assignees)")
def knowledge_graph(
    max_notices: int = Query(200, ge=10, le=500),
    current_user: User = Depends(get_current_user),
    membership: ClientMembership = Depends(
        require_compliance_permission(CompliancePermission.NOTICE_VIEW)
    ),
    # Dependency, not a bare call: it needs the Request injected (None = cross-client mode)
    active_client_id: int | None = Depends(get_active_client_id),
    db: Session = Depends(get_db),
):
    try:
        return build_graph(
            db,
            user_id=int(current_user.id),
            client_id=active_client_id,
            max_notices=max_notices,
        )
    except SQLAlchemyError:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Graph query failed; try again shortly.",
        )
