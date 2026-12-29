"""A connected app's token must not reach the account behind it.

Each case replays a call an assistant's token could make before the default
became deny: take over recovery contacts, use admin settings, manage groups,
or approve further apps for itself.
"""

from datetime import UTC, datetime, timedelta
from unittest.mock import MagicMock, patch

import jwt
import pytest
from fastapi import HTTPException
from fastapi.testclient import TestClient

from app import settings
from app.main import app
from app.v3.endpoints import auth_helper

CLIENT = {
    "client_id": "muse",
    "client_secret": "s",
    "client_name": "Muse",
    "redirect_uris": ["https://muse.example/cb"],
}


def token(**claims):
    payload = {
        "username": "alice",
        "provider": settings.PROVIDER,
        "expires": (datetime.now(UTC) + timedelta(hours=1)).isoformat(),
    }
    return jwt.encode(payload | claims, settings.PRIVATE_KEY, algorithm=settings.ALGORITHM)


def call(path, body, *, delegated=True):
    http = TestClient(app, raise_server_exceptions=False)
    return http.post(path, json={"token": token(**({"client_id": "muse"} if delegated else {})), **body})


@pytest.fixture
def store():
    """An active client with a live contract: the strongest honest delegate."""
    with (
        patch("app.v3.services.clickhouse.client", MagicMock()),
        patch("app.v3.services.clickhouse.get_oauth_client", return_value=CLIENT),
        patch("app.v3.services.clickhouse.get_app_permissions", return_value={"posts": ["readAll", "create"]}),
        patch("app.services.config.is_admin", return_value=True),
    ):
        yield


ACCOUNT_WRITES = [
    ("/v3/set-email", {"email": "thief@example.com"}, "set_email"),
    ("/v3/verify-email", {"code": "000000"}, "verify_email"),
    ("/v3/change-phone", {"phone": "+15550001111"}, "change_phone"),
    ("/v3/verify-phone", {"code": "000000"}, "verify_phone"),
    ("/v3/set_recovery_phone", {"phone": "+15550001111"}, "change_phone"),
]


@pytest.mark.parametrize("path,body,write", ACCOUNT_WRITES)
@pytest.mark.parametrize("delegated", [True, False])
def test_only_the_person_changes_recovery_contacts(store, path, body, write, delegated):
    with patch(f"app.v3.services.clickhouse.{write}") as effect:
        response = call(path, body, delegated=delegated)
    assert response.status_code == (403 if delegated else 200)
    assert effect.called is not delegated


@pytest.mark.parametrize("delegated", [True, False])
def test_an_admins_assistant_is_not_an_admin(store, delegated):
    with patch("app.v3.services.clickhouse.list_oauth_clients", return_value=[]):
        response = call("/v3/oauth/clients/list", {}, delegated=delegated)
    assert response.status_code == (403 if delegated else 200)


def test_an_assistant_cannot_approve_another_app(store):
    with patch("app.v3.services.clickhouse.store_oauth_code") as code:
        response = call("/v3/oauth/authorize", {"client_id": "muse", "redirect_uri": CLIENT["redirect_uris"][0]})
    assert response.status_code == 403
    code.assert_not_called()


@pytest.mark.parametrize(
    "path,body",
    [
        ("/v3/profile", {}),
        ("/v3/groups/delete", {"group_id": "node/groups/users/alice/followers"}),
        ("/v3/groups/leave", {"group_id": "node/groups/users/bob/followers"}),
        ("/v3/media/list", {}),
        ("/v3/block", {"blocked_key": "bob"}),
        ("/v3/app-contracts/list", {}),
        ("/v3/apps/rating", {"body": {"target_app_id": "https://x.example", "rating": 5}}),
    ],
)
def test_other_endpoints_deny_by_default(store, path, body):
    assert call(path, body).status_code == 403


def test_disconnect_and_client_removal_end_access_at_once(store):
    data = MagicMock(token=token(client_id="muse"))
    assert auth_helper.user(data, delegated=True) == "alice"
    with patch("app.v3.services.clickhouse.get_app_permissions", return_value={}):
        with pytest.raises(HTTPException) as disconnected:
            auth_helper.user(data, delegated=True)
    with patch("app.v3.services.clickhouse.get_oauth_client", return_value=None):
        with pytest.raises(HTTPException) as removed:
            auth_helper.principal(data, delegated=True)
    assert (disconnected.value.status_code, removed.value.status_code) == (401, 401)
