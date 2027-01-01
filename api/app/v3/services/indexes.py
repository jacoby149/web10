"""Fast indexes: generic lookups and totals over any service's documents.

Contract and correctness argument: knowledge-base/web10-v3/indexes.md.
``documents`` and ``doc_groups`` stay the only authority; everything written
here can be deleted and rebuilt from them.
"""

import hashlib
import json
import logging
import re
import threading
import time
from dataclasses import dataclass, field, replace
from uuid import uuid4

import app.settings as settings
from app.v3.service_names import canonical_service
from app.v3.services import clickhouse as ch
from app.v3.services import rankings
from app.v3.services.safe_query import quote_sql_string as q

log = logging.getLogger("web10-indexes")

MAX_PER_SERVICE, MAX_PER_NODE = 8, 64
MAX_TEXT_FIELDS, MAX_TEXT_CHARS = 4, 10_000
DECLARATION_TTL_S = 10
# Every worker has seen a new declaration by then, so its writes are covered.
BUILD_DELAY_S = 15
SWEEP_EVERY_S, SWEEP_OVERLAP_S, LEASE_S = 300, 600, 180
# A build shares the machine with live requests.
BUILD_SLICE_ROWS, BUILD_SLICE_EVENTS, BUILD_THREADS = 1_000_000, 20_000_000, 4
# An event is stamped by the API just before it is saved.
EVENT_DELAY_S = 10
REFRESH_ATTEMPTS = 5

DOCUMENT_COLUMNS = ("ref_value", "author_key", "posted_by")
_ROW_COLUMNS = ("doc_id", "author_key", "group_id", "created_at", "newest_first")
_TAKEN = {*_ROW_COLUMNS, "tags", "tag", "value", "n", "total", "body", "updated_at"}
_NAME = re.compile(r"[a-z][a-z0-9_]{0,31}")
_FIELD = re.compile(r"[A-Za-z_][A-Za-z0-9_]{0,63}")
_KEYS = "service, idx, group_id, k1, k2"


class IndexRefused(Exception):
    """A request about indexes that cannot be honored. ``status`` is the HTTP code."""

    def __init__(self, status: int, detail: str):
        super().__init__(detail)
        self.status, self.detail = status, detail


@dataclass(frozen=True)
class Index:
    name: str
    by: tuple[tuple[str, str], ...] = ()  # (field, "text" | "number")
    sum: str | None = None
    totals: bool = True
    id: str = field(default="")
    text: tuple[str, ...] = ()  # body fields whose words can be searched

    @property
    def spec(self) -> dict:
        if self.text:
            return {"text": list(self.text)}
        by = [f if kind == "text" else {"field": f, "type": kind} for f, kind in self.by]
        return {"by": by, **({"sum": self.sum} if self.sum else {})}


NEWEST = Index("newest", totals=False, id="newest")
TAGGED = Index("tagged", (("tag", "text"),), totals=False, id="tagged")
LINKED = Index("linked", (("ref_value", "text"),), id="linked")
BUILTIN = {index.name: index for index in (NEWEST, TAGGED, LINKED)}


def parse_spec(name: str, spec: dict) -> Index | rankings.Ranking:
    """Validate a declaration. The id carries the definition, so rows written for
    an older definition of the same name are never read as the new one."""
    if not _NAME.fullmatch(name) or name.endswith("_totals") or name in BUILTIN:
        raise IndexRefused(400, f"invalid or reserved index name '{name}'")
    if isinstance(spec, dict) and "score" in spec:
        return _parse_ranking(name, spec)
    if isinstance(spec, dict) and "text" in spec:
        return _parse_text(name, spec)
    if not isinstance(spec, dict) or set(spec) - {"by", "sum"}:
        raise IndexRefused(400, "an index takes only 'by' and 'sum'")
    raw = spec.get("by")
    if not isinstance(raw, list) or not 1 <= len(raw) <= 2:
        raise IndexRefused(400, "'by' takes one or two fields")
    by = []
    for item in raw:
        item = {"field": item, "type": "text"} if isinstance(item, str) else item
        if (
            not isinstance(item, dict)
            or set(item) - {"field", "type"}
            or item.get("type", "text") not in ("text", "number")
        ):
            raise IndexRefused(400, "a 'by' field is a name or {field, type: 'text' | 'number'}")
        by.append((_field(item.get("field")), item.get("type", "text")))
    if len({f for f, _ in by}) != len(by) or any(f in DOCUMENT_COLUMNS and kind != "text" for f, kind in by):
        raise IndexRefused(400, "'by' fields must be different, and document columns are text")
    total = _field(spec["sum"]) if spec.get("sum") is not None else None
    if total in DOCUMENT_COLUMNS:
        raise IndexRefused(400, "'sum' takes a number from the body")
    index = Index(name, tuple(by), total)
    digest = hashlib.sha256(json.dumps(index.spec, sort_keys=True).encode()).hexdigest()[:12]
    return Index(name, tuple(by), total, id=f"{name}~{digest}")


def _parse_text(name: str, spec: dict) -> Index:
    fields = spec["text"]
    if set(spec) != {"text"} or not isinstance(fields, list) or not 1 <= len(fields) <= MAX_TEXT_FIELDS:
        raise IndexRefused(400, f"a word index takes only 'text', a list of 1 to {MAX_TEXT_FIELDS} body fields")
    if any(not isinstance(f, str) or not _FIELD.fullmatch(f) for f in fields) or len(set(fields)) != len(fields):
        raise IndexRefused(400, "'text' takes different top-level body fields")
    digest = hashlib.sha256(json.dumps(spec, sort_keys=True).encode()).hexdigest()[:12]
    return Index(name, totals=False, text=tuple(fields), id=f"{name}~{digest}")


def _parse_ranking(name: str, spec: dict) -> rankings.Ranking:
    try:
        ranking = rankings.parse(name, spec)
        inputs = tuple(replace(i, service=canonical_service(i.service)) for i in ranking.inputs)
    except (rankings.BadRanking, ValueError) as error:
        raise IndexRefused(400, str(error)) from error
    digest = hashlib.sha256(json.dumps(spec, sort_keys=True).encode()).hexdigest()[:12]
    return replace(ranking, inputs=inputs, id=f"{name}~{digest}")


def _field(value) -> str:
    if not isinstance(value, str) or not _FIELD.fullmatch(value) or (value in _TAKEN and value not in DOCUMENT_COLUMNS):
        raise IndexRefused(400, "a field is a top-level body field; column names such as 'body' and 'n' are taken")
    return value


# ---------------------------------------------------------------------------
# Schema
# ---------------------------------------------------------------------------

_ENTRY = (
    "service LowCardinality(String), idx LowCardinality(String), group_id String, k1 String, k2 String, "
    "rank Int64, author_key String, doc_id String, num Float64, created_at DateTime64(3), tags Array(String), "
    "version UInt64, deleted UInt8"
)
SCHEMA = (
    f"CREATE TABLE IF NOT EXISTS index_entries ({_ENTRY}) ENGINE = ReplacingMergeTree(version, deleted) "
    f"ORDER BY ({_KEYS}, rank, author_key, doc_id)",
    f"CREATE TABLE IF NOT EXISTS index_entries_by_doc ({_ENTRY}) ENGINE = ReplacingMergeTree(version, deleted) "
    f"ORDER BY (author_key, doc_id, {_KEYS}, rank)",
    "CREATE MATERIALIZED VIEW IF NOT EXISTS index_entries_by_doc_mv TO index_entries_by_doc AS "
    "SELECT * FROM index_entries",
    "CREATE TABLE IF NOT EXISTS index_totals (service LowCardinality(String), idx LowCardinality(String), "
    "group_id String, k1 String, k2 String, n UInt64, total Float64, version UInt64) "
    # A page looks up many single rows, so the blocks read for each one are small.
    f"ENGINE = ReplacingMergeTree(version) ORDER BY ({_KEYS}) SETTINGS index_granularity = 512",
    "CREATE TABLE IF NOT EXISTS index_stamps (author_key String, doc_id String, version UInt64, "
    "at DateTime DEFAULT now()) ENGINE = ReplacingMergeTree(version) ORDER BY (author_key, doc_id) "
    "TTL at + INTERVAL 1 DAY",
    "CREATE TABLE IF NOT EXISTS index_declarations (service String, name String, spec String, declared_by String, "
    "updated_at DateTime64(6), deleted UInt8) ENGINE = ReplacingMergeTree(updated_at) ORDER BY (service, name)",
    "CREATE TABLE IF NOT EXISTS index_state (name String, value String, updated_at DateTime64(6)) "
    "ENGINE = ReplacingMergeTree(updated_at) ORDER BY name",
    "CREATE TABLE IF NOT EXISTS group_members_by_member (group_id String, member_key String, role String, "
    "joined_at DateTime64(3), updated_at DateTime64(3), deleted UInt8) "
    "ENGINE = ReplacingMergeTree(updated_at) ORDER BY (member_key, group_id)",
    "CREATE MATERIALIZED VIEW IF NOT EXISTS group_members_by_member_mv TO group_members_by_member AS "
    "SELECT group_id, member_key, role, joined_at, updated_at, deleted FROM group_members",
    # Deliveries and distinct readers per document. ``live`` is 0 for events from before
    # the view below existed, so an interrupted first build can start again.
    "CREATE TABLE IF NOT EXISTS content_event_totals (service LowCardinality(String), doc_id String, "
    "event_type LowCardinality(String), live UInt8, n SimpleAggregateFunction(sum, UInt64), "
    "readers AggregateFunction(uniqCombined64, String)) ENGINE = AggregatingMergeTree "
    "ORDER BY (service, doc_id, event_type, live) SETTINGS index_granularity = 128",
    # One row per document and group, newest first, with ClickHouse's own word index.
    # A rare word skips to its few rows. A common one stops at the first page.
    "CREATE TABLE IF NOT EXISTS index_texts (service LowCardinality(String), idx LowCardinality(String), "
    "group_id String, newest_first Int64, author_key String, doc_id String, tags Array(String), text String, "
    "version UInt64, deleted UInt8, INDEX words text TYPE text(tokenizer = splitByNonAlpha, "
    "preprocessor = lowerUTF8(text))) ENGINE = ReplacingMergeTree(version, deleted) "
    "ORDER BY (service, idx, group_id, newest_first, author_key, doc_id)",
    # How many members each group has, and how many joined by role. The view notes which groups changed.
    "CREATE TABLE IF NOT EXISTS group_sizes (group_id String, n UInt64, joined Map(String, UInt64), version UInt64) "
    "ENGINE = ReplacingMergeTree(version) ORDER BY group_id",
    "CREATE TABLE IF NOT EXISTS group_size_changes (at DateTime, group_id String) "
    "ENGINE = ReplacingMergeTree ORDER BY (at, group_id) TTL at + INTERVAL 1 DAY",
    "CREATE MATERIALIZED VIEW IF NOT EXISTS group_size_changes_mv TO group_size_changes AS "
    "SELECT DISTINCT now() AS at, group_id FROM group_members",
    *rankings.SCHEMA,
)

_enabled = False
_lock = threading.Lock()
_declared: tuple[float, dict[str, dict[str, Index]], dict[str, str]] = (0.0, {}, {})


def ensure_schema() -> bool:
    """Create the tables. Until this succeeds every read uses its original path."""
    global _enabled
    try:
        for statement in SCHEMA:
            ch.client.command(statement)
        _enabled = True
        log.info("[indexes] schema ready")
    except Exception as e:
        log.warning("[indexes] schema skipped: %s", type(e).__name__)
    return _enabled


def _rows(sql: str) -> list[tuple]:
    return list(ch.client.query(sql).result_rows)


def _clock() -> int:
    """The database's own clock, read before the statement that uses it."""
    return int(_rows("SELECT toUnixTimestamp64Micro(now64(6))")[0][0])


# ---------------------------------------------------------------------------
# Declarations and state
# ---------------------------------------------------------------------------


def _load(force: bool = False) -> tuple[dict[str, dict[str, Index]], dict[str, str]]:
    global _declared
    loaded, declared, state = _declared
    if not force and time.monotonic() - loaded < DECLARATION_TTL_S:
        return declared, state
    declared = {}
    for service, name, spec in _rows(
        "SELECT service, name, spec FROM (SELECT *, row_number() OVER (PARTITION BY service, name "
        "ORDER BY updated_at DESC, deleted DESC) AS rn FROM index_declarations) WHERE rn = 1 AND deleted = 0"
    ):
        declared.setdefault(service, {})[name] = parse_spec(name, json.loads(spec))
    state = dict(_rows("SELECT name, argMax(value, updated_at) FROM index_state GROUP BY name"))
    with _lock:
        _declared = (time.monotonic(), declared, state)
    return declared, state


def _set_state(name: str, value: str) -> None:
    ch.client.command(f"INSERT INTO index_state SELECT {q(name)}, {q(value)}, now64(6)")


def _state_key(service: str, index: Index) -> str:
    return "builtin" if index.name in BUILTIN else f"index:{service}:{index.id}"


def ready(name: str = "builtin") -> bool:
    """Is this part of the toolkit safe to read from? Never raises."""
    if not _enabled:
        return False
    try:
        return _load()[1].get(name) == "ready"
    except Exception as e:
        log.warning("[indexes] state read failed: %s", type(e).__name__)
        return False


def for_service(service: str) -> dict[str, Index | rankings.Ranking]:
    return {**BUILTIN, **_load()[0].get(service, {})}


def _keyed(service: str) -> list[Index]:
    """The indexes a write refreshes at once. Rankings follow in batches."""
    return [i for i in for_service(service).values() if isinstance(i, Index) and not i.text]


def _texts(service: str) -> list[Index]:
    return [i for i in for_service(service).values() if isinstance(i, Index) and i.text]


def _total_ids(ranking: rankings.Ranking) -> list[tuple[str, str]]:
    """Where a ranking's numbers are kept, as (service, index id)."""
    found = []
    for item in ranking.inputs:
        index = for_service(item.service).get(item.index)
        if not isinstance(index, Index) or not index.totals or (item.value == "total" and not index.sum):
            raise IndexRefused(409, f"'{ranking.name}' counts '{item.service}.{item.index}', which has no such total")
        found.append((item.service, index.id))
    return found


BUILTIN_TABLES = ("builtin", "memberships", "event_totals", "group_sizes")


def describe(service: str) -> list[dict]:
    if not _enabled:
        return []
    _load(force=True)
    return [
        {"name": i.name, **getattr(i, "summary", i.spec), "status": "ready" if ready(_state_key(service, i)) else "building",
         "builtin": i.name in BUILTIN}
        for i in for_service(service).values()
    ]  # fmt: skip


def node_status() -> dict:
    """Status of the node's built-in fast tables and read-block layout."""
    from app.v3.services import table_blocks

    tables: dict[str, str] = {}
    if _enabled:
        state = _load(force=True)[1]
        for name in BUILTIN_TABLES:
            value = state.get(name)
            tables[name] = value if value in ("ready", "building") else "pending"
    else:
        for name in BUILTIN_TABLES:
            tables[name] = "unavailable"
    blocks: dict[str, dict] = {}
    for table in table_blocks.TABLES:
        try:
            blocks[table] = {
                "status": table_blocks.status(table),
                "rows_per_block": table_blocks.block_rows(table),
            }
        except Exception as e:
            log.warning("[indexes] block status read failed for %s: %s", table, type(e).__name__)
            blocks[table] = {"status": "unknown", "rows_per_block": 0}
    return {"enabled": _enabled, "tables": tables, "blocks": blocks}


def declare(service: str, specs: dict, declared_by: str) -> list[dict]:
    """Add indexes to a service. Repeating a declaration changes nothing."""
    if not _enabled:
        raise IndexRefused(503, "indexes are not available on this node yet")
    declared, _ = _load(force=True)
    existing, added = declared.get(service, {}), []
    if not isinstance(specs, dict) or not specs:
        raise IndexRefused(400, "name at least one index")
    for name, spec in specs.items():
        index = parse_spec(name, spec)
        if name in existing and existing[name].id != index.id:
            raise IndexRefused(409, f"'{name}' is already declared differently on {service}; remove it first")
        if name not in existing:
            added.append(index)
        if isinstance(index, rankings.Ranking):
            _total_ids(index)
    if len(existing) + len(added) > MAX_PER_SERVICE or sum(map(len, declared.values())) + len(added) > MAX_PER_NODE:
        raise IndexRefused(409, f"index limit reached: {MAX_PER_SERVICE} per service, {MAX_PER_NODE} per node")
    kept = [i for indexes in declared.values() for i in indexes.values()] + added
    asked = sum(len(i.settings) for i in kept if isinstance(i, rankings.Ranking))
    if asked > rankings.MAX_SETTINGS_PER_NODE:
        raise IndexRefused(409, f"{asked} knob settings on this node; the limit is {rankings.MAX_SETTINGS_PER_NODE}")
    for index in added:
        # A declaration removed and added again must be built again.
        _set_state(_state_key(service, index), "building")
        ch.client.command(
            f"INSERT INTO index_declarations SELECT {q(service)}, {q(index.name)}, "
            f"{q(json.dumps(index.spec))}, {q(declared_by)}, now64(6), 0"
        )
        log.info("[indexes] declared %s.%s", service, index.name)
    return describe(service)


def remove(service: str, name: str) -> list[dict]:
    declared = _load(force=True)[0]
    index = declared.get(service, {}).get(name)
    if index is None:
        raise IndexRefused(404, f"no declared index '{name}' on {service}")
    for other in (i for indexes in declared.values() for i in indexes.values()):
        if isinstance(other, rankings.Ranking) and (service, name) in {(i.service, i.index) for i in other.inputs}:
            raise IndexRefused(409, f"the ranking '{other.name}' counts '{service}.{name}'; remove it first")
    ch.client.command(
        f"INSERT INTO index_declarations SELECT {q(service)}, {q(name)}, {q(json.dumps(index.spec))}, '', now64(6), 1"
    )
    _set_state(_state_key(service, index), "removed")
    log.info("[indexes] removed %s.%s", service, name)
    return describe(service)


# ---------------------------------------------------------------------------
# Refresh: re-derive rows from the originals
# ---------------------------------------------------------------------------


def _value(name: str, kind: str) -> str:
    if name in DOCUMENT_COLUMNS:
        return name
    if kind == "number":
        return (
            f"if(JSONType(body, {q(name)}) IN ('Int64', 'UInt64', 'Double'), "
            f"toString(JSONExtractFloat(body, {q(name)})), '')"
        )
    return f"JSONExtractString(body, {q(name)})"


def _entries_sql(indexes: list[Index]) -> str:
    """One (idx, k1, k2, num) tuple per row a document should have in each group."""
    parts = []
    for index in indexes:
        if index is TAGGED:
            parts.append(f"arrayMap(t -> tuple('{TAGGED.id}', t, '', toFloat64(0)), arrayDistinct(tags))")
            continue
        keys = [_value(*item) for item in index.by] + ["''", "''"]
        num = f"JSONExtractFloat(body, {q(index.sum)})" if index.sum else "toFloat64(0)"
        parts.append(f"[tuple({q(index.id)}, {keys[0]}, {keys[1]}, {num})]")
    return f"arrayFilter(x -> x.1 = '{NEWEST.id}' OR x.2 != '', arrayConcat({', '.join(parts)}))"


def _derived_sql(indexes: list[Index], documents: str, links: str) -> str:
    return (
        "SELECT d.collection_name AS service, x.1 AS idx, g.group_id AS group_id, x.2 AS k1, x.3 AS k2, "
        "-toUnixTimestamp64Milli(d.created_at) AS rank, d.author_key AS author_key, d.doc_id AS doc_id, "
        f"x.4 AS num, d.created_at AS created_at, if(x.1 = '{NEWEST.id}', d.tags, []) AS tags, 1 AS live "
        "FROM (SELECT collection_name, author_key, doc_id, created_at, tags, arrayJoin(entries) AS x FROM ("
        f"SELECT collection_name, author_key, doc_id, created_at, tags, {_entries_sql(indexes)} AS entries "
        "FROM (SELECT *, row_number() OVER (PARTITION BY doc_id, author_key ORDER BY updated_at DESC, deleted DESC) AS rn "
        f"FROM documents WHERE {documents}) WHERE rn = 1 AND deleted = 0)) d "
        "INNER JOIN (SELECT doc_id, group_id FROM (SELECT doc_id, group_id, deleted, "
        "row_number() OVER (PARTITION BY doc_id, group_id ORDER BY updated_at DESC, deleted DESC) AS rn "
        f"FROM doc_groups WHERE {links}) WHERE rn = 1 AND deleted = 0) g ON g.doc_id = d.doc_id"
    )


_COLUMNS = "service, idx, group_id, k1, k2, rank, author_key, doc_id, num, created_at, tags, version, deleted"


def _tuples(rows) -> str:
    return ", ".join("(" + ", ".join(q(v) for v in row) + ")" for row in rows)


def _held_sql(chunk: str) -> str:
    return ch.held_sql(
        f"(group_id, doc_id) IN (SELECT group_id, doc_id FROM index_entries WHERE ({_KEYS}) IN ({chunk}))"
    )


def _recount(keys: list[tuple]) -> None:
    """Recount whole keys. The clock is read after the rows were saved."""
    for at in range(0, len(keys), 200):
        chunk = _tuples(keys[at : at + 200])
        version = _clock()
        ch.client.command(
            "INSERT INTO index_totals (service, idx, group_id, k1, k2, n, total, version) "
            f"SELECT {_KEYS}, countIf(live = 1), sumIf(num, live = 1), {version} FROM ("
            f"SELECT {_KEYS}, num, 1 AS live FROM index_entries FINAL WHERE ({_KEYS}) IN ({chunk}) "
            # Totals are shared by every reader, so they leave out what review keeps out.
            f"AND (group_id, doc_id) NOT IN ({_held_sql(chunk)}) "
            f"UNION ALL SELECT x.1, x.2, x.3, x.4, x.5, toFloat64(0), 0 FROM (SELECT arrayJoin([{chunk}]) AS x)"
            f") GROUP BY {_KEYS}"
        )


def _text_sql(index: Index) -> str:
    fields = ", ".join(f"JSONExtractString(body, {q(f)})" for f in index.text)
    return f"substringUTF8(trim(concatWithSeparator(' ', {fields}, '')), 1, {MAX_TEXT_CHARS})"


def _save_texts(service: str, texts: list[Index], version: int, pairs: str) -> None:
    """The words of these documents. Which groups they are in comes from the entries just
    saved, removed ones included, so a word row is never left behind."""
    arrays = ", ".join(f"({q(i.id)}, {_text_sql(i)})" for i in texts)
    ch.client.command(
        "INSERT INTO index_texts (service, idx, group_id, newest_first, author_key, doc_id, tags, text, version, deleted) "
        f"SELECT {q(service)}, x.1, e.group_id, e.rank, e.author_key, e.doc_id, e.tags, if(e.gone, '', x.2), {version}, "
        "e.gone OR x.2 = '' FROM (SELECT author_key, doc_id, group_id, rank, argMax(tags, version) AS tags, "
        f"argMax(deleted, version) AS gone FROM index_entries_by_doc WHERE (author_key, doc_id) IN ({pairs}) "
        f"AND service = {q(service)} AND idx = 'newest' GROUP BY author_key, doc_id, group_id, rank) e "
        f"INNER JOIN (SELECT author_key, doc_id, arrayJoin([{arrays}]) AS x FROM (SELECT author_key, doc_id, body FROM documents "
        f"WHERE (author_key, doc_id) IN ({pairs}) AND collection_name = {q(service)} "
        "ORDER BY updated_at DESC, deleted DESC LIMIT 1 BY author_key, doc_id)) d "
        "ON d.author_key = e.author_key AND d.doc_id = e.doc_id"
    )


def refresh_documents(service: str, identities: list[tuple[str, str]]) -> None:
    """Refresh (author_key, doc_id) pairs of one service. Raises on failure."""
    indexes = _keyed(service)
    counted = [i.id for i in indexes if i.totals]
    pending = list(dict.fromkeys(identities))
    for _ in range(REFRESH_ATTEMPTS):
        pairs, ids = _tuples(pending), ", ".join(q(d) for _, d in pending)
        version = _clock()
        ch.client.command(
            f"INSERT INTO index_stamps (author_key, doc_id, version) SELECT x.1, x.2, {version} "
            f"FROM (SELECT arrayJoin([{pairs}]) AS x)"
        )
        derived = _derived_sql(indexes, f"(author_key, doc_id) IN ({pairs})", f"doc_id IN ({ids})")
        ch.client.command(
            f"INSERT INTO index_entries ({_COLUMNS}) "
            "SELECT service, idx, group_id, k1, k2, rank, author_key, doc_id, argMax(num, live), "
            f"argMax(created_at, live), argMax(tags, live), {version}, max(live) = 0 FROM ({derived} UNION ALL "
            "SELECT service, idx, group_id, k1, k2, rank, author_key, doc_id, num, created_at, tags, 0 AS live "
            f"FROM index_entries_by_doc FINAL WHERE (author_key, doc_id) IN ({pairs})) "
            "GROUP BY service, idx, group_id, k1, k2, rank, author_key, doc_id"
        )
        if texts := _texts(service):
            _save_texts(service, texts, version, pairs)
        # Recount before checking for overlap: a repeat recounts what it changes.
        _recount(
            _rows(
                f"SELECT DISTINCT {_KEYS} FROM index_entries_by_doc WHERE (author_key, doc_id) IN ({pairs}) "
                f"AND version >= {version} AND idx IN ({', '.join(q(i) for i in counted)})"
            )
        )
        pending = _rows(
            f"SELECT author_key, doc_id FROM index_stamps WHERE (author_key, doc_id) IN ({pairs}) "
            f"GROUP BY author_key, doc_id HAVING max(version) > {version}"
        )
        if not pending:
            return
    log.warning("[indexes] refresh kept overlapping for %d document(s); the sweep will repeat it", len(pending))


def refresh(service: str, author_key: str, doc_id: str) -> None:
    """Called after a document or its groups change. A failure never fails the write."""
    if not _enabled:
        return
    started = time.perf_counter()
    try:
        refresh_documents(canonical_service(service), [(author_key, doc_id)])
        log.info("[indexes] refreshed 1 document in %.1f ms", (time.perf_counter() - started) * 1000)
    except Exception as e:
        log.error("[indexes] refresh failed; the sweep will repair it: %s", type(e).__name__)


# ---------------------------------------------------------------------------
# First build, repair and the background worker
# ---------------------------------------------------------------------------


def _changed_since(start: int, service: str | None = None) -> dict[str, list[tuple[str, str]]]:
    since = f"fromUnixTimestamp64Micro({int(start)})"
    only = f" AND collection_name = {q(service)}" if service else ""
    found: dict[str, list[tuple[str, str]]] = {}
    for name, author, doc in _rows(
        "SELECT DISTINCT collection_name, author_key, doc_id FROM documents WHERE (updated_at >= "
        f"{since} OR doc_id IN (SELECT doc_id FROM doc_groups WHERE updated_at >= {since}) "
        f"OR doc_id IN (SELECT doc_id FROM group_hidden_docs WHERE updated_at >= {since})){only}"
    ):
        found.setdefault(name, []).append((author, doc))
    return found


def sweep(start: int, service: str | None = None) -> int:
    """Refresh everything written since ``start`` (microseconds)."""
    count = 0
    for name, documents in _changed_since(start, service).items():
        for at in range(0, len(documents), 500):
            refresh_documents(name, documents[at : at + 500])
        count += len(documents)
    return count


def build(indexes: list[Index], service: str | None = None, heartbeat=lambda: None) -> None:
    """Cover documents that predate these indexes, in bounded pieces."""
    started = _clock()
    only = f" AND collection_name = {q(service)}" if service else ""
    # Slices follow the documents' own sort order, so each one is a seek.
    edges = [
        row[0]
        for row in _rows(
            "SELECT max(author_key) AS edge FROM (SELECT author_key, "
            f"intDiv(sum(count()) OVER (ORDER BY author_key), {BUILD_SLICE_ROWS}) AS slice FROM documents "
            f"WHERE 1 = 1{only} GROUP BY author_key) GROUP BY slice ORDER BY edge"
        )
    ]
    for low, high in zip([None, *edges], [*edges, None]):
        heartbeat()
        scope = " AND ".join(
            [
                *([f"author_key > {q(low)}"] if low is not None else []),
                *([f"author_key <= {q(high)}"] if high is not None else []),
            ]
        )
        scope, version = (scope or "1 = 1") + only, _clock()
        links = f"doc_id IN (SELECT doc_id FROM documents WHERE {scope})"
        ch.client.command(
            f"INSERT INTO index_entries ({_COLUMNS}) SELECT service, idx, group_id, k1, k2, rank, author_key, doc_id, "
            f"num, created_at, tags, {version}, 0 FROM ({_derived_sql(indexes, scope, links)}) "
            f"SETTINGS max_threads = {BUILD_THREADS}"
        )
    buckets = len(edges) + 1
    counted = [i.id for i in indexes if i.totals]
    for bucket in range(buckets if counted else 0):
        heartbeat()
        version = _clock()
        ch.client.command(
            "INSERT INTO index_totals (service, idx, group_id, k1, k2, n, total, version) "
            f"SELECT {_KEYS}, count(), sum(num), {version} FROM index_entries FINAL "
            f"WHERE idx IN ({', '.join(q(i) for i in counted)}) AND cityHash64(k1) % {buckets} = {bucket} "
            f"AND (group_id, doc_id) NOT IN ({ch.held_sql('1 = 1')})"
            + (f" AND service = {q(service)}" if service else "")
            + f" GROUP BY {_KEYS} SETTINGS max_threads = {BUILD_THREADS}"
        )
    heartbeat()
    # Writes that overlapped the pieces above.
    sweep(started - SWEEP_OVERLAP_S * 1_000_000, service)


def build_texts(index: Index, service: str, heartbeat=lambda: None) -> None:
    """Cover documents that predate a word index, in pieces."""
    started = _clock()
    source = f"service = {q(service)} AND idx = 'newest'"
    slices = _rows(f"SELECT count() FROM index_entries WHERE {source}")[0][0] // BUILD_SLICE_ROWS + 1
    for n in range(slices):
        heartbeat()
        version, piece = _clock(), f"cityHash64(doc_id) % {slices} = {n}"
        ch.client.command(
            "INSERT INTO index_texts (service, idx, group_id, newest_first, author_key, doc_id, tags, text, version, deleted) "
            f"SELECT {q(service)}, {q(index.id)}, e.group_id, e.rank, e.author_key, e.doc_id, e.tags, d.t, {version}, 0 "
            f"FROM (SELECT * FROM index_entries FINAL WHERE {source} AND {piece}) e INNER JOIN (SELECT author_key, doc_id, "
            f"argMax({_text_sql(index)}, (updated_at, deleted)) AS t FROM documents WHERE collection_name = {q(service)} "
            f"AND {piece} GROUP BY author_key, doc_id) d ON d.author_key = e.author_key AND d.doc_id = e.doc_id "
            f"WHERE d.t != '' SETTINGS max_threads = {BUILD_THREADS}"
        )
    heartbeat()
    sweep(started - SWEEP_OVERLAP_S * 1_000_000, service)


def group_sizes_sql(only: str) -> str:
    """Every member row, and the people who joined, by role: not the group's creator
    (named in its id, D84: in any form) and not the ``anyone`` style rows."""
    return (
        "SELECT group_id, countIf(gone = 0) AS n, sumMapIf(map(role, toUInt64(1)), gone = 0 "
        "AND member_key NOT IN ('anyone', 'authenticated', 'anon') "
        "AND NOT has([maker, concat(home, '/', maker), concat(home, '/users/', maker)], member_key)) AS joined FROM ("
        "SELECT group_id, member_key, splitByString('/groups/users/', group_id) AS halves, "
        "if(length(halves) > 1, halves[1], '') AS home, splitByChar('/', halves[2])[1] AS maker, "
        "argMax(role, (updated_at, deleted)) AS role, argMax(deleted, (updated_at, deleted)) AS gone "
        f"FROM group_members WHERE {only} GROUP BY group_id, member_key) GROUP BY group_id"
    )


def group_sizes(group_ids: list[str]) -> dict[str, tuple[int, dict[str, int]]]:
    """(members, joined by role) of each group, from the kept sizes. A group without one,
    such as a new group, is counted now."""

    def only(ids):
        return f"group_id IN ({', '.join(q(g) for g in ids)})"

    rows = []
    if group_ids and ready("group_sizes"):
        rows = _rows(f"SELECT group_id, n, joined FROM group_sizes FINAL WHERE {only(group_ids)}")
    if missing := set(group_ids) - {row[0] for row in rows}:
        rows += _rows(group_sizes_sql(only(sorted(missing))))
    return {group: (int(n), {role: int(c) for role, c in joined.items() if c}) for group, n, joined in rows}


def _count_groups(only: str) -> None:
    version = _clock()
    ch.client.command(
        f"INSERT INTO group_sizes (group_id, n, joined, version) SELECT group_id, n, joined, {version} "
        f"FROM ({group_sizes_sql(only)}) SETTINGS max_threads = {BUILD_THREADS}"
    )


def _build_group_sizes(heartbeat) -> None:
    slices = _rows("SELECT count() FROM group_members")[0][0] // (10 * BUILD_SLICE_ROWS) + 1
    for n in range(slices):
        heartbeat()
        _count_groups(f"cityHash64(group_id) % {slices} = {n}")


def follow_group_sizes(owner: str) -> int:
    """Count again every group whose members changed. A busy group costs one count a pass."""
    state = _load(force=True)[1]
    if state.get("group_sizes") != "ready" or not _claim("group_sizes", owner):
        return 0
    now, since = _clock(), int(state.get("group_sizes_at") or 0)
    changed = [
        row[0]
        for row in _rows(
            f"SELECT DISTINCT group_id FROM group_size_changes WHERE at >= toDateTime({max(0, since // 1_000_000 - 60)})"
        )
    ]
    for at in range(0, len(changed), 500):
        _count_groups(f"group_id IN ({', '.join(q(g) for g in changed[at : at + 500])})")
    _set_state("group_sizes_at", str(now))
    return len(changed)


def _claim(job: str, owner: str) -> bool:
    """One worker per job. Two owners would only repeat work, never corrupt it."""
    name = f"lease:{job}"
    current = _rows(
        f"SELECT argMax(value, updated_at), max(updated_at) > now64(6) - {LEASE_S} FROM index_state WHERE name = {q(name)}"
    )
    if current and current[0][1] and current[0][0] not in ("", owner):
        return False
    _set_state(name, owner)
    if current and current[0][1] and current[0][0] == owner:
        return True
    time.sleep(0.5)
    return _rows(f"SELECT argMax(value, updated_at) FROM index_state WHERE name = {q(name)}")[0][0] == owner


def _build_memberships() -> None:
    ch.client.command(
        "INSERT INTO group_members_by_member (group_id, member_key, role, joined_at, updated_at, deleted) "
        "SELECT group_id, member_key, role, joined_at, updated_at, deleted FROM group_members"
    )


def _build_event_totals(heartbeat) -> None:
    """New events are counted as they arrive, older ones here. One moment divides them."""
    view = "content_event_totals_mv"
    if not _rows(f"SELECT 1 FROM system.tables WHERE database = currentDatabase() AND name = '{view}'"):
        _set_state("event_totals_from", str(_clock() // 1000 + EVENT_DELAY_S * 1000))
        since = _load(force=True)[1]["event_totals_from"]
        ch.client.command(
            f"CREATE MATERIALIZED VIEW IF NOT EXISTS {view} TO content_event_totals AS SELECT service, doc_id, event_type, "
            "1 AS live, count() AS n, uniqCombined64State(reader_key) AS readers FROM content_events "
            f"WHERE seen_at >= fromUnixTimestamp64Milli({int(since)}) GROUP BY service, doc_id, event_type"
        )
    since = int(_load(force=True)[1]["event_totals_from"])
    time.sleep(max(0.0, since / 1000 + EVENT_DELAY_S - _clock() / 1_000_000))
    ch.client.command("DELETE FROM content_event_totals WHERE live = 0")
    edges = [
        row[0]
        for row in _rows(
            f"SELECT max(doc_id) AS edge FROM (SELECT doc_id, intDiv(sum(count()) OVER (ORDER BY doc_id), {BUILD_SLICE_EVENTS}) "
            "AS slice FROM content_events GROUP BY doc_id) GROUP BY slice ORDER BY edge"
        )
    ]
    for low, high in zip([None, *edges], edges):
        heartbeat()
        ch.client.command(
            "INSERT INTO content_event_totals (service, doc_id, event_type, live, n, readers) SELECT service, doc_id, "
            "event_type, 0, count(), uniqCombined64State(reader_key) FROM content_events WHERE "
            f"seen_at < fromUnixTimestamp64Milli({since}) AND doc_id <= {q(high)}"
            + (f" AND doc_id > {q(low)}" if low is not None else "")
            + f" GROUP BY service, doc_id, event_type SETTINGS max_threads = {BUILD_THREADS}"
        )


def _follow(service: str, ranking: rankings.Ranking, since: int) -> int:
    """Rank again whatever changed since then, and remember how far this got."""
    now, total_ids = _clock(), _total_ids(ranking)
    changed = rankings.changed_since(service, ranking, total_ids, since - rankings.OVERLAP_US)
    count = rankings.rescore(service, ranking, total_ids, changed, _clock)
    _set_state(f"ranked:{ranking.id}", str(now))
    return count


def follow_rankings(owner: str) -> int:
    """One pass over every ready ranking. Many likes at once cost one new rank."""
    declared, state = _load(force=True)
    count = 0
    for service, indexes in declared.items():
        for ranking in indexes.values():
            key = _state_key(service, ranking)
            if not isinstance(ranking, rankings.Ranking) or state.get(key) != "ready" or not _claim(key, owner):
                continue
            began = time.perf_counter()
            done = _follow(service, ranking, int(state.get(f"ranked:{ranking.id}") or 0))
            if done:
                log.info("[indexes] ranked %d document(s) again in %.0f ms", done, (time.perf_counter() - began) * 1000)
            count += done
    return count


def run_once(owner: str) -> None:
    """One pass of the worker: missing builds, then removals, then the sweep."""
    declared, state = _load(force=True)
    jobs = [("memberships", None, [])] if state.get("memberships") != "ready" else []
    if state.get("event_totals") != "ready":
        jobs.append(("event_totals", None, []))
    if state.get("group_sizes") != "ready":
        jobs.append(("group_sizes", None, []))
    if state.get("builtin") != "ready":
        jobs.append(("builtin", None, list(BUILTIN.values())))
    jobs += [
        (_state_key(service, index), service, [index])
        for service, indexes in declared.items()
        for index in indexes.values()
        if state.get(_state_key(service, index)) != "ready"
    ]
    for key, service, indexes in jobs:
        if service:
            age = _rows(
                f"SELECT dateDiff('second', max(updated_at), now64(6)) FROM index_declarations "
                f"WHERE service = {q(service)} AND name = {q(indexes[0].name)}"
            )[0][0]
            if age < BUILD_DELAY_S:
                continue
        if not _claim(key, owner):
            continue
        began = time.monotonic()
        log.info("[indexes] build started: %s", key)
        if key == "memberships":
            _build_memberships()
        elif key == "event_totals":
            _build_event_totals(lambda: _set_state("lease:event_totals", owner))
        elif key == "group_sizes":
            _set_state("group_sizes_at", str(_clock()))
            _build_group_sizes(lambda: _set_state("lease:group_sizes", owner))
        elif service and isinstance(indexes[0], Index) and indexes[0].text:
            if not ready():
                continue  # it starts from the built-in entries
            build_texts(indexes[0], service, lambda key=key: _set_state(f"lease:{key}", owner))
        elif isinstance(indexes[0], rankings.Ranking):
            ranking = indexes[0]
            if not all(ready(_state_key(i.service, for_service(i.service)[i.index])) for i in ranking.inputs):
                continue  # its totals come first
            started = rankings.build(
                service, ranking, _total_ids(ranking), _clock, lambda key=key: _set_state(f"lease:{key}", owner)
            )
            _set_state(f"ranked:{ranking.id}", str(started))
            _follow(service, ranking, started)
        else:
            build(indexes, service, heartbeat=lambda key=key: _set_state(f"lease:{key}", owner))
        if service and _load(force=True)[0].get(service, {}).get(indexes[0].name) != indexes[0]:
            continue  # removed while building
        _set_state(key, "ready")
        log.info("[indexes] build finished: %s in %.1f s", key, time.monotonic() - began)
        _load(force=True)
    for key, value in state.items():
        if key.startswith("index:") and value == "removed" and _claim(key, owner):
            _, service, index_id = key.split(":", 2)
            if index_id in {i.id for i in declared.get(service, {}).values()}:
                continue
            for table in ("index_entries", "index_entries_by_doc", "index_totals", "index_texts", *rankings.TABLES):
                ch.client.command(f"DELETE FROM {table} WHERE service = {q(service)} AND idx = {q(index_id)}")
            _set_state(key, "cleared")
    last = int(state.get("swept") or 0)
    now = _clock()
    if state.get("builtin") == "ready" and now - last > SWEEP_EVERY_S * 1_000_000 and _claim("sweep", owner):
        count = sweep((last or now) - SWEEP_OVERLAP_S * 1_000_000)
        _set_state("swept", str(now))
        log.info("[indexes] sweep refreshed %d document(s)", count)


_worker_started = False


def start_worker() -> None:
    global _worker_started
    with _lock:
        if _worker_started or not settings.INDEX_WORKER_ENABLED:
            return
        _worker_started = True
    owner = uuid4().hex

    def loop():
        while True:
            try:
                if _enabled or ensure_schema():
                    run_once(owner)
                    follow_rankings(owner)
                    follow_group_sizes(owner)
            except Exception as e:
                log.error("[indexes] worker pass failed: %s: %s", type(e).__name__, str(e)[:300])
                time.sleep(55)
            time.sleep(5)

    threading.Thread(target=loop, daemon=True, name="web10-indexes").start()


# ---------------------------------------------------------------------------
# Reading
# ---------------------------------------------------------------------------


def lookup(service: str, table: str) -> tuple[Index | rankings.Ranking, bool]:
    """The index behind ``service.table`` and whether the totals were asked for."""
    if not _enabled:
        raise IndexRefused(409, "indexes are not ready on this node")
    totals = table.endswith("_totals")
    name = table.removesuffix("_totals")
    index = for_service(service).get(name)
    if index is None or (totals and not getattr(index, "totals", False)):
        names = ", ".join(for_service(service))
        raise IndexRefused(404, f"no index table '{service}.{table}'; {service} has: {names}")
    if not ready(_state_key(service, index)):
        raise IndexRefused(409, f"index '{service}.{name}' is still building")
    return index, totals


def cutoff(service: str, index: Index, groups: list[str], tag: str, enough: int) -> int | None:
    """A ``newest_first`` that at least ``enough`` stored rows of one group reach, old versions
    included. None when that would not save a read. It bounds a page and decides nothing."""
    if len(groups) != 1:
        return None
    rows = _rows(
        f"SELECT max(rank), count() FROM (SELECT rank FROM index_entries WHERE service = {q(service)} AND idx = {q(index.id)} "
        f"AND group_id = {q(groups[0])} AND k1 = {q(tag)} AND k2 = '' AND deleted = 0 ORDER BY rank LIMIT {int(enough)})"
    )
    return rows[0][0] if rows and rows[0][1] == enough else None


def table_sql(service: str, index: Index | rankings.Ranking, totals: bool, groups: list[str], reader: str) -> str:
    """The rows of one index table this reader may see. The query engine's boundary."""
    from app.v3.services.safe_query import visibility_filters

    visible = visibility_filters(q(reader), "author_key", "group_id", "doc_id")
    if isinstance(index, rankings.Ranking):
        return rankings.table_sql(service, index, groups, visible)
    if index.text:
        return (
            "SELECT doc_id, author_key, group_id, fromUnixTimestamp64Milli(-newest_first) AS created_at, newest_first, "
            f"tags, text FROM index_texts FINAL WHERE service = {q(service)} AND idx = {q(index.id)} AND "
            + (f"group_id IN ({', '.join(q(g) for g in groups)})" if groups else "1 = 0")
            + f" AND {visible}"
        )
    keys = [
        f"toFloat64OrZero({column}) AS {name}" if kind == "number" else f"{column} AS {name}"
        for (name, kind), column in zip(index.by, ("k1", "k2"), strict=False)
        if totals or name != "author_key"
    ]
    scope = f"service = {q(service)} AND idx = {q(index.id)} AND " + (
        f"group_id IN ({', '.join(q(g) for g in groups)})" if groups else "1 = 0"
    )
    if index in (NEWEST, TAGGED):
        # The unused key columns are empty. Saying so lets a time range skip within the group.
        scope += " AND k2 = ''" + (" AND k1 = ''" if index is NEWEST else "")
    if totals:
        columns = ", ".join(["group_id", *keys, "n", *(["total"] if index.sum else [])])
        return f"SELECT {columns} FROM index_totals FINAL WHERE {scope} AND n > 0"
    extra = [*keys, *(["tags"] if index is NEWEST else []), *(["num AS value"] if index.sum else [])]
    columns = ", ".join(["doc_id", "author_key", "group_id", "created_at", "rank AS newest_first", *extra])
    return f"SELECT {columns} FROM index_entries FINAL WHERE {scope} AND {visible}"
