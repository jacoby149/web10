"""Approval before publishing (D133) against a real ClickHouse: ``python -m tests.reviews_clickhouse``.

Not collected by pytest, whose suite replaces the driver. Every step goes through the HTTP
API, and every "nobody else can see it" is checked on each way there is to read a document.
"""

import os

os.environ.setdefault("INDEX_WORKER_ENABLED", "false")

import re
from datetime import UTC, datetime, timedelta
from pathlib import Path

import jwt
from fastapi.testclient import TestClient

import app.settings as settings
from app.main import app
from app.v3.endpoints import query
from app.v3.services import clickhouse as ch
from app.v3.services import indexes, reviews

HOME = settings.PROVIDER
BOARD = ch.DISCOVER_GROUP_ID
CLUB = f"{HOME}/groups/users/olga/club"
SECRET = f"{HOME}/groups/users/nia/secret"
LISTINGS, REMARKS = "shop_listings", "remarks"
# nia posts, olga owns the club, mo moderates listings there, tess is trusted, zed only reads.
PEOPLE = ["admin", "nia", "olga", "mo", "tess", "zed"]
WRITE = ["readAll", "create", "updateOwn", "deleteOwn"]
ROLES = [
    {"name": "owner", "permissions": {"*": [*WRITE, "hideAll"], "group": ["manageRoles", "assignRoles"]}},
    {"name": "moderator", "permissions": {LISTINGS: [*WRITE, "hideAll"]}},
    {"name": "trusted", "permissions": {LISTINGS: WRITE}},
    {"name": "newcomer", "permissions": {LISTINGS: ["readAll", "submit", "updateOwn"], REMARKS: WRITE}},
    {"name": "reader", "permissions": {"*": ["readAll"]}},
]
api = TestClient(app, raise_server_exceptions=False)  # without startup hooks
query._MAX_QUERIES_PER_WINDOW = 100_000


def token(person):
    expires = (datetime.now(UTC) + timedelta(hours=1)).replace(tzinfo=None).isoformat()
    claims = {"username": person, "site": "auth.localhost", "target": HOME, "provider": HOME, "expires": expires}
    return jwt.encode(claims, settings.PRIVATE_KEY, algorithm=settings.ALGORITHM)


def call(path, person, status=200, **body):
    response = api.post(path, json={**({"token": token(person)} if person else {}), **body})
    assert response.status_code == status, (path, person, response.status_code, response.text[:300])
    return response.json()


def prepare():
    assert settings.CLICKHOUSE_DATABASE.startswith("index_test"), "refusing to run outside a throwaway database"
    template = Path(__file__).parents[2] / "clickhouse-init/001-init-v3-schema.sql.template"
    for statement in re.sub(r"--[^\n]*", "", template.read_text()).split(";"):
        if "CREATE TABLE" in statement:
            ch.client.command(statement)
    # An existing node: the table from before reviews, with one old takedown in it.
    ch.client.command("DROP TABLE group_hidden_docs")
    ch.client.command(
        "CREATE TABLE group_hidden_docs (group_id String, doc_id String, moderator_key String, hidden_at DateTime64(3), "
        "updated_at DateTime64(3), deleted UInt8 DEFAULT 0) ENGINE = ReplacingMergeTree(updated_at) ORDER BY (group_id, doc_id)"
    )
    ch.client.command(f"INSERT INTO group_hidden_docs VALUES ('{BOARD}', 'old', 'admin', now64(3), now64(3), 0)")
    ch.ensure_apps_schema()
    ch.ensure_users_domain_schema()
    ch.ensure_account_properties_schema()
    ch.ensure_app_actions_schema()
    assert ch.get_review(BOARD, "old")["state"] == "hidden"
    ch.save_node_config({"admins": ["admin"]})
    for person in PEOPLE:
        ch.create_user(person, "unused")
    ch.ensure_discover_group()
    ch.create_group(CLUB, ROLES, "invite_only")
    for person, role in {
        "olga": "owner",
        "mo": "moderator",
        "tess": "trusted",
        "nia": "newcomer",
        "zed": "reader",
    }.items():
        ch.add_group_member(CLUB, person, role)
    assert indexes.ensure_schema()
    indexes.run_once("worker")
    assert indexes.ready()


def post(person, groups, text="hello", service=LISTINGS, **extra):
    return call("/v3/create", person, service=service, body={"text": text, "tags": ["sale"]}, groups=groups, **extra)


def seen(doc_id, group, reader="zed", service=LISTINGS, ref="item"):
    """Every read, with fast indexes on and off. They must agree."""
    answers = {}
    for fast in (True, False):
        indexes._enabled = fast
        find = {"sql": f"SELECT doc_id FROM {service} WHERE doc_id = '{doc_id}'", "groups": [group]}
        one = api.post("/v3/read", json={"token": token(reader), "service": service, "doc_id": doc_id})
        answers.update({
            (fast, "feed"): any(d["doc_id"] == doc_id for d in call("/v3/read", reader, service=service, groups=[group])),
            (fast, "tag"): any(d["doc_id"] == doc_id for d in call("/v3/read", reader, service=service, groups=[group], tags=["sale"])),
            (fast, "query"): bool(call("/v3/query", reader, **find)["rows"]),
            (fast, "link"): one.status_code == 200 and group in one.json()["groups"],
        })  # fmt: skip
        if group == BOARD:
            answers[fast, "signed out"] = bool(call("/v3/query", None, **find)["rows"])
    indexes._enabled = True
    find["sql"] = f"SELECT doc_id FROM {service}.newest WHERE doc_id = '{doc_id}'"
    answers["index"] = bool(call("/v3/query", reader, **find)["rows"])
    assert len(set(answers.values())) == 1, answers
    return answers["index"]


def waiting(person, **where):
    return [item["doc_id"] for item in call("/v3/reviews/queue", person, **where)["items"]]


def decide(person, doc_id, group, decision, status=200, note="", version=None):
    version = version or ch.get_document_any_author(doc_id)["updated_at"]
    return call(
        "/v3/reviews/decide", person, status, doc_id=doc_id, group_ids=[group], decision=decision, note=note, version=version
    )  # fmt: skip


def mine(person, doc_id):
    return {i["group_id"]: i for i in call("/v3/reviews/mine", person)["items"] if i["doc_id"] == doc_id}


def group_review():
    """`submit` in a group's own contract, without any node setting."""
    made = post("nia", [CLUB], "for sale")
    doc = made["doc_id"]
    assert made["pending_groups"] == [CLUB] and not seen(doc, CLUB)
    assert "pending_groups" not in post("tess", [CLUB]), "create publishes at once"
    assert "pending_groups" not in call("/v3/create", "nia", service=REMARKS, body={"text": "hi"}, groups=[CLUB])
    assert mine("nia", doc)[CLUB]["status"] == "pending" and not mine("tess", doc)
    call("/v3/read", "nia", service=LISTINGS, doc_id=doc)  # the author's own link works

    for person in ("nia", "zed", "tess"):
        decide(person, doc, CLUB, "approve", 401)
        call("/v3/reviews/queue", person, 401, group_id=CLUB)
    call("/v3/reviews/queue", "mo", 401)  # the whole node is for admins
    assert waiting("mo", group_id=CLUB) == [doc]
    call("/v3/groups/unhide", "mo", 409, group_id=CLUB, doc_id=doc)
    call("/v3/groups/hide", "mo", group_id=CLUB, doc_id=doc)
    call("/v3/groups/unhide", "mo", 409, group_id=CLUB, doc_id=doc)
    decide("mo", doc, CLUB, "approve", 409, version="2020-01-01T00:00:00+00:00")
    assert not seen(doc, CLUB)

    decide("mo", doc, CLUB, "approve")
    assert seen(doc, CLUB) and mine("nia", doc)[CLUB]["status"] == "approved" and not waiting("mo", group_id=CLUB)
    edited = call("/v3/update", "nia", doc_id=doc, body={"text": "swapped"})
    assert edited["pending_groups"] == [CLUB] and not seen(doc, CLUB)
    decide("mo", doc, CLUB, "reject", note="Not a listing")
    assert not seen(doc, CLUB) and mine("nia", doc)[CLUB]["note"] == "Not a listing"
    assert "reviewed_by" not in mine("nia", doc)[CLUB]
    call("/v3/update", "nia", doc_id=doc, body={"text": "better"})
    decide("mo", doc, CLUB, "approve")
    assert seen(doc, CLUB)
    assert "pending_groups" not in call("/v3/update", "nia", doc_id=doc, body={"text": "better"}), "nothing changed"

    decide("mo", doc, CLUB, "revoke", note="Sold")
    for change in (
        lambda: call("/v3/update", "nia", doc_id=doc, body={"text": "again"}),
        lambda: call("/v3/attachment", "nia", doc_id=doc, group_id=CLUB, attached=False),
        lambda: call("/v3/attachment", "nia", doc_id=doc, group_id=CLUB, attached=True),
        lambda: call("/v3/update", "nia", doc_id=doc, body={}, groups=[CLUB]),
    ):
        change()
        assert not seen(doc, CLUB), "revoked stays revoked"
    decide("mo", doc, CLUB, "approve")
    assert seen(doc, CLUB)

    # Out of the group, changed there, and back in.
    call("/v3/attachment", "nia", doc_id=doc, group_id=CLUB, attached=False)
    call("/v3/update", "nia", doc_id=doc, body={"text": "changed outside"})
    assert call("/v3/attachment", "nia", doc_id=doc, group_id=CLUB, attached=True)["pending_groups"] == [CLUB]
    assert not seen(doc, CLUB)

    # mo moderates listings only, and only in this club.
    remark = call("/v3/create", "olga", service=REMARKS, body={"text": "x"}, groups=[CLUB])["doc_id"]
    decide("mo", remark, CLUB, "revoke", 401)
    board_post = post("nia", [BOARD])["doc_id"]
    decide("mo", board_post, BOARD, "revoke", 401)
    decide("admin", board_post, CLUB, "approve", 404)
    live = post("tess", [CLUB])["doc_id"]
    decide("admin", live, CLUB, "revoke")
    decide("mo", live, CLUB, "approve", 403)  # an admin's takedown is not the group's to undo
    decide("admin", live, CLUB, "approve")
    assert seen(live, CLUB)
    print("[ok] a group's own review: submit, approve, edit, reject, resubmit, revoke")


def totals():
    target = post("tess", [CLUB])["doc_id"]
    reply = post("nia", [CLUB], "reply", ref_value=target)["doc_id"]
    ask = {"sql": f"SELECT n FROM {LISTINGS}.linked_totals WHERE ref_value = '{target}'", "groups": [CLUB]}
    count = lambda: sum(r.get("n", 0) if isinstance(r, dict) else r[0] for r in call("/v3/query", "zed", **ask)["rows"])  # noqa: E731
    assert count() == 0
    decide("mo", reply, CLUB, "approve")
    assert count() == 1
    decide("mo", reply, CLUB, "revoke")
    assert count() == 0
    # A rebuild and a sweep reach the same totals.
    start = indexes._clock() - 60_000_000
    indexes.build([indexes.LINKED])
    assert count() == 0
    decide("mo", reply, CLUB, "approve")
    ch.client.command("TRUNCATE TABLE index_totals")
    indexes.sweep(start)
    assert count() == 1
    print("[ok] shared totals leave out what waits")


def node_review():
    old = post("nia", [BOARD], "from before")["doc_id"]

    def settings_for(**update):
        return api.post("/config/update", json={"token": {"token": token("admin")}, "update": update})

    assert settings_for(review_scope="everything").status_code == 422
    assert (
        api.post(
            "/config/update", json={"token": {"token": token("nia")}, "update": {"review_scope": "off"}}
        ).status_code
        != 200
    )
    assert (
        settings_for(review_scope="discover", review_services=[LISTINGS], review_trusted_users=["tess"]).status_code
        == 200
    )
    assert seen(old, BOARD), "turning it on hides nothing"
    followers = f"{HOME}/groups/users/nia/followers"
    ch.create_group(followers, ROLES, "request")
    ch.add_group_member(followers, "nia", "owner")
    ch.add_group_member(followers, "anyone", "reader")
    assert post("nia", [BOARD, followers])["pending_groups"] == [BOARD]
    settings_for(review_scope="public")
    made = post("nia", [BOARD, followers])
    doc = made["doc_id"]
    assert made["pending_groups"] == [BOARD, followers] and not seen(doc, BOARD) and not seen(doc, followers)
    for person in ("tess", "admin"):
        assert "pending_groups" not in post(person, [BOARD])
    assert "pending_groups" not in call("/v3/create", "nia", service=REMARKS, body={"text": "hi"}, groups=[BOARD])

    # nia owns this group and moderates it, and still cannot approve herself.
    assert [i["can_decide"] for i in call("/v3/reviews/queue", "nia", group_id=followers)["items"]] == [False]
    decide("nia", doc, followers, "approve", 403)
    call("/v3/groups/unhide", "nia", 409, group_id=followers, doc_id=doc)
    both = call("/v3/reviews/decide", "admin", doc_id=doc, group_ids=[BOARD, followers], decision="approve",
                version=ch.get_document(doc, "nia")["updated_at"])  # fmt: skip
    assert set(both["groups"].values()) == {"approved"} and seen(doc, BOARD) and seen(doc, followers)
    # Hide it herself, change it, show it again.
    call("/v3/groups/hide", "nia", group_id=followers, doc_id=doc)
    call("/v3/update", "nia", doc_id=doc, body={"text": "swapped"})
    call("/v3/groups/unhide", "nia", 409, group_id=followers, doc_id=doc)
    decide("admin", doc, followers, "approve")
    decide("nia", doc, followers, "revoke")
    call("/v3/update", "nia", doc_id=doc, body={"text": "swapped again"})
    decide("nia", doc, followers, "approve", 403)
    assert not seen(doc, followers)
    # Publishing as her own group changes nothing: she is still the person posting.
    assert post("nia", [followers, BOARD], author_as=followers)["pending_groups"] == [followers, BOARD]

    # Hiding and showing a person's posts again must not release one that waits.
    call("/v3/moderation/auto-hide", "admin", username="nia", hide=True)
    call("/v3/moderation/auto-hide", "admin", username="nia", hide=False)
    assert seen(old, BOARD) and not seen(doc, BOARD)
    print("[ok] node review: owners cannot approve themselves, and old posts stay")


def private_then_open():
    closed = [{**ROLES[0]}, {"name": "reader", "permissions": {"profile": ["readAll"]}}]
    for n, door in enumerate((
        lambda g: call("/v3/groups/members/add", "nia", group_id=g, member_key="anyone", role="owner"),
        lambda g: call("/v3/groups/update", "nia", group_id=g, join_policy="open"),
        lambda g: call("/v3/groups/update", "nia", group_id=g, roles=ROLES),
        lambda g: call("/v3/groups/create", "nia", name=g.rsplit("/", 1)[1], roles=ROLES, members=[{"member_key": "anon", "role": "x"}]),
    )):  # fmt: skip
        group = f"{SECRET}{n}"
        ch.create_group(group, closed, "invite_only")
        ch.add_group_member(group, "nia", "owner")
        ch.add_group_member(group, "authenticated", "reader")
        made = post("nia", [group], "private for now")
        assert "pending_groups" not in made, "a private group, such as a chat, is never held"
        reviewed = post("nia", [group])["doc_id"]
        decide("admin", reviewed, group, "revoke")
        decide("admin", reviewed, group, "approve")
        door(group)
        states = {i["doc_id"]: i["status"] for i in call("/v3/reviews/mine", "nia")["items"] if i["group_id"] == group}
        assert states == {made["doc_id"]: "pending", reviewed: "approved"}, (n, states)
    print("[ok] opening a private group sends its posts to review")


def races():
    doc = post("nia", [BOARD], "v1")["doc_id"]
    version, save = ch.get_document(doc, "nia")["updated_at"], ch.save_review

    def edit_first(*args, **kwargs):
        ch.save_review = save
        call("/v3/update", "nia", doc_id=doc, body={"text": "v2"})
        save(*args, **kwargs)

    ch.save_review = edit_first
    decide("admin", doc, BOARD, "approve", 409, version=version)
    assert not seen(doc, BOARD)

    def broken(*_, **__):
        raise RuntimeError("database gone")

    for target in ("save_review", "get_node_config"):
        original = getattr(ch, target)
        setattr(ch, target, broken)
        before = len(call_rows())
        assert (
            api.post(
                "/v3/create",
                json={"token": token("nia"), "service": LISTINGS, "body": {"text": "x"}, "groups": [BOARD]},
            ).status_code
            == 500
        )
        setattr(ch, target, original)
        assert len(call_rows()) == before, "a failed hold publishes nothing"
    ad = call(
        "/v3/create",
        "nia",
        service=LISTINGS,
        body={"text": "ad", "status": "active", "tags": ["ad", "node_ad"]},
        groups=[BOARD],
    )
    assert ad["doc_id"] not in {a["doc_id"] for a in ch.get_active_node_ads()}
    decide("admin", ad["doc_id"], BOARD, "approve")
    assert ad["doc_id"] in {a["doc_id"] for a in ch.get_active_node_ads()}
    call("/v3/delete", "nia", doc_id=doc)
    assert doc not in waiting("admin")
    assert reviews.rules().since > 0
    print("[ok] late edits, failures and node ads")


def call_rows():
    return ch.client.query("SELECT doc_id FROM doc_groups").result_rows


if __name__ == "__main__":
    prepare()
    for step in (group_review, totals, node_review, private_then_open, races):
        step()
        ch.client.command("OPTIMIZE TABLE group_hidden_docs FINAL")
    print("all good")
