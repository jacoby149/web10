"""Fast indexes: rules that need no database. The engine gauntlet is
``indexes_clickhouse.py``."""

from unittest.mock import MagicMock

import pytest

from app.v3.service_names import RESERVED
from app.v3.services import indexes
from app.v3.services import safe_query as sq

GROUPS = {"reviews": ["g1"]}


def index_sql(sql, allowed=None):
    used = set()
    sq.query_services(sql, allowed, index_tables=used)
    return {
        t: indexes.table_sql(t[0], indexes.BUILTIN[t[1].removesuffix("_totals")], t[1].endswith("_totals"), ["g1"], "r")
        for t in used
    }


def compile_sql(sql, **options):
    return sq.build_safe_query(sql, GROUPS, "r", index_sql=index_sql(sql), **options)


@pytest.mark.parametrize(
    "name,spec",
    [
        ("newest", {"by": ["a"]}),
        ("a_totals", {"by": ["a"]}),
        ("Upper", {"by": ["a"]}),
        ("x", {"by": []}),
        ("x", {"by": ["a", "b", "c"]}),
        ("x", {"by": ["a", "a"]}),
        ("x", {"by": ["body"]}),
        ("x", {"by": ["a') OR 1=1 --"]}),
        ("x", {"by": ["a"], "sum": "b.c"}),
        ("x", {"by": ["a"], "sum": "author_key"}),
        ("x", {"by": [{"field": "a", "type": "json"}]}),
        ("x", {"by": [{"field": "ref_value", "type": "number"}]}),
        ("x", {"by": ["a"], "run": "code"}),
        ("x", {"by": "a"}),
        ("x", "a"),
    ],
)
def test_bad_declarations_are_refused(name, spec):
    with pytest.raises(indexes.IndexRefused):
        indexes.parse_spec(name, spec)


def test_a_changed_definition_never_shares_rows_with_the_old_one():
    first = indexes.parse_spec("by_item", {"by": ["item"]})
    assert first.id == indexes.parse_spec("by_item", {"by": [{"field": "item"}]}).id
    assert first.id != indexes.parse_spec("by_item", {"by": ["item"], "sum": "stars"}).id
    assert first.id != indexes.parse_spec("by_item", {"by": [{"field": "item", "type": "number"}]}).id


def test_index_tables_are_limited_to_readable_groups():
    sql = compile_sql("SELECT doc_id FROM reviews.newest")
    assert "group_id IN ('g1')" in sql and "banned_users" in sql and "group_hidden_docs" in sql
    totals = compile_sql("SELECT n FROM reviews.linked_totals")
    assert "group_id IN ('g1')" in totals
    assert "1 = 0" in indexes.table_sql("reviews", indexes.NEWEST, False, [], "r")


def test_index_tables_need_the_app_grant_for_their_service():
    with pytest.raises(sq.UnsafeQueryError):
        sq.query_services("SELECT * FROM reviews.newest", {"posts"}, index_tables=set())
    assert sq.query_services("SELECT * FROM reviews.newest", {"reviews"}, index_tables=set()) == {"reviews"}


@pytest.mark.parametrize(
    "sql",
    [
        "SELECT * FROM documents.newest",
        "SELECT * FROM index_entries.newest",
        "SELECT * FROM reviews.documents",
        "SELECT * FROM web10.reviews.newest",
        "SELECT * FROM index_entries",
        "SELECT * FROM index_totals",
        "SELECT * FROM group_members_by_member",
        "WITH web10_index_0 AS (SELECT 1) SELECT * FROM reviews.newest",
        "SELECT * FROM reviews.newest SETTINGS max_threads = 1",
    ],
)
def test_the_wall_still_holds(sql):
    with pytest.raises(sq.UnsafeQueryError):
        sq.query_services(sql, None, index_tables=set())


def test_index_tables_stay_closed_where_the_caller_did_not_ask_for_them():
    with pytest.raises(sq.UnsafeQueryError):
        sq.query_services("SELECT * FROM reviews.newest")
    with pytest.raises(sq.UnsafeQueryError):
        sq.build_safe_query("SELECT * FROM reviews.newest", GROUPS, "r")
    with pytest.raises(sq.UnsafeQueryError):
        sq.build_safe_query("SELECT * FROM reviews.newest", GROUPS, "r", index_sql={})


def test_every_new_table_is_reserved():
    created = {s.split("IF NOT EXISTS ")[1].split()[0] for s in indexes.SCHEMA if s.startswith("CREATE TABLE")}
    assert created <= sq.RAW_TABLES and created <= RESERVED


@pytest.mark.parametrize(
    "sql,hinted",
    [
        ("SELECT * FROM reviews WHERE author_key = 'a'", True),
        ("SELECT * FROM reviews r WHERE r.author_key IN ('a', 'b') AND ref_value = 'x'", True),
        ("SELECT * FROM (SELECT * FROM reviews WHERE doc_id = 'a') LIMIT 5", True),
        # The value does not limit every row that is read.
        ("SELECT * FROM reviews WHERE author_key = 'a' OR ref_value = 'x'", False),
        ("SELECT * FROM reviews WHERE NOT author_key = 'a'", False),
        ("SELECT * FROM reviews WHERE author_key NOT IN ('a')", False),
        ("SELECT * FROM reviews a, reviews b WHERE a.author_key = 'a'", False),
        ("SELECT * FROM reviews a JOIN (SELECT 1 AS x) b ON 1 = 1 WHERE author_key = 'a'", False),
        ("SELECT author_key FROM reviews WHERE author_key = 'a' UNION ALL SELECT doc_id FROM reviews", False),
        ("SELECT 'a' AS author_key FROM reviews WHERE author_key = 'a'", False),
        ("SELECT lower((ref_value AS author_key)) FROM reviews WHERE author_key = 'a'", False),
        ("SELECT * FROM reviews WHERE author_key IN (SELECT ref_value FROM reviews)", False),
        (f"SELECT * FROM reviews WHERE doc_id IN ({', '.join(repr('x' * 36) for _ in range(2000))})", False),
    ],
)
def test_identity_hints_only_when_they_cannot_change_the_answer(sql, hinted):
    scanned = set()
    sq.build_safe_query(sql, GROUPS, "r", scanned=scanned)
    assert (scanned == set()) is hinted


def test_a_failed_refresh_never_fails_the_write(monkeypatch, caplog):
    monkeypatch.setattr(indexes, "_enabled", True)
    monkeypatch.setattr(indexes, "refresh_documents", MagicMock(side_effect=RuntimeError("secret detail")))
    indexes.refresh("reviews", "alice", "d1")
    assert "refresh failed" in caplog.text and "secret detail" not in caplog.text


def test_reads_use_their_original_path_until_ready(monkeypatch):
    monkeypatch.setattr(indexes, "_enabled", True)
    monkeypatch.setattr(indexes, "_load", lambda force=False: ({}, {"builtin": "building"}))
    assert not indexes.ready()
    with pytest.raises(indexes.IndexRefused) as refused:
        indexes.lookup("reviews", "newest")
    assert refused.value.status == 409
    monkeypatch.setattr(indexes, "_load", MagicMock(side_effect=RuntimeError))
    assert not indexes.ready()


def test_exact_pairs_reach_the_documents_table_whole():
    sql = sq.build_safe_query(
        "SELECT doc_id FROM reviews", GROUPS, "r", identities_by_service={"reviews": [("o'neil", "d1"), ("bob", "d2")]}
    )
    assert "(author_key, doc_id) IN (('bob', 'd2'), (" in sql and "o'neil" not in sql
    assert "FROM doc_groups WHERE group_id IN" in sql and "doc_id IN ('d1', 'd2')" in sql


RANKING = {
    "groups": ["board"],
    "inputs": {"likes": {"total": "reactions.linked"}},
    "settings": [{"weight": 1, "freshness": 2}],
    "score": "weight * ln(1 + likes) + freshness * posted",
}


@pytest.mark.parametrize(
    "change, reason",
    [
        ({"score": "likes + now()"}, "cannot use"),
        ({"score": "(SELECT 1)"}, "cannot use"),
        ({"score": "likes + other"}, "cannot use"),
        ({"score": "sleep(3)"}, "cannot use"),
        ({"score": "'x'"}, "cannot use"),
        ({"score": "likes; DROP TABLE documents"}, "score"),
        (
            {"settings": [{"weight": n, "freshness": 1} for n in range(1025)]},
            "1025 knob settings asked for; the limit is 1024",
        ),
        ({"settings": [{"weight": 1}, {"freshness": 1}]}, "same knobs"),
        ({"settings": [{"weight": 1, "freshness": 2}] * 2}, "twice"),
        ({"settings": [{"weight": float("nan"), "freshness": 1}]}, "number"),
        ({"groups": []}, "at least one group"),
        ({"inputs": {"posted": {"total": "a.b"}}}, "different names"),
    ],
)
def test_a_ranking_that_cannot_hold_still_or_is_too_big_is_refused(change, reason):
    with pytest.raises(indexes.IndexRefused, match=reason) as refused:
        indexes.parse_spec("hot", {**RANKING, **change})
    assert refused.value.status == 400


def test_a_ranking_keeps_1024_settings_and_hides_its_groups():
    settings = [{"weight": n, "freshness": 1} for n in range(1024)]
    ranking = indexes.parse_spec("hot", {**RANKING, "settings": settings})
    assert ranking.summary == {"knobs": ["freshness", "weight"], "settings": 1024}
    assert ranking.key((1.0, 0.5)) == '{"freshness":1,"weight":0.5}'


def test_node_status_reports_tables_and_read_blocks(monkeypatch):
    from app.v3.services import table_blocks

    monkeypatch.setattr(indexes, "_enabled", True)
    monkeypatch.setattr(indexes, "_load", lambda force=False: ({}, {"builtin": "ready", "memberships": "building"}))
    monkeypatch.setattr(table_blocks, "status", lambda t: "done" if t == "documents" else "old")
    monkeypatch.setattr(table_blocks, "block_rows", lambda t: 256 if t == "documents" else 8192)
    got = indexes.node_status()
    assert got == {
        "enabled": True,
        "tables": {
            "builtin": "ready",
            "memberships": "building",
            "event_totals": "pending",
            "group_sizes": "pending",
        },
        "blocks": {
            "documents": {"status": "done", "rows_per_block": 256},
            "doc_groups": {"status": "old", "rows_per_block": 8192},
        },
    }


def test_node_status_handles_disabled_and_block_read_errors(monkeypatch):
    from app.v3.services import table_blocks

    monkeypatch.setattr(indexes, "_enabled", False)
    monkeypatch.setattr(table_blocks, "status", MagicMock(side_effect=RuntimeError("boom")))
    got = indexes.node_status()
    assert got["enabled"] is False
    assert all(v == "unavailable" for v in got["tables"].values())
    assert all(v == {"status": "unknown", "rows_per_block": 0} for v in got["blocks"].values())


def test_indexes_status_endpoint_is_admin_only(monkeypatch):
    from fastapi import FastAPI, HTTPException
    from fastapi.testclient import TestClient

    from app.v3.endpoints import query as query_ep

    app = FastAPI()
    app.include_router(query_ep.router, prefix="/v3")
    client = TestClient(app)

    monkeypatch.setattr(query_ep, "check_admin", MagicMock(side_effect=HTTPException(status_code=403, detail="nope")))
    assert client.post("/v3/indexes/status", json={"token": "user"}).status_code == 403

    monkeypatch.setattr(query_ep, "check_admin", lambda data: None)
    expected = {"enabled": True, "tables": {"builtin": "ready"}, "blocks": {}}
    monkeypatch.setattr(indexes, "node_status", lambda: expected)
    resp = client.post("/v3/indexes/status", json={"token": "admin"})
    assert resp.status_code == 200 and resp.json() == expected
