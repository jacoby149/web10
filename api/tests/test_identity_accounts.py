"""Listing, following and creating accounts under the node identity grant."""

import pytest
from fastapi import HTTPException

import app.settings as settings
from app.v3.endpoints import groups
from app.v3.endpoints import identities as endpoint
from app.v3.models.groups import JoinGroup, LeaveGroup, ListMyGroups
from app.v3.models.identities import CreateAccount, ListIdentities
from app.v3.services import clickhouse as ch
from app.v3.services import identities
from tests.test_identity_grant import BOARD, DM, FOLLOWERS, GRANT, denied, node, request, token  # noqa: F401


def test_an_account_without_the_grant_cannot_list_follow_or_create(node):  # noqa: F811
    fan = token("fan")
    denied(lambda: groups.join_group(JoinGroup(token=fan, group_id=FOLLOWERS, author_as="rabbi")))
    denied(lambda: groups.get_my_groups(ListMyGroups(token=fan, author_as="rabbi", service="posts")))
    denied(lambda: endpoint.create_account(request(), CreateAccount(token=fan, username="new", password="pw")))
    delegated = token(client_id="assistant")
    denied(lambda: endpoint.create_account(request(), CreateAccount(token=delegated, username="new", password="pw")))
    for held in (fan, delegated, token(provider="other.example")):
        assert not endpoint.list_identities(request(), ListIdentities(token=held))["granted"]
    identities.set_grant("demo", None)
    assert endpoint.list_identities(request(), ListIdentities(token=token()))["accounts"] == []
    assert not node.created


def test_an_untrusted_app_cannot_use_the_operators_grant(node):  # noqa: F811
    node.contracts = False
    denied(lambda: endpoint.list_identities(request("https://evil.example"), ListIdentities(token=token())))


def test_private_messages_are_neither_listed_nor_writable(node):  # noqa: F811
    listed = groups.get_my_groups(ListMyGroups(token=token(), author_as="rabbi", service="posts"))
    assert {g["group_id"] for g in listed} == {BOARD, FOLLOWERS}
    denied(lambda: groups.leave_group(LeaveGroup(token=token(), group_id=DM, author_as="rabbi")))
    assert (DM, "rabbi") in node.members


def test_follow_and_unfollow_as_the_account(node):  # noqa: F811
    groups.join_group(JoinGroup(token=token(), group_id=FOLLOWERS, author_as="fan"))
    assert node.members[(FOLLOWERS, "fan")] == "member" and (FOLLOWERS, "demo") not in node.members
    groups.leave_group(LeaveGroup(token=token(), group_id=FOLLOWERS, author_as="fan"))
    assert (FOLLOWERS, "fan") not in node.members


def test_an_owner_row_survives_joining_and_leaving(node):  # noqa: F811
    groups.join_group(JoinGroup(token=token(), group_id=FOLLOWERS, author_as="rabbi"))
    denied(lambda: groups.leave_group(LeaveGroup(token=token(), group_id=FOLLOWERS, author_as="rabbi")))
    assert node.members[(FOLLOWERS, "rabbi")] == "owner"


def test_the_list_holds_every_other_account_and_no_private_fields(node):  # noqa: F811
    listed = endpoint.list_identities(request(), ListIdentities(token=token()))
    assert listed == {"granted": True, **GRANT, "accounts": ["fan", "rabbi"]}


ROLES = [
    {"name": "owner", "permissions": {"*": ["readAll", "create"]}},
    {"name": "reader", "permissions": {"profile": ["readAll"]}},
]


def account(**over):
    fields = {
        "token": token(),
        "username": "New-Speaker",
        "password": "chosen",
        "email": "a@b.example",
        "groups": [{"slug": "followers", "roles": ROLES, "membership_visibility": "public", "public_role": "reader"}],
        "documents": [{"service": "profile", "body": {"display_name": "New"}, "slugs": ["followers"]}],
        **over,
    }
    return endpoint.create_account(request(), CreateAccount(**fields))


def test_created_account_is_ordinary_and_names_its_creator(node):  # noqa: F811
    assert account() == {"username": "new-speaker", "created_by": "demo"}
    assert node.properties[("new-speaker", "created_by")] == "demo"
    assert ("new-speaker", identities.GRANT) not in node.properties
    assert node.created[0]["password_hash"] != "chosen"
    profile = node.inserted[0]
    assert (profile["author_key"], profile["posted_by"]) == ("new-speaker", "new-speaker")
    gid = f"{settings.PROVIDER}/groups/users/new-speaker/followers"
    assert node.members[(gid, "new-speaker")] == "owner" and node.members[(gid, "anyone")] == "reader"


@pytest.mark.parametrize(
    "bad",
    [
        {"username": "fan"},
        {"username": "-bad"},
        {"username": "x" * 31},
        {"password": "  "},
        {"documents": [{"service": "profile", "body": {}, "slugs": ["someone-elses"]}]},
        {"groups": [{"slug": "followers", "roles": [], "public_role": None}]},
        {"documents": [{"service": "profile", "body": {}, "slugs": ["followers"], "copy_media": {"avatar": "p1"}}]},
    ],
)
def test_a_refused_account_leaves_nothing_behind(node, bad):  # noqa: F811
    with pytest.raises(HTTPException):
        account(**bad)
    assert not (node.created or node.inserted)


def test_photo_is_copied_into_the_new_accounts_own_storage(node, monkeypatch):  # noqa: F811
    calls = []

    class S3:
        def copy_object(self, **kwargs):
            calls.append(kwargs)

    monkeypatch.setattr(endpoint.media, "get_s3_client", S3)
    monkeypatch.setattr(ch, "confirm_media_upload", lambda user, meta: {"doc_id": f"{user}-photo", "meta": meta})
    node.docs[("photo", "demo")] = {
        "service": "media_metadata",
        "body": {"object_key": "demo/abc/face.jpg", "mime_type": "image/jpeg", "thumbnail_object_key": "demo/t.jpg"},
    }
    account(
        documents=[{"service": "profile", "body": {}, "slugs": ["followers"], "copy_media": {"avatar_ref": "photo"}}]
    )
    assert calls[0]["Key"].startswith("new-speaker/") and calls[0]["CopySource"]["Key"] == "demo/abc/face.jpg"
    assert node.inserted[0]["body"]["avatar_ref"] == "new-speaker-photo"
