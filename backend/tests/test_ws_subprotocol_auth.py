"""WebSocket auth via Sec-WebSocket-Protocol (subprotocols ["bearer", "<jwt>"]).

Covers the notifications endpoint's token-source selection: subprotocol
preferred over the deprecated ?token= query parameter, "bearer" echoed in
the handshake, and rejection when no token is supplied. The DB-backed
session validation is patched out — these are handshake-contract tests.
"""

from unittest.mock import MagicMock, patch

import pytest
from fastapi.testclient import TestClient


class _StubManager:
    """Records what the router passed to connect()."""

    def __init__(self):
        self.subprotocol = "UNSET"
        self.connected = False

    async def connect(self, websocket, *, client_id, user_id, subprotocol=None):
        self.subprotocol = subprotocol
        self.connected = True
        await websocket.accept(subprotocol=subprotocol)

    async def disconnect(self, websocket, *, client_id, user_id):
        pass


@pytest.fixture()
def ws_client():
    from app.main import app

    stub = _StubManager()
    with patch(
        "app.compliance.routers.notifications.get_manager", return_value=stub
    ):
        yield TestClient(app), stub


def test_subprotocol_token_authenticates_and_echoes_bearer(ws_client):
    test_client, stub = ws_client
    validate = MagicMock(return_value=(1, MagicMock()))
    with patch(
        "app.compliance.routers.notifications._validate_session", validate
    ):
        with test_client.websocket_connect(
            "/ws/notifications?client_id=1",
            subprotocols=["bearer", "jwt-via-subprotocol"],
        ) as ws:
            assert ws.accepted_subprotocol == "bearer"
    assert stub.connected
    assert stub.subprotocol == "bearer"
    validate.assert_called_once_with("jwt-via-subprotocol", 1)


def test_subprotocol_preferred_over_query_param(ws_client):
    test_client, _stub = ws_client
    validate = MagicMock(return_value=(1, MagicMock()))
    with patch(
        "app.compliance.routers.notifications._validate_session", validate
    ):
        with test_client.websocket_connect(
            "/ws/notifications?client_id=1&token=jwt-via-query",
            subprotocols=["bearer", "jwt-via-subprotocol"],
        ):
            pass
    validate.assert_called_once_with("jwt-via-subprotocol", 1)


def test_query_param_still_works_without_subprotocol(ws_client):
    test_client, stub = ws_client
    validate = MagicMock(return_value=(1, MagicMock()))
    with patch(
        "app.compliance.routers.notifications._validate_session", validate
    ):
        with test_client.websocket_connect(
            "/ws/notifications?client_id=1&token=jwt-via-query",
        ) as ws:
            assert ws.accepted_subprotocol is None
    validate.assert_called_once_with("jwt-via-query", 1)
    assert stub.subprotocol is None


def test_missing_token_closes_with_policy_violation(ws_client):
    from starlette.websockets import WebSocketDisconnect

    test_client, stub = ws_client
    validate = MagicMock()
    with patch(
        "app.compliance.routers.notifications._validate_session", validate
    ):
        with pytest.raises(WebSocketDisconnect) as exc_info:
            with test_client.websocket_connect("/ws/notifications?client_id=1"):
                pass
    assert exc_info.value.code == 1008
    validate.assert_not_called()
    assert not stub.connected


def test_invalid_token_closes_with_policy_violation(ws_client):
    from starlette.websockets import WebSocketDisconnect

    test_client, stub = ws_client
    with patch(
        "app.compliance.routers.notifications._validate_session",
        MagicMock(return_value=None),
    ):
        with pytest.raises(WebSocketDisconnect) as exc_info:
            with test_client.websocket_connect(
                "/ws/notifications?client_id=1",
                subprotocols=["bearer", "bad-jwt"],
            ):
                pass
    assert exc_info.value.code == 1008
    assert not stub.connected
