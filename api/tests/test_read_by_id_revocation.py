"""Revoked access must stop a read by id at once, not after a ClickHouse merge.

Runs the shipped membership subquery on SQLite over unmerged row versions.
SQLite stands in for ClickHouse here; it is not proof of a real engine.
"""

import re
import sqlite3
from types import SimpleNamespace
from unittest.mock import patch

import pytest

from app.v3.services import clickhouse as ch

LIVE, GONE = 0, 1


def can_read(members, attachments, reader="anon", authenticated=False):
    db = sqlite3.connect(":memory:")
    db.execute("CREATE TABLE group_members (group_id TEXT, member_key TEXT, updated_at INT, deleted INT)")
    db.execute("CREATE TABLE doc_groups (doc_id TEXT, group_id TEXT, updated_at INT, deleted INT)")
    db.executemany("INSERT INTO group_members VALUES (?, ?, ?, ?)", members)
    db.executemany("INSERT INTO doc_groups VALUES (?, ?, ?, ?)", attachments)
    allowed = []

    def query(sql, params):
        membership = re.search(r"LEFT SEMI JOIN \( (.*?)\) membership ON", sql).group(1)
        allowed.extend(db.execute(re.sub(r"%\((\w+)\)s", r":\1", membership), params).fetchall())
        return SimpleNamespace(result_rows=[])

    with patch.object(ch, "client", SimpleNamespace(query=query)):
        ch.read_document_by_id("doc", reader, "files", authenticated=authenticated)
    return bool(allowed)


ATTACHED = [("doc", "g", 1, LIVE)]


@pytest.mark.parametrize(
    ("key", "reader", "authenticated"),
    [("anyone", "anon", False), ("authenticated", "bob", True), ("bob", "bob", True)],
)
def test_removed_grant_stops_the_read(key, reader, authenticated):
    granted = ("g", key, 1, LIVE)
    args = (ATTACHED, reader, authenticated)
    assert can_read([granted], *args)
    assert not can_read([granted, ("g", key, 2, GONE)], *args)
    assert not can_read([granted, ("g", key, 1, GONE)], *args), "removal wins a timestamp tie"
    assert can_read([granted, ("g", key, 2, GONE), ("g", key, 3, LIVE)], *args), "a new grant works again"


def test_detached_document_stops_the_read():
    member = [("g", "anyone", 1, LIVE)]
    assert can_read(member, ATTACHED)
    assert not can_read(member, [*ATTACHED, ("doc", "g", 2, GONE)])
    assert can_read(member, [*ATTACHED, ("doc", "g", 2, GONE), ("doc", "g", 3, LIVE)])


def test_another_live_group_still_grants_the_read():
    members = [("g", "anyone", 1, LIVE), ("g", "anyone", 2, GONE), ("h", "bob", 1, LIVE)]
    attachments = [*ATTACHED, ("doc", "h", 1, LIVE)]
    assert can_read(members, attachments, "bob", True)
    assert not can_read(members, attachments, "carol", True)
    assert not can_read(members, [("other", "h", 1, LIVE)], "bob", True)


def test_read_by_id_denies_when_role_lacks_service_read_all():
    """Membership alone is not permission to read a service: /v3/read by doc_id
    must 404 when ch.readable_groups grants no readAll access on that service."""
    from fastapi.testclient import TestClient

    from app.main import app as fastapi_app

    client = TestClient(fastapi_app)
    doc = {
        "doc_id": "secret-note",
        "author_key": "alice",
        "body": {"text": "private"},
        "tags": [],
        "created_at": "2026-01-01T00:00:00Z",
        "ref_value": "",
        "ad_mode": "none",
        "ad_target": "",
        "posted_by": "alice",
        "service": "notes",
    }
    with (
        patch("app.v3.services.clickhouse.read_document_by_id", return_value=doc),
        patch("app.v3.services.clickhouse.get_doc_groups", return_value=["g-public-posts"]),
        patch("app.v3.services.clickhouse.readable_groups", return_value=[]),
    ):
        resp = client.post("/v3/read", json={"service": "notes", "doc_id": "secret-note"})
    assert resp.status_code == 404
