"""LIFE-01, LIFE-08: notice upload + bulk update."""

from unittest.mock import MagicMock, patch

import pytest


def test_assign_notice_logs_activity_with_valid_type():
    """C1 regression — assign_notice must call log_activity with the param
    name `type` and the value "assigned" (the only assignment value in
    VALID_ACTIVITY_TYPES + the DB CHECK). The pre-fix call used
    activity_type="notice_assigned", which both used a non-existent kwarg
    and an invalid value, raising TypeError -> HTTP 500 on every assign.

    Pure-unit (no DB): drives the router function with mocked deps.
    """
    from app.compliance.routers.notices import assign_notice

    notice = MagicMock()
    notice.id = 1
    notice.client_id = 5
    notice.assigned_user_id = 3
    notice.notice_number = "N-1"
    notice.authority = "GST"
    notice.response_deadline = None

    db = MagicMock()
    db.query.return_value.filter.return_value.first.return_value = notice
    current_user = MagicMock(id=42)
    membership = MagicMock(client_id=5)

    with patch(
        "app.compliance.routers.notices.log_activity"
    ) as mock_log_activity, patch(
        "app.compliance.routers.notices.log_audit_event"
    ):
        # assigned_user_id=None clears the assignment, skipping the realtime
        # notification branch so we exercise only the activity write.
        assign_notice(
            notice_id=1,
            payload={"assigned_user_id": None},
            current_user=current_user,
            db=db,
            membership=membership,
        )

    mock_log_activity.assert_called_once()
    kwargs = mock_log_activity.call_args.kwargs
    assert kwargs.get("type") == "assigned"
    assert "activity_type" not in kwargs


pytestmark = pytest.mark.integration


def test_notice_upload_links_document(db_as_app_runtime, client_a, mock_current_user):
    """Reuses v1.0 upload pipeline; sets notice_id FK on Document."""
    from app.compliance.models.notice import ComplianceNotice
    from app.models.document import Document
    n = ComplianceNotice(
        client_id=client_a.id, notice_number="UP-1",
        authority="GST", status="received",
    )
    db_as_app_runtime.add(n)
    db_as_app_runtime.commit()
    # uuid filename: uq_documents_user_filename made the hardcoded "x.pdf"
    # fail every re-run against a persistent local DB (CI never noticed
    # because its database is always fresh).
    import uuid
    fname = f"upload-link-{uuid.uuid4().hex[:10]}.pdf"
    d = Document(
        user_id=mock_current_user.id,
        filename=fname,
        original_filename=fname,
        file_type="pdf",
        file_size=1000,
        notice_id=n.id,
    )
    db_as_app_runtime.add(d)
    db_as_app_runtime.commit()
    assert d.notice_id == n.id


def test_bulk_update_partial_failure(db_as_app_runtime, client_a, mock_current_user):
    from app.compliance.models.notice import ComplianceNotice
    from app.compliance.services.notice_service import bulk_update_status
    from app.compliance.services.notice_state_machine import NoticeStatus
    # Two notices: one in received (can advance), one in resolved (cannot)
    n1 = ComplianceNotice(
        client_id=client_a.id, notice_number="OK",
        authority="GST", status="received",
    )
    n2 = ComplianceNotice(
        client_id=client_a.id, notice_number="BLOCKED",
        authority="GST", status="resolved",
    )
    db_as_app_runtime.add_all([n1, n2])
    db_as_app_runtime.commit()
    result = bulk_update_status(
        db_as_app_runtime, [n1.id, n2.id], NoticeStatus.UNDER_REVIEW, mock_current_user
    )
    assert result["summary"]["ok"] == 1
    assert result["summary"]["failed"] == 1
