"""The node identity grant: each abuse is attempted and must be denied."""

import json
import os
import subprocess
import sys

import jwt
import pytest
from fastapi import HTTPException
from starlette.requests import Request

import app.settings as settings
from app.v3.endpoints import auth_helper, documents
from app.v3.models.documents import CreateDocument, DeleteDocument, UpdateDocument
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
        "get_oauth_client": lambda c: {"client_id": c},
        "get_app_permissions": lambda *a, **k: {"posts": ["create"]} if n.contracts else {},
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
    monkeypatch.setattr(settings, "ADMIN_ACT_AS_ANYONE", True)
    monkeypatch.setattr(documents, "_moderate_document", lambda *a: None)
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
    assert not (node.inserted or node.deleted)


def test_assuming_an_account_does_not_inherit_its_grant(node):
    # rabbi signing in directly is an ordinary account, even while demo may assume him.
    denied(lambda: post(token("rabbi"), author="fan"))


def test_removing_the_grant_takes_effect_on_the_next_request(node):
    post()
    identities.set_grant("demo", None)
    denied(post)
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


def test_the_app_contract_still_gates_the_human(node):
    node.contracts = False
    denied(lambda: post(origin="https://evil.example"))


def test_private_message_groups_are_not_writable(node):
    denied(lambda: post(targets=[DM]))


def test_unknown_accounts_and_foreign_principals_are_refused(node):
    denied(lambda: post(author="nobody"))
    denied(lambda: post(author="other.example/users/rabbi"), 404)


def test_the_property_table_is_closed_to_app_queries():
    assert {"account_properties", "app_actions"} <= RAW_TABLES


def test_a_stored_grant_does_nothing_unless_the_node_is_a_demo(node, monkeypatch):
    monkeypatch.setattr(settings, "ADMIN_ACT_AS_ANYONE", False)
    denied(post)
    denied(lambda: documents.delete_document(request(), DeleteDocument(token=token(), doc_id="p1", author_as="rabbi")))
    assert not (node.inserted or node.deleted)


@pytest.mark.parametrize(
    "value,expected", [(None, False), ("false", False), ("FALSE", False), ("0", False), ("", False), ("true", True)]
)
def test_only_an_explicit_yes_turns_the_switch_on(value, expected):
    env = {k: v for k, v in os.environ.items() if k != "ADMIN_ACT_AS_ANYONE"}
    if value is not None:
        env["ADMIN_ACT_AS_ANYONE"] = value
    code = "import app.settings as s; print(s.ADMIN_ACT_AS_ANYONE is True, bool(s.ADMIN_ACT_AS_ANYONE))"
    result = subprocess.run([sys.executable, "-c", code], env=env, capture_output=True, text=True, check=True)
    assert result.stdout.split()[-2:] == [str(expected)] * 2
