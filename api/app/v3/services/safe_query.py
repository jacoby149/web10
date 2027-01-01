"""
The flexible read (query engine) — the security boundary for caller-written
ClickHouse queries.

The guarantee
-------------
A caller's query can only reference:

  * **service names** (``posts``, ``comments``, ``reactions``, ...) — each is
    replaced by a *boundary CTE* the API builds, filtered to the caller's
    readable groups for that service (the group-membership JOIN); and
  * **CTEs the caller defines** in its own ``WITH`` clause — which may only
    reference other service names / caller CTEs, never raw tables.

It may NOT reference:

  * **raw node tables** (``documents``, ``doc_groups``, ``group_members``,
    ...) — the node's infrastructure;
  * **a service it is not granted** (not in ``allowed_services``);
  * **any other table** (system tables, unknowns);
  * **table functions** (``file()``, ``numbers()``, ``s3()`` — an escape
    hatch off the node);
  * **anything but a single SELECT** (stacked statements, DML, DDL).

The raw string is never executed. It is parsed into an AST, every table
reference is checked, the boundary CTEs are injected (API-built), and the
result is re-emitted. Because the boundary is on the *input* tables (the CTEs
the caller's query reads from) — not a filter on the *output* — aggregation,
self-joins, and subqueries cannot leak past it: the raw tables are simply
unreachable from the caller's query.

Why this is a wall and not a membrane
-------------------------------------
String-level injection (stacked statements, comment blocks, "gibberish") is
neutralized because the parser resolves the string into a tree *before* any
check runs — there is no string boundary to jump out of. The one thing that
must hold is **completeness**: the walk must catch every table reference,
including inside caller CTEs and subqueries. ``find_all(exp.Table)`` visits
every node, and table functions (the one non-``Table`` escape) surface as a
``Table`` with an empty name, which is rejected.

Honest caveat
-------------
The guarantee rests on sqlglot parsing the ClickHouse SQL faithfully. An
unparseable query is rejected (safe). A query sqlglot mis-parses in a way that
hides a table reference would be the failure mode — the round-trip re-parse at
the end is the backstop that catches a malformed result.
"""

from __future__ import annotations

import logging
import re

import sqlglot
from sqlglot import exp
from sqlglot.dialects.clickhouse import ClickHouse

from app.v3.service_names import canonical_map, canonical_service

DIALECT = "clickhouse"


class _QueryParser(ClickHouse.Parser):
    def _warn_unsupported(self) -> None:
        # sqlglot's default warning includes raw SQL. Keep parsing and client
        # error behavior intact, but never duplicate that content into logs.
        logging.getLogger(__name__).warning("[query] unsupported syntax; SQL omitted")


def _parse_sql(sql: str):
    dialect = ClickHouse()
    return _QueryParser(dialect=dialect).parse(dialect.tokenize(sql), sql)


# Node infrastructure tables a caller's query must never reference directly.
# The boundary CTEs (API-built) reference ``documents`` + ``doc_groups`` to
# apply the group filter; the caller's query cannot.
RAW_TABLES = frozenset(
    {
        "documents",
        "doc_groups",
        "group_contracts",
        "group_members",
        "group_join_requests",
        "group_hidden_docs",
        "banned_users",
        "user_blacklist",
        "group_blacklist",
        "user_group_sharing",
        "app_contracts",
        "provider_service_contracts",
        "service_contracts",
        "users",
        "moderation_flags",
        "node_config",
        "account_properties",
        "app_actions",
        "index_entries",
        "index_entries_by_doc",
        "index_totals",
        "index_stamps",
        "index_declarations",
        "index_state",
        "index_ranks",
        "index_rank_states",
        "group_members_by_member",
        "content_event_totals",
        "index_texts",
        "group_sizes",
        "group_size_changes",
    }
)

# The documents columns a boundary CTE exposes. A caller can only select from
# these (plus `group_id`, from the doc_groups JOIN — see `_boundary_cte_sql`);
# asking for anything else is a (safe) column-not-found error. `ad_mode` +
# `ad_target` are exposed so a caller's query (and the engine's prepare pass)
# can read the doc's ad preference off the row (D73: the feed-as-query).
#
# `group_id` is the join key for group metadata (engine-group-metadata.md):
# a doc in N readable groups surfaces N rows, each carrying that group_id. It
# is NOT a documents column (it lives in doc_groups), so it is added in the
# CTE's outer SELECT, not here.
_CTE_COLUMNS = "doc_id, author_key, posted_by, body, ref_value, tags, created_at, updated_at, ad_mode, ad_target"

# The reserved name of the group-metadata boundary CTE (QE-A,
# engine-group-metadata.md). It is NOT a service: it is an API-built CTE the
# caller may reference only when it opts in (``withGroupMeta``). The raw
# tables it is built from (``group_members``, ``group_contracts``) stay in
# ``RAW_TABLES`` — the wall extends, it does not weaken.
GROUP_META = "group_meta"


class UnsafeQueryError(Exception):
    """A caller's query references something it must not. The query is
    rejected and nothing is executed."""


def quote_sql_string(value: str) -> str:
    """Quote a string literal for ClickHouse (escapes quotes, backslashes, and control chars)."""
    return exp.Literal.string(value).sql(dialect=DIALECT)


def _quote_group_ids(group_ids: list[str]) -> str:
    """Quote group IDs into a SQL ``IN`` list using ClickHouse string escaping."""
    return ", ".join(quote_sql_string(g) for g in group_ids)


_PLAIN_KEY = re.compile(r"[A-Za-z0-9_.:/@ -]+")
_IDENT_SAFE = re.compile(r"^[A-Za-z_][A-Za-z0-9_]*$")


def _quote_ident(name: str) -> str:
    """Quote an identifier for a CTE definition. A plain ``[A-Za-z_][A-Za-z0-9_]*``
    non-keyword name is emitted bare; anything else (a hyphenated app-named service like
    ``web10-social-group-identity``) is backtick-quoted. ClickHouse treats a
    backtick-quoted and a double-quoted identifier as the same, so the CTE def
    (backticks) matches the caller's reference (which sqlglot re-emits
    double-quoted) — and sqlglot's ``Table.name`` returns the unquoted name
    either way, so the table walk is unaffected."""
    return name if _IDENT_SAFE.match(name) and name.upper() not in ClickHouse.Tokenizer.KEYWORDS else f"`{name}`"


def visibility_filters(mk: str, author: str, group: str, doc: str) -> str:
    """The block, pause, hide and ban rules as one WHERE fragment over the given
    columns. ``mk`` is the already quoted reader."""
    return (
        # user_blacklist: hide docs by authors the reader blocked (user-wide).
        f"{author} NOT IN (SELECT user_key FROM (SELECT user_key, blocked_key, deleted, "
        f"row_number() OVER (PARTITION BY user_key, blocked_key ORDER BY updated_at DESC, deleted DESC) AS rn "
        f"FROM user_blacklist) WHERE rn = 1 AND deleted = 0 AND blocked_key = {mk}) "
        # group_blacklist: hide docs by authors the reader blocked in THIS group.
        f"AND ({author}, {group}) NOT IN (SELECT user_key, group_id FROM (SELECT user_key, group_id, blocked_key, deleted, "
        f"row_number() OVER (PARTITION BY user_key, group_id, blocked_key ORDER BY updated_at DESC, deleted DESC) AS rn "
        f"FROM group_blacklist) WHERE rn = 1 AND deleted = 0 AND blocked_key = {mk}) "
        # user_group_sharing: hide docs by authors who paused sharing in THIS
        # group (the author's own reads are exempt — "pause sharing without
        # leaving").
        f"AND NOT ({author} != {mk} AND ({author}, {group}) IN (SELECT user_key, group_id FROM (SELECT user_key, group_id, sharing_enabled, deleted, "
        f"row_number() OVER (PARTITION BY user_key, group_id ORDER BY updated_at DESC) AS rn "
        f"FROM user_group_sharing) WHERE rn = 1 AND deleted = 0 AND sharing_enabled = 0)) "
        # group_hidden_docs: hide docs a moderator hid in THIS group.
        f"AND ({doc}, {group}) NOT IN (SELECT doc_id, group_id FROM (SELECT group_id, doc_id, deleted, "
        f"row_number() OVER (PARTITION BY group_id, doc_id ORDER BY updated_at DESC, deleted DESC) AS rn "
        f"FROM group_hidden_docs) WHERE rn = 1 AND deleted = 0) "
        # banned_users (D59a): hide docs by node-banned users (service-agnostic).
        f"AND {author} NOT IN (SELECT username FROM (SELECT username, deleted, "
        f"row_number() OVER (PARTITION BY username ORDER BY updated_at DESC, deleted DESC) AS rn "
        f"FROM banned_users) WHERE rn = 1 AND deleted = 0)"
    )


def _boundary_cte_sql(
    service: str,
    readable_groups: list[str],
    member_key: str,
    document_ids: list[str] | None = None,
    author_keys: list[str] | None = None,
    identities: list[tuple[str, str]] | None = None,
) -> str:
    """The body of the boundary CTE for ``service``: the service's docs,
    deduped (ReplacingMergeTree latest-row, not-deleted), joined to
    ``doc_groups``, filtered to ``readable_groups`` (the caller's groups where
    their role grants readAll on this service — computed by the caller via the
    D58 read gate, passed in here), with the block/sharing/hidden filters
    (ported from ``_board_base_sql``) so the engine is a *full* read path, not
    just a group filter: a blocked user's docs, a paused-sharing author's docs,
    and hidden docs are hidden — the same visibility rules as the existing read
    path. Without these, a comment from a blocked user would leak through.

    ``member_key`` is the reader (the person making the read; ``"anon"`` for a
    token-less read) — the filters are keyed on it.

    **The filters are ``NOT IN`` / tuple-``NOT IN`` subqueries, not
    ``LEFT ANTI JOIN``** — a ClickHouse 24.8 bug breaks CTE inlining when the
    CTE body combines a JOIN with a ``LEFT ANTI JOIN`` (the CTE's output
    columns become unresolvable: ``UNKNOWN_IDENTIFIER``). The ``NOT IN`` forms
    are semantically identical (verified against a live node) and inline
    cleanly. An empty filter subquery matches nothing, so ``NOT IN`` degrades
    to "keep all" — the correct no-blocks behavior.

    No readable groups → a shape-valid CTE that returns nothing (``1 = 0``),
    so a granted-but-empty service degrades to empty, not an error.

    **The CTE exposes ``group_id``** (from the ``doc_groups`` JOIN) as its last
    column — the join key for group metadata (engine-group-metadata.md). A doc
    in N readable groups surfaces N rows, one per (doc, group) pair, each
    carrying that ``group_id``. The multi-group row shape is inherent to the
    JOIN; exposing the key makes it meaningful. This is safe (no I3 leak): the
    CTE is already filtered to ``readable_groups`` (``WHERE dg.group_id IN
    (readable_groups)``), so every exposed ``group_id`` is a group the reader
    can already read.
    """
    # The tombstone read invariant (KB: db/clickhouse.md "Critical: Tombstone
    # Read Invariant"): dedup-then-filter, never filter-then-dedup. The
    # ReplacingMergeTree keeps the latest row per (doc_id, author_key) — a
    # tombstone (deleted=1, higher updated_at) is the latest row for a deleted
    # doc. Dedup FIRST (pick the latest, including the tombstone), then filter
    # (deleted=0 excludes it). Filter-then-dedup (WHERE deleted=0 before the
    # row_number) is wrong: the tombstone is invisible, the original (deleted=0)
    # is still picked, and the delete never takes effect in the read.
    # Internal canonical lookups can narrow whole identity partitions, never
    # versions within them. IDs request a lookup, not permission to read it.
    if identities is not None:
        document_ids = [doc for _, doc in identities]
    exact_ids = ""
    if document_ids is not None:
        exact_ids = (
            " AND doc_id IN ("
            + ", ".join(exp.Literal.string(i).sql(dialect=DIALECT) for i in sorted(set(document_ids)))
            + ")"
            if document_ids
            else " AND 1 = 0"
        )
    # author_key is the other identity partition key, and leads the sort order.
    exact_authors, linked_docs = "", ""

    # Hex keeps an unusual name intact through every parser it passes.
    def key(value: str) -> str:
        plain = _PLAIN_KEY.fullmatch(value)
        return quote_sql_string(value) if plain else f"unhex('{value.encode('utf-8').hex()}')"

    if identities:
        # Whole pairs seek one place each; two lists would match every combination.
        pairs = ", ".join(f"({key(author)}, {key(doc)})" for author, doc in sorted(set(identities)))
        exact_authors = f" AND (author_key, doc_id) IN ({pairs})"
    elif author_keys:
        authors = ", ".join(key(a) for a in sorted(set(author_keys)))
        exact_authors = f" AND author_key IN ({authors})"
        if document_ids is None:
            linked_docs = (
                f" AND doc_id IN (SELECT doc_id FROM documents WHERE collection_name = {quote_sql_string(service)}"
                f"{exact_authors})"
            )
    dedup_docs = (
        f"SELECT {_CTE_COLUMNS} FROM ("
        f"SELECT {_CTE_COLUMNS}, deleted, "
        f"row_number() OVER (PARTITION BY doc_id, author_key ORDER BY updated_at DESC) AS rn "
        f"FROM documents WHERE collection_name = {quote_sql_string(service)}{exact_ids}{exact_authors}"
        f") WHERE rn = 1 AND deleted = 0"
    )
    # group_id is a partition key: remove whole unreadable histories before
    # sorting, never deleted versions within a retained (doc_id, group_id).
    # Keep the literal list once so large multi-service queries do not grow.
    dedup_groups = (
        "SELECT doc_id, group_id FROM ("
        "SELECT doc_id, group_id, deleted, "
        "row_number() OVER (PARTITION BY doc_id, group_id ORDER BY updated_at DESC) AS rn "
        f"FROM doc_groups WHERE group_id IN ({_quote_group_ids(readable_groups)}){exact_ids}{linked_docs}"
        ") WHERE rn = 1 AND deleted = 0"
    )
    if not readable_groups:
        # Shape-valid (same columns as the JOIN case, incl. group_id) but
        # empty: there are no readable groups, so group_id is NULL. The cast
        # must be Nullable(String) — ClickHouse 24.8 rejects CAST(NULL AS
        # String) with CANNOT_CONVERT_TYPE (verified on the e2e node).
        return f"SELECT {_CTE_COLUMNS}, CAST(NULL AS Nullable(String)) AS group_id FROM ({dedup_docs}) d WHERE 1 = 0"
    # member_key is node-generated (from the token / "anon"), never caller
    # input; quote with ClickHouse escaping (quotes AND backslashes).
    mk = quote_sql_string(member_key)
    # Block/sharing/hidden filters — ported from _board_base_sql (the same
    # visibility rules as the existing read path), expressed as NOT IN /
    # tuple-NOT IN subqueries so the CTE inlines (see the docstring).
    #
    # Column mapping (the anti-join ON clauses, transposed):
    #   user_blacklist:    ub.user_key = d.author_key AND ub.blocked_key = reader
    #     → exclude docs where d.author_key IN (user_key WHERE blocked_key = reader)
    #   group_blacklist:   gb.user_key = d.author_key AND gb.group_id = dg.group_id
    #                      AND gb.blocked_key = reader
    #     → exclude (d.author_key, dg.group_id) IN (user_key, group_id WHERE blocked_key = reader)
    #   user_group_sharing: ugs.user_key = d.author_key AND ugs.group_id = dg.group_id
    #                      AND ugs.sharing_enabled = 0 AND d.author_key != reader
    #     → exclude (d.author_key, dg.group_id) IN (user_key, group_id WHERE sharing_enabled = 0)
    #       unless d.author_key = reader (the author's own reads are exempt)
    #   group_hidden_docs: hd.doc_id = d.doc_id AND hd.group_id = dg.group_id
    #     → exclude (d.doc_id, dg.group_id) IN (doc_id, group_id)
    filters = visibility_filters(mk, "d.author_key", "dg.group_id", "d.doc_id")
    return (
        f"SELECT d.doc_id, d.author_key, d.posted_by, d.body, d.ref_value, d.tags, "
        f"d.created_at, d.updated_at, d.ad_mode, d.ad_target, dg.group_id FROM ({dedup_docs}) d "
        f"JOIN ({dedup_groups}) dg ON d.doc_id = dg.doc_id "
        f"WHERE {filters}"
    )


def _group_meta_cte_sql(readable_group_ids: list[str], candidate_group_ids: list[str]) -> str:
    """The body of the ``group_meta`` boundary CTE (QE-A,
    engine-group-metadata.md): group metadata (``member_count`` from
    ``group_members``, ``join_policy`` + ``discoverable`` from
    ``group_contracts``) for the query's candidate groups, with
    **CASE-based NULLing on the readable set**.

    **Do NOT copy the service CTE's WHERE-filter.** The service CTEs *exclude*
    unreadable groups (``WHERE group_id IN (readable_groups)``). This CTE must
    *include all* candidate groups and *NULL the unreadable ones* — the
    NULL-out-and-sort-last design (the I3 pattern): an unreadable group is
    present (as NULLs), so it sorts to the bottom and the caller sees "there
    are groups I can't read" without learning their metadata. A WHERE-filter
    would silently drop the unreadable groups and break the honest signal.

    ``readable_group_ids`` is the reader's readable set (computed by the
    endpoint via the D58 read gate — ``readable_groups`` / ``can_read_group``).
    The per-row visibility check is a set-membership test (``group_id IN
    (readable_set)``), not a correlated function, so it vectorizes.

    The member count is pre-aggregated (the same shape as
    ``_get_group_member_counts``) and LEFT JOINed to the deduped contracts
    (latest row, not-deleted — the tombstone read invariant), so a group with
    no members still appears (count 0).

    No candidate groups → a shape-valid CTE that returns nothing (``1 = 0``).
    No readable groups → every metadata column is NULL (all candidates are
    unreadable).
    """
    if not candidate_group_ids:
        # Shape-valid (same 4 columns) but empty: there are no candidate
        # groups. The casts must be Nullable — ClickHouse 24.8 rejects
        # CAST(NULL AS String) with CANNOT_CONVERT_TYPE (the same catch as the
        # service CTE's no-readable-groups case).
        return (
            "SELECT CAST(NULL AS String) AS group_id, "
            "CAST(NULL AS Nullable(UInt64)) AS member_count, "
            "CAST(NULL AS Nullable(String)) AS join_policy, "
            "CAST(NULL AS Nullable(UInt8)) AS discoverable "
            "FROM (SELECT 1) WHERE 1 = 0"
        )
    candidates_in = _quote_group_ids(candidate_group_ids)
    # The tombstone read invariant (KB: db/clickhouse.md): dedup FIRST (pick
    # the latest row, including the tombstone), then filter (deleted=0). The
    # same ordering as _get_group_member_counts / list_discoverable_groups.
    dedup_contracts = (
        "SELECT group_id, join_policy, discoverable FROM ("
        "SELECT group_id, join_policy, discoverable, deleted, "
        "row_number() OVER (PARTITION BY group_id ORDER BY updated_at DESC, deleted DESC) AS rn "
        f"FROM group_contracts WHERE group_id IN ({candidates_in})"
        ") WHERE rn = 1 AND deleted = 0"
    )
    member_counts = (
        "SELECT group_id, count() AS member_count FROM ("
        "SELECT group_id, member_key, deleted "
        f"FROM group_members WHERE group_id IN ({candidates_in}) "
        "QUALIFY row_number() OVER (PARTITION BY group_id, member_key ORDER BY updated_at DESC, deleted DESC) = 1"
        ") WHERE deleted = 0 "
        "GROUP BY group_id"
    )
    if not readable_group_ids:
        # No readable groups: every candidate is unreadable → all NULL.
        member_count_expr = "CAST(NULL AS Nullable(UInt64))"
        join_policy_expr = "CAST(NULL AS Nullable(String))"
        discoverable_expr = "CAST(NULL AS Nullable(UInt8))"
    else:
        readable_in = _quote_group_ids(readable_group_ids)
        cond = f"gc.group_id IN ({readable_in})"
        member_count_expr = f"CASE WHEN {cond} THEN gm.member_count ELSE NULL END"
        join_policy_expr = f"CASE WHEN {cond} THEN gc.join_policy ELSE NULL END"
        discoverable_expr = f"CASE WHEN {cond} THEN gc.discoverable ELSE NULL END"
    return (
        f"SELECT gc.group_id, {member_count_expr} AS member_count, "
        f"{join_policy_expr} AS join_policy, {discoverable_expr} AS discoverable "
        f"FROM ({dedup_contracts}) gc "
        f"LEFT JOIN ({member_counts}) gm ON gc.group_id = gm.group_id"
    )


def _caller_cte_names(tree: exp.Expression) -> set[str]:
    """The names of CTEs the caller defines in its own WITH clause."""
    return {cte.alias_or_name for cte in tree.find_all(exp.CTE) if cte.alias_or_name}


_INDEX_CTE = "web10_index_"
# A hint repeats its values, so long lists would eat the statement size limit.
_MAX_HINT_BYTES = 32 * 1024


def index_references(tree: exp.Expression) -> list[tuple[exp.Table, str, str]]:
    """Every ``service.index`` table in a parsed query (fast indexes)."""
    found = []
    for table in tree.find_all(exp.Table):
        if table.name and table.db and not table.catalog:
            try:
                found.append((table, canonical_service(table.db), table.name))
            except ValueError as error:
                raise UnsafeQueryError(str(error)) from error
    return found


def _identity_hints(tree: exp.Expression, reference: str) -> dict[str, list[str]]:
    """Literal ``author_key`` / ``doc_id`` values that every row of a plain service
    must match. Both are identity keys, so narrowing the input by them cannot
    change which version of a document wins. Used once, at the top level of an
    AND, over that one table: anything else gets no hint."""
    tables = [t for t in tree.find_all(exp.Table) if t.name == reference and not t.db]
    if len(tables) != 1:
        return {}
    select, source = tables[0].find_ancestor(exp.Select), tables[0].parent
    if not isinstance(source, exp.From) or source.parent is not select or select.args.get("joins"):
        return {}
    where, hints = select.args.get("where"), {}
    if where is None:
        return {}
    alias = tables[0].alias_or_name
    for part in where.this.flatten() if isinstance(where.this, exp.And) else [where.this]:
        part = part.unnest()
        if isinstance(part, exp.EQ):
            column, values = part.this, [part.expression]
        elif isinstance(part, exp.In) and not part.args.get("query") and part.expressions:
            column, values = part.this, part.expressions
        else:
            continue
        if (
            isinstance(column, exp.Column)
            and column.name in ("author_key", "doc_id")
            and column.table in ("", alias)
            and all(isinstance(v, exp.Literal) and v.is_string for v in values)
            and sum(len(v.this.encode("utf-8")) + 4 for v in values) <= _MAX_HINT_BYTES
        ):
            hints.setdefault(column.name, [v.this for v in values])
    # ClickHouse lets an alias defined anywhere stand in for a column.
    for node in tree.find_all(exp.Alias, exp.CTE):
        if node.alias in hints and not (isinstance(node.this, exp.Column) and node.this.name == node.alias):
            return {}
    return hints


def _validate(
    tree: exp.Expression,
    allowed: frozenset[str] | None,
    caller_ctes: set[str],
    group_meta: bool = False,
    indexes: bool = False,
) -> set[str]:
    """Walk every table reference in the caller's query. Reject raw tables,
    table functions (empty name), ungranted services, and unknown tables.
    Return the set of tables the query actually uses (services, and
    ``GROUP_META`` when opted in and referenced — for CTE injection).

    ``allowed=None`` is the unrestricted mode (no app-contract gate — the
    same-origin / direct-call path): any table that is not a raw node table
    and not a table function is treated as a service. The boundary CTE is
    still the wall — an unknown service name just degrades to an empty
    collection, it never reaches a raw table.

    ``group_meta`` (QE-A): when True, the reserved name ``group_meta`` is
    recognized as an API-built boundary CTE (not a service) and added to the
    returned set so the caller can inject it. When False, ``group_meta`` is
    rejected as an unknown table — the opt-in is required. The raw tables
    (``group_members``, ``group_contracts``) stay in ``RAW_TABLES`` and are
    rejected regardless of the flag: the wall extends, it does not weaken."""
    needed: set[str] = set()
    if any(name.lower().startswith(_INDEX_CTE) for name in caller_ctes):
        raise UnsafeQueryError(f"names starting with '{_INDEX_CTE}' are reserved")
    indexed = {id(table): service for table, service, _ in index_references(tree)} if indexes else {}
    for node in tree.walk():
        if node.args.get("settings"):
            raise UnsafeQueryError("SETTINGS clauses are not allowed")
    for table in tree.find_all(exp.Table):
        name = table.name
        if not name:
            # A Table with no name is a table function (file(), numbers(),
            # s3(), ...) — an escape hatch off the node. Reject.
            raise UnsafeQueryError("table functions are not allowed")
        if name.lower() in RAW_TABLES:
            raise UnsafeQueryError(f"query references raw table '{name}'")
        if id(table) in indexed:
            # An index table is a view of its service: same grant, same groups.
            if allowed is not None and indexed[id(table)] not in allowed:
                raise UnsafeQueryError(f"query references unknown table '{table.db}.{name}'")
            continue
        if table.db or table.catalog:
            raise UnsafeQueryError("database-qualified tables are not service references")
        if name == GROUP_META:
            if not group_meta:
                raise UnsafeQueryError(f"query references unknown table '{name}'")
            needed.add(name)
            continue
        if name in caller_ctes and (allowed is None or name not in allowed):
            continue  # caller-defined CTE, derived from services
        try:
            service = canonical_service(name)
        except ValueError as error:
            raise UnsafeQueryError(str(error)) from error
        if allowed is not None and service not in allowed:
            raise UnsafeQueryError(f"query references unknown table '{name}'")
        else:
            # Preserve table/column qualifiers and aliases in caller SQL. The
            # injected CTE uses that spelling but reads the canonical collection.
            needed.add(name)  # unrestricted: any non-raw table is a service
    return needed


def _has_limit(tree: exp.Expression) -> bool:
    """Does the outermost query carry a LIMIT? For a set operation,
    ClickHouse applies a trailing LIMIT to the whole union, and sqlglot
    attaches it to the rightmost operand — follow the chain to find it (a
    LIMIT inside a subquery does not count: the outer query is still
    unbounded)."""
    node = tree
    while isinstance(node, (exp.Union, exp.Intersect, exp.Except)):
        node = node.expression
        if isinstance(node, exp.Paren):
            node = node.this
    return isinstance(node, exp.Select) and node.args.get("limit") is not None


def query_services(
    user_sql: str,
    allowed_services: frozenset[str] | set[str] | None = None,
    group_meta: bool = False,
    index_tables: set[tuple[str, str]] | None = None,
) -> set[str]:
    """Parse + validate a caller query and return the services it references.

    The pre-flight half of ``build_safe_query``: the same parse / single-
    SELECT / table-walk checks, minus the CTE injection. The endpoint uses it
    to learn which services the query touches *before* computing readable
    groups (the D58 read gate is per-service — computing it for services the
    query never touches is wasted group lookups).

    ``allowed_services=None`` is the unrestricted mode (no app-contract gate):
    any non-raw, non-function table name is a service. With a contract, only
    granted services pass — an ungranted reference raises before any group
    work happens.

    ``group_meta`` (QE-A): when True, the reserved name ``group_meta`` is
    recognized as an API-built CTE (not a service) and excluded from the
    returned set.

    ``index_tables``: pass a set to allow ``service.index`` tables. The ones used
    are added to it, and their services are returned like any other.

    Raises:
        UnsafeQueryError: the query is unsafe (raw table, table function,
            ungranted/unknown table, non-SELECT, stacked statements, or it
            does not parse).
    """
    allowed = frozenset(_service_map(dict.fromkeys(allowed_services))) if allowed_services is not None else None

    # 1. Parse into statements. The raw string is never executed.
    try:
        statements = _parse_sql(user_sql)
    except sqlglot.errors.ParseError as e:
        raise UnsafeQueryError(f"query does not parse: {e}") from e
    statements = [s for s in statements if s is not None]
    if len(statements) != 1:
        raise UnsafeQueryError(f"expected exactly one statement, got {len(statements)}")
    tree = statements[0]

    # 2. Only a single SELECT (or set operation) is allowed — no DML/DDL.
    if not isinstance(tree, (exp.Select, exp.Union, exp.Intersect, exp.Except)):
        raise UnsafeQueryError(f"only SELECT queries are allowed, got {type(tree).__name__}")

    # 3. Validate every table reference; collect the services the query uses.
    caller_ctes = _caller_cte_names(tree)
    needed = _validate(tree, allowed, caller_ctes, group_meta, index_tables is not None)
    needed.discard(GROUP_META)
    services = {canonical_service(service) for service in needed}
    if index_tables is not None:
        index_tables.update((service, name) for _, service, name in index_references(tree))
        services.update(service for service, _ in index_tables)
    return services


def _service_map(value):
    try:
        canonical = canonical_map(value)
        if canonical.keys() != value.keys():
            raise ValueError("non-canonical stored service scopes require migration")
        return canonical
    except ValueError as error:
        raise UnsafeQueryError(str(error)) from error


def build_safe_query(
    user_sql: str,
    readable_groups_by_service: dict[str, list[str]],
    member_key: str = "anon",
    allowed_services: frozenset[str] | set[str] | None = None,
    max_limit: int | None = None,
    group_meta: tuple[list[str], list[str]] | None = None,
    document_ids_by_service: dict[str, list[str]] | None = None,
    author_keys_by_service: dict[str, list[str]] | None = None,
    identities_by_service: dict[str, list[tuple[str, str]]] | None = None,
    index_sql: dict[tuple[str, str], str] | None = None,
    scanned: set[str] | None = None,
) -> str:
    """Compile a caller's ClickHouse SELECT into a boundary-enforced query.

    Args:
        user_sql: the caller's query. May reference service names and
            caller-defined CTEs; must not reference raw tables, table
            functions, or ungranted services.
        readable_groups_by_service: for each service, the group IDs the
            caller can read (their role grants readAll there). The API
            computes this via the D58 read gate and passes it in.
        member_key: the reader (the person making the read; ``"anon"`` for a
            token-less read). The boundary CTE's block/sharing/hidden
            anti-joins are keyed on it — the same visibility rules as the
            existing read path.
        allowed_services: the services the caller may query (from the app
            contract). Defaults to the keys of ``readable_groups_by_service``.
        max_limit: a performance bound, not a security one (the boundary CTEs
            already wall the data). When set and the query carries no LIMIT
            of its own, ``LIMIT <max_limit>`` is appended so an unbounded
            ``SELECT *`` cannot drag a shared node's whole boundary into a
            single response. A caller-supplied LIMIT is always honored as-is.
        group_meta: (QE-A) when set to ``(readable_group_ids,
            candidate_group_ids)``, the query may reference the API-built
            ``group_meta`` CTE (group metadata, visibility-enforced via
            CASE-based NULLing on the readable set). When None, ``group_meta``
            is rejected as an unknown table. The raw tables stay blocked
            regardless.
        document_ids_by_service: internal canonical-read restriction, not a
            request field or grant. Narrow complete document/attachment history
            partitions before ranking. Omitted services retain the normal path;
            an explicitly empty ID list returns no rows for that service.
        author_keys_by_service: the same internal restriction by author.
        identities_by_service: the same by exact ``(author_key, doc_id)`` pairs.
        index_sql: the API-built SQL for each ``(service, index table)`` the query
            may use, already limited to the reader. Others are rejected.
        scanned: filled with the plain services read without an identity hint.

    Returns:
        The final SQL — the boundary CTEs (API-built, group-filtered, with the
        block/sharing/hidden anti-joins) followed by the caller's query.
        Service CTEs are ordered first so caller CTEs that reference them
        resolve.

    Raises:
        UnsafeQueryError: the query is unsafe (raw table, table function,
            ungranted/unknown table, non-SELECT, stacked statements, or it
            does not parse).
    """
    readable_groups_by_service = _service_map(readable_groups_by_service)
    document_ids_by_service = _service_map(document_ids_by_service or {})
    allowed = (
        frozenset(_service_map(dict.fromkeys(allowed_services)))
        if allowed_services is not None
        else frozenset(readable_groups_by_service)
    )

    # 1. Parse into statements. The raw string is never executed.
    try:
        statements = _parse_sql(user_sql)
    except sqlglot.errors.ParseError as e:
        raise UnsafeQueryError(f"query does not parse: {e}") from e
    statements = [s for s in statements if s is not None]
    if len(statements) != 1:
        raise UnsafeQueryError(f"expected exactly one statement, got {len(statements)}")
    tree = statements[0]

    # 2. Only a single SELECT (or set operation) is allowed — no DML/DDL.
    if not isinstance(tree, (exp.Select, exp.Union, exp.Intersect, exp.Except)):
        raise UnsafeQueryError(f"only SELECT queries are allowed, got {type(tree).__name__}")

    # 3. Validate every table reference; collect the tables the query uses.
    caller_ctes = _caller_cte_names(tree)
    needed = _validate(tree, allowed, caller_ctes, group_meta is not None, index_sql is not None)
    hints = {reference: _identity_hints(tree, reference) for reference in needed if reference != GROUP_META}
    index_ctes: dict[tuple[str, str], str] = {}
    for table, service, name in index_references(tree) if index_sql is not None else []:
        if (service, name) not in index_sql:
            raise UnsafeQueryError(f"query references unknown table '{service}.{name}'")
        cte = index_ctes.setdefault((service, name), f"{_INDEX_CTE}{len(index_ctes)}")
        if not table.alias:
            table.set("alias", exp.TableAlias(this=exp.to_identifier(name)))
        table.set("this", exp.to_identifier(cte))
        table.set("db", None)

    # 4. Re-emit the (validated) caller query, then inject the boundary CTEs
    #    first so caller CTEs that reference a service resolve.
    caller_sql = tree.sql(dialect=DIALECT).strip()
    if max_limit is not None and not _has_limit(tree):
        # A trailing LIMIT is valid on both a SELECT and a set operation in
        # ClickHouse; the round-trip re-parse below rejects a malformed result.
        caller_sql = f"{caller_sql} LIMIT {int(max_limit)}"
    cte_defs = []
    for reference in sorted(s for s in needed if s != GROUP_META):
        service = canonical_service(reference)
        hint = hints[reference]
        document_ids = document_ids_by_service.get(service)
        authors = (author_keys_by_service or {}).get(service)
        document_ids = hint.get("doc_id") if document_ids is None else document_ids
        authors = hint.get("author_key") if authors is None else authors
        identities = (identities_by_service or {}).get(service)
        if scanned is not None and document_ids is None and not authors and identities is None:
            scanned.add(service)
        boundary = _boundary_cte_sql(
            service, readable_groups_by_service.get(service, []), member_key, document_ids, authors, identities
        )
        cte_defs.append(f"{_quote_ident(reference)} AS ({boundary})")
    cte_defs += [f"{cte} AS ({index_sql[table]})" for table, cte in index_ctes.items()]
    if GROUP_META in needed and group_meta is not None:
        readable_ids, candidate_ids = group_meta
        cte_defs.append(f"{GROUP_META} AS ({_group_meta_cte_sql(readable_ids, candidate_ids)})")
    if not cte_defs:
        final_sql = caller_sql
    elif caller_sql.upper().startswith("WITH "):
        final_sql = f"WITH {', '.join(cte_defs)}, {caller_sql[5:].strip()}"
    else:
        final_sql = f"WITH {', '.join(cte_defs)} {caller_sql}"

    # 5. Round-trip backstop: the result must re-parse as exactly one
    #    statement (a malformed injection would break this).
    try:
        reparsed = [s for s in _parse_sql(final_sql) if s is not None]
    except sqlglot.errors.ParseError as e:
        raise UnsafeQueryError(f"compiled query does not re-parse: {e}") from e
    if len(reparsed) != 1:
        raise UnsafeQueryError("compiled query did not re-parse to a single statement")

    return final_sql
