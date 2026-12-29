"""The node identity grant: each abuse is attempted and must be denied."""

import json

import jwt
import pytest
from fastapi import HTTPException
from starlette.requests import Request

import app.settings as settings
from app.v3.endpoints import auth_helper, documents, groups
from app.v3.endpoints import identities as endpoint
from app.v3.models.documents import CreateDocument, DeleteDocument, UpdateDocument
from app.v3.models.groups import JoinGroup, LeaveGroup, ListMyGroups
from app.v3.models.identities import CreateAccount, ListIdentities
from app.v3.services import clickhouse as ch
from app.v3.services import identities
from app.v3.services.safe_query import RAW_TABLES

BOARD = "node/groups/web10/discover"
FOLLOWERS = "node/groups/users/rabbi/followers"
DM = "node/groups/users/rabbi/dm-friend"
GRANT = {"services": ["posts", "comments", "reactions"], "memberships": True}


def token(username="demo", **claims):
    body = {"username": username, "provider": settings.PROVIDER, "expires": "2099-01-01T00:00:00", **claims}
    return jwt.encode(body, settings.PRIVATE_KEY, algorithm=settings.ALGORITHM)


def request(origin=None):
    return Request({"type": "http", "headers": [(b"origin", origin.encode())] if origin else []})


@pytest.fixture
def node(monkeypatch):
    """A tiny in-memory node: demo holds the grant; rabbi has a public
    followers group and a private message group demo is not in."""

    class Node:
        users = {"demo", "rabbi", "fan"}
        properties = {("demo", identities.GRANT): json.dumps(GRANT)}
        members = {(BOARD, u): "member" for u in ("demo", "rabbi", "fan", "anyone")}
        inserted, updated, deleted, created = [], [], [], []
        docs = {("p1", "rabbi"): {"doc_id": "p1", "service": "posts", "body": {}, "posted_by": "rabbi"}}
        contracts = True

    n = Node()
    n.inserted, n.updated, n.deleted, n.created = [], [], [], []
    n.properties, n.members, n.users, n.docs = (
        dict(Node.properties),
        dict(Node.members),
        set(Node.users),
        dict(Node.docs),
    )
    n.members |= {(FOLLOWERS, "rabbi"): "owner", (DM, "rabbi"): "member", (DM, "fan"): "member"}
    public = {BOARD: "public", FOLLOWERS: "public", DM: "hidden"}

    def add_member(gid, member, role):
        n.members[(gid, member)] = role

    patches = {
        "get_account_property": lambda u, name: n.properties.get((u, name), ""),
        "set_account_property": lambda u, name, v: n.properties.__setitem__((u, name), v),
        "get_user": lambda u: {"username": u} if u in n.users else None,
        "list_users": lambda: [{"username": u} for u in n.users],
        "get_group": lambda g: (
            {"group_id": g, "join_policy": "open", "membership_visibility": public[g]} if g in public else None
        ),
        "get_group_member": lambda g, m: {"role": n.members[(g, m)]} if (g, m) in n.members else None,
        "is_group_member": lambda g, m: (g, m) in n.members,
        "effective_role_perms": lambda g, p, authenticated=False: (
            {"profile": ["readAll"]} if public.get(g) == "public" or (g, p) in n.members else {}
        ),
        "can_write_group": lambda g, p, s, **k: (g, p) in n.members,
        "get_user_groups": lambda u, tags=None: [
            {"group_id": g, "my_role": r} for (g, m), r in n.members.items() if m == u
        ],
        "add_group_member": add_member,
        "remove_group_member": lambda g, m: n.members.pop((g, m), None),
        "has_permission": lambda *a, **k: n.contracts,
        "get_document": lambda d, a: n.docs.get((d, a)),
        "insert_document": lambda **k: n.inserted.append(k) or {"doc_id": "new", **k},
        "update_document": lambda **k: n.updated.append(k) or {},
        "delete_document": lambda *a: n.deleted.append(a),
        "attach_doc_to_groups": lambda *a, **k: None,
        "detach_doc_from_groups": lambda *a: None,
        "get_doc_groups": lambda d: [FOLLOWERS],
        "create_user": lambda **k: n.created.append(k) or n.users.add(k["username"]) or k,
        "create_group": lambda gid, *a: public.__setitem__(gid, a[-1]),
    }
    for name, value in patches.items():
        monkeypatch.setattr(ch, name, value)
    monkeypatch.setattr(documents, "_moderate_post", lambda *a: None)
    return n


def post(tok=None, service="posts", targets=(BOARD, FOLLOWERS), author="rabbi", origin=None):
    data = CreateDocument(token=tok or token(), service=service, body={}, groups=list(targets), author_as=author)
    return documents.create_document(request(origin), data)


def denied(call, status=403):
    with pytest.raises(HTTPException) as error:
        call()
    assert error.value.status_code == status


def test_holder_posts_as_an_account_and_the_record_keeps_both_names(node):
    post()
    assert node.inserted[0]["author_key"] == "rabbi"
    assert node.inserted[0]["posted_by"] == "demo"


@pytest.mark.parametrize("service", ["posts", "comments", "reactions"])
def test_holder_edits_and_deletes_the_accounts_content(node, service):
    node.docs[("p1", "rabbi")]["service"] = service
    documents.update_document(
        request(), UpdateDocument(token=token(), doc_id="p1", body={"text": "x"}, author_as="rabbi")
    )
    documents.delete_document(request(), DeleteDocument(token=token(), doc_id="p1", author_as="rabbi"))
    assert node.updated[0]["author_key"] == "rabbi" and "posted_by" not in node.updated[0]
    assert node.deleted == [("p1", "rabbi", service)]


def test_an_account_without_the_grant_gets_nothing(node):
    fan = token("fan")
    denied(lambda: post(fan))
    denied(lambda: documents.delete_document(request(), DeleteDocument(token=fan, doc_id="p1", author_as="rabbi")))
    denied(lambda: groups.join_group(JoinGroup(token=fan, group_id=FOLLOWERS, author_as="rabbi")))
    denied(lambda: groups.get_my_groups(ListMyGroups(token=fan, author_as="rabbi", service="posts")))
    denied(lambda: endpoint.create_account(request(), CreateAccount(token=fan, username="new", password="pw")))
    listed = endpoint.list_identities(request(), ListIdentities(token=fan))
    assert listed == {"granted": False, "services": [], "memberships": False, "accounts": []}
    assert not (node.inserted or node.deleted or node.created)


def test_assuming_an_account_does_not_inherit_its_grant(node):
    # rabbi signing in directly is an ordinary account, even while demo may assume him.
    denied(lambda: post(token("rabbi"), author="fan"))


def test_removing_the_grant_takes_effect_on_the_next_request(node):
    post()
    identities.set_grant("demo", None)
    denied(post)
    assert endpoint.list_identities(request(), ListIdentities(token=token()))["granted"] is False
    identities.set_grant("demo", GRANT["services"])
    post()
    assert len(node.inserted) == 2


def test_the_grant_moves_as_data(node):
    identities.set_grant("demo", None)
    identities.set_grant("fan", ["posts"])
    denied(post)
    post(token("fan"))
    assert node.inserted[0]["posted_by"] == "fan"


@pytest.mark.parametrize("value", ["{", "[]", '"posts"', "{}", '{"services": 3}', '{"services": ["users"]}'])
def test_malformed_grant_data_grants_nothing(node, value):
    node.properties[("demo", identities.GRANT)] = value
    denied(post)


@pytest.mark.parametrize("service", ["profile", "settings", "media_metadata", "messages"])
def test_services_outside_the_grant_stay_with_the_account(node, service):
    denied(lambda: post(service=service))


def test_third_party_app_tokens_and_foreign_tokens_never_carry_the_grant(node, monkeypatch):
    denied(lambda: post(token(client_id="assistant")))
    # A foreign token is refused at certification, before any grant lookup.
    monkeypatch.setattr(auth_helper._auth, "certify_with_remote_provider", lambda _: False)
    denied(lambda: post(token(provider="other.example")), 401)
    denied(
        lambda: endpoint.create_account(
            request(), CreateAccount(token=token(client_id="a"), username="n", password="p")
        )
    )
    assert not endpoint.list_identities(request(), ListIdentities(token=token(provider="other.example")))["granted"]


def test_the_app_contract_still_gates_the_human(node):
    node.contracts = False
    denied(lambda: post(origin="https://evil.example"))
    denied(lambda: endpoint.list_identities(request("https://evil.example"), ListIdentities(token=token())))


def test_private_messages_are_neither_listed_nor_writable(node):
    listed = groups.get_my_groups(ListMyGroups(token=token(), author_as="rabbi", service="posts"))
    assert {g["group_id"] for g in listed} == {BOARD, FOLLOWERS}
    denied(lambda: post(targets=[DM]))
    denied(lambda: groups.leave_group(LeaveGroup(token=token(), group_id=DM, author_as="rabbi")))
    assert (DM, "rabbi") in node.members


def test_follow_and_unfollow_as_the_account(node):
    groups.join_group(JoinGroup(token=token(), group_id=FOLLOWERS, author_as="fan"))
    assert node.members[(FOLLOWERS, "fan")] == "member" and (FOLLOWERS, "demo") not in node.members
    groups.leave_group(LeaveGroup(token=token(), group_id=FOLLOWERS, author_as="fan"))
    assert (FOLLOWERS, "fan") not in node.members


def test_an_owner_row_survives_joining_and_leaving(node):
    groups.join_group(JoinGroup(token=token(), group_id=FOLLOWERS, author_as="rabbi"))
    denied(lambda: groups.leave_group(LeaveGroup(token=token(), group_id=FOLLOWERS, author_as="rabbi")))
    assert node.members[(FOLLOWERS, "rabbi")] == "owner"


def test_unknown_accounts_and_foreign_principals_are_refused(node):
    denied(lambda: post(author="nobody"))
    denied(lambda: post(author="other.example/users/rabbi"), 404)


def test_the_list_holds_every_other_account_and_no_private_fields(node):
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


def test_created_account_is_ordinary_and_names_its_creator(node):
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
def test_a_refused_account_leaves_nothing_behind(node, bad):
    with pytest.raises(HTTPException):
        account(**bad)
    assert not (node.created or node.inserted)


def test_photo_is_copied_into_the_new_accounts_own_storage(node, monkeypatch):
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


def test_the_property_table_is_closed_to_app_queries():
    assert "account_properties" in RAW_TABLES
