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
    with (
        patch(f"app.v3.services.clickhouse.{write}") as effect,
        patch("app.v3.services.clickhouse.get_phone_number", return_value="+15550001111"),
        patch("app.v3.services.clickhouse.get_user_profile", return_value={"email": "alice@example.com"}),
        patch("app.services.contact_delivery.check_code", return_value="ok"),
    ):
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


STORAGE = {
    "name": "app-files",
    "join_policy": "invite",
    "roles": [{"name": "owner", "permissions": {"posts": ["create", "readAll"], "group": ["deleteGroup"]}}],
    "members": [{"member_key": "alice", "role": "owner"}],
}


@pytest.mark.parametrize(
    "change,status",
    [
        ({}, 200),
        ({"join_policy": "open"}, 403),
        ({"discoverable": True}, 403),
        ({"membership_visibility": "public"}, 403),
        ({"members": [{"member_key": "alice", "role": "owner"}, {"member_key": "bob", "role": "owner"}]}, 403),
        ({"roles": [{"name": "owner", "permissions": {"messages": ["create"]}}]}, 403),
        ({"roles": [{"name": "owner", "permissions": {"*": ["create"]}}]}, 403),
        ({"roles": [{"name": "owner", "permissions": {"group": ["deleteGroup"]}}]}, 403),
    ],
)
def test_an_app_may_only_create_private_storage_for_approved_data(store, change, status):
    with (
        patch("app.v3.services.clickhouse.get_group", return_value=None),
        patch("app.v3.services.clickhouse.create_group") as created,
        patch("app.v3.services.clickhouse.get_group_member", return_value={"role": "owner"}),
        patch("app.v3.services.clickhouse.ensure_creator_owner"),
    ):
        assert call("/v3/groups/create", STORAGE | change).status_code == status
    assert created.called is (status == 200)


@pytest.mark.parametrize("approved", [True, False])
def test_uploads_need_the_media_permission(store, approved):
    permissions = {"media_metadata": ["create"]} if approved else {"posts": ["create"]}
    with (
        patch("app.v3.services.clickhouse.get_app_permissions", return_value=permissions),
        patch("app.v3.services.clickhouse.confirm_media_upload", return_value={}) as confirm,
    ):
        response = call("/v3/media/confirm", {"body": {"object_key": "alice/a.png"}})
    assert response.status_code == (200 if approved else 403)
    assert confirm.called is approved


@pytest.mark.parametrize("delegated", [True, False])
def test_only_an_apps_actions_are_recorded(store, delegated):
    with patch("app.v3.services.clickhouse.record_app_action") as record:
        response = call("/v3/create", {"service": "posts", "body": {}}, delegated=delegated)
    assert response.status_code == 200
    expected = [("alice", "muse", "create", "posts", response.json()["doc_id"])] if delegated else []
    assert [c.args for c in record.call_args_list] == expected


def test_a_failed_record_does_not_fail_the_change(store):
    with patch("app.v3.services.clickhouse.record_app_action", side_effect=RuntimeError):
        assert call("/v3/create", {"service": "posts", "body": {}}).status_code == 200


def test_only_the_person_reads_their_app_activity(store):
    rows = [{"client_id": "muse", "action": "create", "service": "posts", "doc_id": "d", "at": "now"}]
    with patch("app.v3.services.clickhouse.list_app_actions", return_value=rows) as read:
        assert call("/v3/app-contracts/activity", {}).status_code == 403
        mine = call("/v3/app-contracts/activity", {}, delegated=False)
    assert mine.json() == [rows[0] | {"client_name": "Muse"}]
    read.assert_called_once_with("alice", 100)
