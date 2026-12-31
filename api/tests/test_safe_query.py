"""Tests for the flexible-read security boundary (safe_query).

Each test pins one facet of the guarantee: the caller's query can only reach
the boundary CTEs (group-filtered), never the raw tables. The "rejected" tests
are the security-critical ones — they are the membrane that must not leak.
"""

import pytest

from app.v3.services.safe_query import UnsafeQueryError, build_safe_query, query_services

DISCOVER = "web10.app/groups/web10/discover"
FOLLOWERS = "web10.app/groups/users/alice/followers"


# ── The happy path: the boundary CTE is injected and group-filtered ──────────


def test_simple_service_query_gets_boundary_cte():
    out = build_safe_query("SELECT doc_id FROM posts", {"posts": [DISCOVER]})
    # The caller's `posts` is now a CTE filtered to the readable group.
    assert "posts AS (" in out
    assert DISCOVER in out
    assert "collection_name = 'posts'" in out
    # The caller's SELECT is preserved, reading from the CTE.
    assert out.rstrip().endswith("SELECT doc_id FROM posts")


def test_no_readable_groups_degrades_to_empty_not_error():
    out = build_safe_query("SELECT doc_id FROM posts", {"posts": []})
    assert "posts AS (" in out
    assert "1 = 0" in out  # shape-valid, returns nothing


def test_hyphenated_service_cte_is_quoted():
    # A hyphenated app-named service (e.g. the D60 group face
    # `web10-social-group-identity`) is not a valid bare ClickHouse identifier —
    # the CTE definition must be backtick-quoted or the compiled query fails to
    # parse. The caller references it backtick-quoted too (sqlglot re-emits the
    # reference double-quoted; ClickHouse treats the two as the same identifier).
    svc = "web10-social-group-identity"
    out = build_safe_query(
        f"SELECT author_key, body FROM `{svc}`",
        {svc: [DISCOVER]},
    )
    # The CTE def is quoted (a bare name would not re-parse).
    assert f"`{svc}` AS (" in out
    # The I3 group filter is unchanged — the CTE is group-filtered.
    assert f"FROM doc_groups WHERE group_id IN ('{DISCOVER}')" in out
    assert f"collection_name = '{svc}'" in out
    # The compiled query re-parses to a single statement (the backstop).
    import sqlglot

    reparsed = [s for s in sqlglot.parse(out, dialect="clickhouse") if s is not None]
    assert len(reparsed) == 1


def test_self_join_across_services_injects_both_ctes():
    out = build_safe_query(
        "SELECT p.doc_id FROM posts p JOIN comments c ON c.ref_value = p.doc_id",
        {"posts": [DISCOVER], "comments": [DISCOVER]},
    )
    assert "posts AS (" in out and "comments AS (" in out
    # Both CTEs are present and group-filtered.
    assert out.count("IN ('web10.app/groups/web10/discover')") == 2


def test_caller_cte_referencing_service_orders_correctly():
    # The caller CTE `t` references `posts`; the `posts` CTE must come first.
    out = build_safe_query(
        "WITH t AS (SELECT doc_id FROM posts) SELECT * FROM t",
        {"posts": [DISCOVER]},
    )
    posts_pos = out.index("posts AS (")
    t_pos = out.index("t AS (")
    assert posts_pos < t_pos, "service CTE must precede the caller CTE that uses it"


def test_group_ids_are_quoted_into_the_filter():
    out = build_safe_query("SELECT 1 FROM posts", {"posts": [DISCOVER, FOLLOWERS]})
    assert f"'{DISCOVER}', '{FOLLOWERS}'" in out


# ── group_id on the content CTEs (the join key — engine-group-metadata QE-A0) ──


def test_boundary_cte_exposes_group_id():
    # The CTE's outer SELECT must carry dg.group_id (the join key for group
    # metadata), so a doc in N readable groups surfaces N rows, one per group,
    # each with that group_id. It is the last column (after ad_target).
    out = build_safe_query("SELECT doc_id, group_id FROM posts", {"posts": [DISCOVER]})
    assert "d.ad_target, dg.group_id" in out
    # The I3 group filter is unchanged — only readable groups are exposed.
    assert f"FROM doc_groups WHERE group_id IN ('{DISCOVER}')" in out


def test_boundary_cte_group_id_null_when_no_readable_groups():
    # No readable groups → shape-valid empty CTE that STILL exposes group_id
    # (as NULL), so the column shape matches the JOIN case. Nullable(String)
    # is required: ClickHouse 24.8 rejects CAST(NULL AS String) (CANNOT_CONVERT_TYPE).
    out = build_safe_query("SELECT doc_id, group_id FROM posts", {"posts": []})
    assert "1 = 0" in out
    assert "CAST(NULL AS Nullable(String)) AS group_id" in out


# ── group_meta boundary CTE (the group-metadata join — engine-group-metadata QE-A) ──


def test_group_meta_rejected_without_opt_in():
    # Without the opt-in, `group_meta` is an unknown table (rejected).
    with pytest.raises(UnsafeQueryError, match="unknown table 'group_meta'"):
        build_safe_query("SELECT * FROM group_meta", {"posts": [DISCOVER]})


def test_group_meta_cte_injected_with_opt_in():
    out = build_safe_query(
        "SELECT * FROM group_meta",
        {"posts": [DISCOVER]},
        group_meta=([DISCOVER], [DISCOVER, FOLLOWERS]),
    )
    assert "group_meta AS (" in out
    # The CTE exposes the metadata columns.
    assert "member_count" in out
    assert "join_policy" in out
    assert "discoverable" in out
    # It scans the candidate groups (full-scan, not a WHERE-filter).
    assert f"'{DISCOVER}', '{FOLLOWERS}'" in out


def test_group_meta_nulls_unreadable_groups_not_filters_them():
    # The readable set is [DISCOVER]; FOLLOWERS is a candidate but unreadable.
    # The CTE must INCLUDE FOLLOWERS (full-scan) and CASE-NULL it — NOT drop it
    # with a WHERE-filter (that would break the NULL-out-and-sort-last design).
    out = build_safe_query(
        "SELECT * FROM group_meta",
        {"posts": [DISCOVER]},
        group_meta=([DISCOVER], [DISCOVER, FOLLOWERS]),
    )
    # Both candidates are scanned (the candidate IN-list has both).
    assert f"'{DISCOVER}', '{FOLLOWERS}'" in out
    # The readable CASE-condition references only the readable group.
    assert f"IN ('{DISCOVER}')" in out
    # It is a CASE-based NULLing, not a WHERE group filter on the CTE.
    assert "CASE WHEN" in out


def test_group_meta_raw_tables_still_blocked_with_opt_in():
    # The wall holds: even with the opt-in on, the raw tables stay rejected.
    for raw in ("group_members", "group_contracts"):
        with pytest.raises(UnsafeQueryError, match=f"raw table '{raw}'"):
            build_safe_query(
                f"SELECT * FROM {raw}",
                {"posts": [DISCOVER]},
                group_meta=([DISCOVER], [DISCOVER]),
            )


def test_group_meta_raw_table_in_caller_cte_rejected_with_opt_in():
    # Completeness: a raw-table reference hidden in a caller CTE is still
    # caught even when the group_meta opt-in is on.
    with pytest.raises(UnsafeQueryError, match="raw table 'group_members'"):
        build_safe_query(
            "WITH t AS (SELECT * FROM group_members) SELECT * FROM t",
            {"posts": [DISCOVER]},
            group_meta=([DISCOVER], [DISCOVER]),
        )


def test_group_meta_raw_table_in_subquery_rejected_with_opt_in():
    # Completeness (QE-C): a raw-table reference inside a subquery is caught
    # even when the opt-in is on — the AST walk visits every Table node, and
    # the opt-in only whitelists the reserved `group_meta` name.
    with pytest.raises(UnsafeQueryError, match="raw table 'group_members'"):
        build_safe_query(
            "SELECT * FROM posts WHERE doc_id IN (SELECT doc_id FROM group_members)",
            {"posts": [DISCOVER]},
            group_meta=([DISCOVER], [DISCOVER]),
        )


def test_group_meta_join_with_content_cte_compiles_and_reparses():
    # The reference shape: join content to group metadata on the group_id key.
    out = build_safe_query(
        "SELECT p.doc_id, gm.member_count FROM posts p JOIN group_meta gm ON p.group_id = gm.group_id",
        {"posts": [DISCOVER]},
        group_meta=([DISCOVER], [DISCOVER]),
        max_limit=1000,
    )
    assert "posts AS (" in out and "group_meta AS (" in out
    assert out.rstrip().endswith("LIMIT 1000")


def test_group_meta_not_injected_when_not_referenced():
    # Opt-in on but the query doesn't reference group_meta → no CTE injected.
    out = build_safe_query(
        "SELECT doc_id FROM posts",
        {"posts": [DISCOVER]},
        group_meta=([DISCOVER], [DISCOVER]),
    )
    assert "group_meta AS (" not in out
    assert "posts AS (" in out


def test_group_meta_empty_candidates_shape_valid():
    out = build_safe_query(
        "SELECT * FROM group_meta",
        {"posts": [DISCOVER]},
        group_meta=([DISCOVER], []),
    )
    assert "1 = 0" in out
    assert "CAST(NULL AS Nullable(UInt64)) AS member_count" in out


def test_group_meta_empty_readable_all_null():
    # Candidates present but none readable → every metadata column is NULL
    # (no CASE — the whole column is a NULL cast).
    out = build_safe_query(
        "SELECT * FROM group_meta",
        {"posts": [DISCOVER]},
        group_meta=([], [DISCOVER, FOLLOWERS]),
    )
    assert "CAST(NULL AS Nullable(String)) AS join_policy" in out
    assert "CAST(NULL AS Nullable(UInt8)) AS discoverable" in out
    assert "CASE WHEN" not in out


# ── The membrane: every escape attempt is rejected ───────────────────────────


def test_raw_table_rejected():
    with pytest.raises(UnsafeQueryError, match="raw table 'documents'"):
        build_safe_query("SELECT * FROM documents", {"posts": [DISCOVER]})


def test_raw_table_in_subquery_rejected():
    with pytest.raises(UnsafeQueryError, match="raw table 'documents'"):
        build_safe_query(
            "SELECT * FROM posts WHERE doc_id IN (SELECT doc_id FROM documents)",
            {"posts": [DISCOVER]},
        )


def test_raw_table_in_caller_cte_rejected():
    with pytest.raises(UnsafeQueryError, match="raw table 'doc_groups'"):
        build_safe_query(
            "WITH t AS (SELECT * FROM doc_groups) SELECT * FROM t",
            {"posts": [DISCOVER]},
        )


def test_table_function_rejected():
    for q in ("SELECT * FROM file('/etc/passwd')", "SELECT * FROM numbers(10)"):
        with pytest.raises(UnsafeQueryError, match="table function"):
            build_safe_query(q, {"posts": [DISCOVER]})


def test_stacked_statements_rejected():
    with pytest.raises(UnsafeQueryError, match="one statement"):
        build_safe_query("SELECT * FROM posts; DROP TABLE documents", {"posts": [DISCOVER]})


def test_comment_cannot_hide_a_raw_table():
    # The parser strips the comment before the walk; the hidden ref is still
    # a real table node in the tree.
    with pytest.raises(UnsafeQueryError, match="raw table 'documents'"):
        build_safe_query(
            "SELECT * FROM (SELECT * FROM documents /* x */) t",
            {"posts": [DISCOVER]},
        )


def test_unknown_table_rejected():
    with pytest.raises(UnsafeQueryError, match="unknown table 'system_tables'"):
        build_safe_query("SELECT * FROM system_tables", {"posts": [DISCOVER]})


def test_system_table_rejected():
    with pytest.raises(UnsafeQueryError, match="database-qualified tables"):
        build_safe_query("SELECT * FROM system.tables", {"posts": [DISCOVER]})


def test_ungranted_service_rejected():
    # `comments` is not in readable_groups_by_service, so it is not allowed.
    with pytest.raises(UnsafeQueryError, match="unknown table 'comments'"):
        build_safe_query("SELECT * FROM comments", {"posts": [DISCOVER]})


def test_non_select_rejected():
    for q in ("INSERT INTO documents SELECT 1", "DROP TABLE documents"):
        with pytest.raises(UnsafeQueryError, match="only SELECT"):
            build_safe_query(q, {"posts": [DISCOVER]})


def test_unparseable_rejected():
    with pytest.raises(UnsafeQueryError, match="does not parse"):
        build_safe_query("SELECT FROM WHERE", {"posts": [DISCOVER]})


def test_qualified_raw_table_rejected():
    # A db-qualified ref to a raw table is still caught by name.
    with pytest.raises(UnsafeQueryError, match="raw table 'documents'"):
        build_safe_query("SELECT * FROM default.documents", {"posts": [DISCOVER]})


# ── The boundary is on the input, not the output ─────────────────────────────


def test_aggregation_cannot_leak_past_the_boundary():
    # The caller can aggregate, but only over the boundary CTE (their groups).
    # The CTE is what they read; there is no raw table to aggregate over.
    out = build_safe_query(
        "SELECT author_key, count(*) AS n FROM posts GROUP BY author_key",
        {"posts": [DISCOVER]},
    )
    # The aggregation runs over the CTE, which is already group-filtered.
    assert "FROM posts GROUP BY author_key" in out
    assert DISCOVER in out


# ── The engine is a FULL read path (block/sharing/hidden, not just groups) ───


def test_boundary_cte_includes_block_sharing_hidden_filters():
    # The engine must enforce the same visibility rules as the existing read
    # path: a blocked user's docs, a paused-sharing author's docs, and hidden
    # docs are hidden. Without these, a comment from a blocked user would leak
    # through the ref filter.
    #
    # The filters are NOT IN / tuple-NOT IN subqueries, NOT LEFT ANTI JOIN —
    # a ClickHouse 24.8 bug breaks CTE inlining when the CTE body combines a
    # JOIN with a LEFT ANTI JOIN (the CTE's columns become unresolvable). The
    # NOT IN forms are semantically identical and inline cleanly.
    reader = "web10.app/users/bob"
    out = build_safe_query("SELECT doc_id FROM posts", {"posts": [DISCOVER]}, member_key=reader)
    # All four filter tables are present, keyed on the reader.
    assert "user_blacklist" in out
    assert "group_blacklist" in out
    assert "user_group_sharing" in out
    assert "group_hidden_docs" in out
    # The reader is the filter key (a blocked user's docs are hidden from
    # them; a paused-sharing author's docs are hidden from them).
    assert reader in out
    # The filters are NOT IN / tuple-NOT IN (the CTE-inline-safe form).
    assert "NOT IN" in out
    assert "LEFT ANTI JOIN" not in out


# ── query_services: the pre-flight (which services does the query touch) ─────


def test_query_services_collects_the_services_used():
    assert query_services("SELECT doc_id FROM posts") == {"posts"}
    assert query_services("SELECT p.doc_id FROM posts p JOIN comments c ON c.ref_value = p.doc_id") == {
        "posts",
        "comments",
    }


def test_query_services_caller_cte_is_not_a_service():
    # A caller CTE that references a service: only the service is reported.
    assert query_services("WITH t AS (SELECT doc_id FROM posts) SELECT * FROM t") == {"posts"}


def test_query_services_no_tables_is_empty():
    # A constant query touches no service (nothing to gate, nothing to inject).
    assert query_services("SELECT 1") == set()


def test_query_services_unrestricted_mode_allows_any_service_name():
    # allowed=None (no contract gate): any non-raw, non-function table name is
    # a service — the boundary CTE still walls it to an (empty) collection.
    assert query_services("SELECT * FROM my_app_service", None) == {"my_app_service"}


def test_query_services_rejects_raw_table():
    with pytest.raises(UnsafeQueryError, match="raw table 'documents'"):
        query_services("SELECT * FROM documents", None)


def test_query_services_rejects_ungranted_service():
    with pytest.raises(UnsafeQueryError, match="unknown table 'comments'"):
        query_services("SELECT * FROM comments", {"posts"})


def test_query_services_rejects_non_select():
    with pytest.raises(UnsafeQueryError, match="only SELECT"):
        query_services("INSERT INTO posts VALUES (1)", {"posts"})


def test_query_services_group_meta_is_not_a_service():
    # With the opt-in, group_meta is recognized but is NOT a service — it is
    # excluded from the returned set (the endpoint computes its readable set
    # separately, not via the per-service D58 gate loop).
    assert query_services("SELECT * FROM group_meta", None, group_meta=True) == set()
    assert query_services(
        "SELECT p.doc_id, gm.member_count FROM posts p JOIN group_meta gm ON p.group_id = gm.group_id",
        None,
        group_meta=True,
    ) == {"posts"}


def test_query_services_group_meta_rejected_without_opt_in():
    with pytest.raises(UnsafeQueryError, match="unknown table 'group_meta'"):
        query_services("SELECT * FROM group_meta", None)


# ── max_limit: the performance bound (not a security one) ────────────────────


def test_max_limit_appended_when_absent():
    out = build_safe_query("SELECT doc_id FROM posts", {"posts": [DISCOVER]}, max_limit=1000)
    assert out.rstrip().endswith("LIMIT 1000")


def test_max_limit_not_appended_when_caller_has_one():
    out = build_safe_query("SELECT doc_id FROM posts LIMIT 5", {"posts": [DISCOVER]}, max_limit=1000)
    assert "LIMIT 1000" not in out
    assert "LIMIT 5" in out


def test_max_limit_appended_to_unbounded_union():
    out = build_safe_query(
        "SELECT 1 FROM posts UNION ALL SELECT 1 FROM comments",
        {"posts": [DISCOVER], "comments": [DISCOVER]},
        max_limit=1000,
    )
    assert out.rstrip().endswith("LIMIT 1000")


def test_max_limit_not_appended_when_union_has_trailing_limit():
    # A trailing LIMIT on a union applies to the whole set operation; sqlglot
    # attaches it to the rightmost operand — the injector must see it.
    out = build_safe_query(
        "SELECT 1 FROM posts UNION ALL SELECT 1 FROM comments LIMIT 7",
        {"posts": [DISCOVER], "comments": [DISCOVER]},
        max_limit=1000,
    )
    assert "LIMIT 1000" not in out
    assert "LIMIT 7" in out


def test_max_limit_subquery_limit_does_not_count():
    # A LIMIT inside a subquery doesn't bound the outer query.
    out = build_safe_query(
        "SELECT * FROM (SELECT doc_id FROM posts LIMIT 5) t",
        {"posts": [DISCOVER]},
        max_limit=1000,
    )
    assert out.rstrip().endswith("LIMIT 1000")


# ── Backslash escaping in ClickHouse string literals ─────────────────────────


def test_backslash_in_group_id_and_member_key_cannot_break_out():
    """Repro gate: ClickHouse treats backslash as an escape character inside
    single-quoted literals; escaping only quotes lets a trailing backslash
    swallow the closing quote and turn the next token into SQL."""
    from sqlglot import exp, parse_one

    from app.v3.services.safe_query import DIALECT, _quote_group_ids

    quoted = _quote_group_ids(["a\\", " OR 1=1 --"])
    expr = parse_one(f"SELECT 1 WHERE group_id IN ({quoted})", read=DIALECT)
    in_clause = expr.find(exp.In)
    assert in_clause is not None
    assert [lit.this for lit in in_clause.expressions] == ["a\\", " OR 1=1 --"]

    compiled = build_safe_query(
        "SELECT doc_id FROM posts",
        {"posts": ["a\\", "b"]},
        member_key="alice\\",
    )
    tree = parse_one(compiled, read=DIALECT)
    literals = {lit.this for lit in tree.find_all(exp.Literal) if lit.is_string}
    assert "a\\" in literals
    assert "b" in literals
    assert "alice\\" in literals


def test_backslash_in_ref_and_cursor_cannot_break_out():
    from unittest.mock import MagicMock, patch

    from sqlglot import exp, parse_one

    from app.v3.services import clickhouse as ch
    from app.v3.services.safe_query import DIALECT

    mock_client = MagicMock()
    mock_client.query.return_value = MagicMock(result_rows=[])
    with patch.object(ch, "client", mock_client):
        ch.read_docs_by_ref(
            "posts",
            ["ref\\", "x"],
            [DISCOVER],
            "anon",
            cursor="2026-01-01\\|doc\\",
        )
        compiled_docs = mock_client.query.call_args[0][0]
        ch.read_ref_counts_by_ref("posts", ["ref\\", "x"], [DISCOVER], "anon")
        compiled_counts = mock_client.query.call_args[0][0]

    for sql in (compiled_docs, compiled_counts):
        tree = parse_one(sql, read=DIALECT)
        lits = {lit.this for lit in tree.find_all(exp.Literal) if lit.is_string}
        assert "ref\\" in lits and "x" in lits
    docs_tree = parse_one(compiled_docs, read=DIALECT)
    docs_lits = {lit.this for lit in docs_tree.find_all(exp.Literal) if lit.is_string}
    assert "2026-01-01\\" in docs_lits
    assert "doc\\" in docs_lits


@pytest.mark.parametrize(
    "sql",
    [
        "SELECT doc_id FROM posts SETTINGS max_execution_time = 1",
        "SELECT doc_id FROM (SELECT doc_id FROM posts SETTINGS max_memory_usage = 1000)",
        "WITH c AS (SELECT doc_id FROM posts SETTINGS max_threads = 1) SELECT doc_id FROM c",
        "SELECT doc_id FROM posts UNION ALL SELECT doc_id FROM posts SETTINGS max_threads = 1",
    ],
)
def test_settings_clauses_are_rejected(sql):
    from app.v3.services.safe_query import UnsafeQueryError, build_safe_query, query_services

    with pytest.raises(UnsafeQueryError, match="SETTINGS"):
        query_services(sql, allowed_services={"posts"})
    with pytest.raises(UnsafeQueryError, match="SETTINGS"):
        build_safe_query(sql, {"posts": [DISCOVER]}, "anon")
