"""Rankings: documents kept sorted by a formula the app wrote.

The app declares numbers to read, a formula over them and the knob settings it
offers. This module stores and sorts; it has no idea what any of it means.
Contract: knowledge-base/web10-v3/rankings.md. Everything here can be rebuilt.
"""

import json
import logging
import math
import re
from dataclasses import dataclass, field

from sqlglot import exp, parse_one
from sqlglot.errors import SqlglotError

from app.v3.services import clickhouse as ch
from app.v3.services.safe_query import quote_sql_string as q

log = logging.getLogger("web10-indexes")

MAX_SETTINGS, MAX_SETTINGS_PER_NODE = 1024, 4096
MAX_INPUTS, MAX_KNOBS, MAX_GROUPS, MAX_SCORE_CHARS = 8, 8, 32, 2000
# Look back past the last pass: a change is stamped shortly before it can be read.
OVERLAP_US = 30_000_000
BATCH_DOCUMENTS, BUILD_SLICE_DOCUMENTS = 200, 200_000
_SCALE = 1_000_000_000
_LIMIT = "toFloat64(9000000000)"

_NAME = re.compile(r"[a-z][a-z0-9_]{0,31}")
_FIXED = {"posted"}
_COLUMNS = {"doc_id", "author_key", "group_id", "created_at", "newest_first", "rank", "knobs"}
_BINARY = {
    exp.Add: "+", exp.Sub: "-", exp.Mul: "*", exp.Div: "/", exp.GT: ">", exp.GTE: ">=", exp.LT: "<",
    exp.LTE: "<=", exp.EQ: "=", exp.And: "AND", exp.Or: "OR",
}  # fmt: skip

SCHEMA = (
    # One small row per document, group and knob setting. Best first.
    "CREATE TABLE IF NOT EXISTS index_ranks (service LowCardinality(String), idx LowCardinality(String), "
    "group_id LowCardinality(String), knobs LowCardinality(String), rank Int64, newest_first Int64, "
    "author_key String, doc_id String, version UInt64, deleted UInt8) "
    "ENGINE = ReplacingMergeTree(version, deleted) "
    "ORDER BY (service, idx, group_id, knobs, rank, newest_first, author_key, doc_id) SETTINGS index_granularity = 1024",
    # The numbers each document was last ranked with, so its old rows can be found.
    "CREATE TABLE IF NOT EXISTS index_rank_states (service LowCardinality(String), idx LowCardinality(String), "
    "doc_id String, group_id LowCardinality(String), author_key String, newest_first Int64, inputs Array(Float64), "
    "ranked UInt8, version UInt64, deleted UInt8) ENGINE = ReplacingMergeTree(version, deleted) "
    "ORDER BY (service, idx, doc_id, group_id, author_key, newest_first, inputs)",
)
TABLES = ("index_ranks", "index_rank_states")


class BadRanking(Exception):
    """The declaration cannot be accepted. The message is for the app's developer."""


@dataclass(frozen=True)
class Input:
    name: str
    service: str
    index: str
    where: str | None
    value: str  # "n" | "total"


@dataclass(frozen=True)
class Ranking:
    name: str
    spec: dict = field(hash=False)
    inputs: tuple[Input, ...]
    knobs: tuple[str, ...]
    settings: tuple[tuple[float, ...], ...]
    groups: tuple[str, ...]
    without: tuple[str, ...]
    score: str  # ClickHouse SQL over i[n], k[n] and posted
    id: str = ""

    @property
    def summary(self) -> dict:
        """What anyone may see. The groups stay out: their names can be private."""
        return {"knobs": list(self.knobs), "settings": len(self.settings)}

    def key(self, values: tuple[float, ...]) -> str:
        return knobs_key(dict(zip(self.knobs, values, strict=True)))


def _number(value: float):
    return int(value) if float(value).is_integer() else float(value)


def knobs_key(setting: dict) -> str:
    """The one spelling of a setting. The library writes the same text."""
    return json.dumps({k: _number(v) for k, v in setting.items()}, sort_keys=True, separators=(",", ":"))


def _strings(value, what: str, most: int) -> tuple[str, ...]:
    if not isinstance(value, list) or len(value) > most or any(not isinstance(v, str) or not v for v in value):
        raise BadRanking(f"'{what}' is a list of at most {most} names")
    return tuple(dict.fromkeys(value))


def parse(name: str, spec: dict) -> Ranking:
    if set(spec) - {"score", "inputs", "settings", "groups", "without"}:
        raise BadRanking("a ranking takes 'score', 'inputs', 'settings', 'groups' and 'without'")
    groups = _strings(spec.get("groups"), "groups", MAX_GROUPS)
    if not groups:
        raise BadRanking("'groups' names at least one group to rank")
    without = _strings(spec.get("without", []), "without", 16)
    raw_inputs, raw_settings = spec.get("inputs", {}), spec.get("settings")
    if not isinstance(raw_inputs, dict) or len(raw_inputs) > MAX_INPUTS:
        raise BadRanking(f"'inputs' names at most {MAX_INPUTS} totals")
    inputs = []
    for key, item in raw_inputs.items():
        if (
            not isinstance(item, dict)
            or set(item) - {"total", "where", "value"}
            or not isinstance(item.get("total"), str)
        ):
            raise BadRanking("an input is {total: 'service.index', where?: text, value?: 'n' | 'total'}")
        service, _, index = item["total"].partition(".")
        where, value = item.get("where"), item.get("value", "n")
        if not service or not index or value not in ("n", "total") or not (where is None or isinstance(where, str)):
            raise BadRanking("an input is {total: 'service.index', where?: text, value?: 'n' | 'total'}")
        inputs.append(Input(key, service, index, where, value))
    if not isinstance(raw_settings, list) or not raw_settings:
        raise BadRanking("'settings' lists the knob settings to keep sorted")
    if len(raw_settings) > MAX_SETTINGS:
        raise BadRanking(f"{len(raw_settings)} knob settings asked for; the limit is {MAX_SETTINGS}")
    if not all(isinstance(s, dict) and s.keys() == raw_settings[0].keys() for s in raw_settings):
        raise BadRanking("every setting names the same knobs")
    knobs = tuple(sorted(raw_settings[0]))
    if len(knobs) > MAX_KNOBS:
        raise BadRanking(f"at most {MAX_KNOBS} knobs")
    names = [i.name for i in inputs] + list(knobs)
    if len(set(names)) != len(names) or any(not _NAME.fullmatch(n) or n in _FIXED | _COLUMNS for n in names):
        raise BadRanking("inputs and knobs need different names in lower case letters, digits and _")
    settings = []
    for setting in raw_settings:
        for value in setting.values():
            if (
                isinstance(value, bool)
                or not isinstance(value, int | float)
                or not math.isfinite(value)
                or abs(value) > 1e6
            ):
                raise BadRanking("a knob value is a number")
        settings.append(tuple(float(setting[k]) for k in knobs))
    if len(set(settings)) != len(settings):
        raise BadRanking("a setting is listed twice")
    columns = {"posted": "posted", **{i.name: f"i[{n}]" for n, i in enumerate(inputs, 1)}}
    columns |= {k: f"k[{n}]" for n, k in enumerate(knobs, 1)}
    return Ranking(
        name, spec, tuple(inputs), knobs, tuple(settings), groups, without, _score(spec.get("score"), columns)
    )


def _score(text, columns: dict[str, str]) -> str:
    if not isinstance(text, str) or not 0 < len(text) <= MAX_SCORE_CHARS:
        raise BadRanking(f"'score' is a formula of at most {MAX_SCORE_CHARS} characters")
    try:
        return _render(parse_one(text, dialect="clickhouse"), columns)
    except (SqlglotError, RecursionError) as error:
        raise BadRanking("'score' could not be read") from error


def _render(node, columns: dict[str, str]) -> str:
    """Write the formula again from the few things allowed in it. Nothing the caller
    typed reaches the database, and nothing here can read the current time."""

    def sub(value):
        return _render(value, columns)

    kind = type(node)
    if kind is exp.Paren:
        return sub(node.this)
    if kind is exp.Neg:
        return f"(-{sub(node.this)})"
    if kind is exp.Literal and not node.is_string:
        value = float(node.this)
        if math.isfinite(value):
            return f"toFloat64({value!r})"
    if kind is exp.Column and not node.table and node.name in columns:
        return columns[node.name]
    if kind in _BINARY:
        return f"({sub(node.this)} {_BINARY[kind]} {sub(node.expression)})"
    if kind in (exp.Ln, exp.Exp, exp.Sqrt, exp.Abs):
        return f"{kind.__name__.lower()}({sub(node.this)})"
    if kind is exp.Pow:
        return f"pow({sub(node.this)}, {sub(node.expression)})"
    if kind in (exp.Greatest, exp.Least) and len(node.expressions) == 1:
        return f"{kind.__name__.lower()}({sub(node.this)}, {sub(node.expressions[0])})"
    if kind is exp.If and node.args.get("false"):
        return f"if({sub(node.this)}, {sub(node.args['true'])}, {sub(node.args['false'])})"
    raise BadRanking(
        f"'score' cannot use '{str(node)[:60]}'. It takes your inputs and knobs, 'posted' (days since 1970), "
        "numbers, + - * /, comparisons, and ln, exp, pow, sqrt, abs, greatest, least and if"
    )


# ---------------------------------------------------------------------------
# Writing
# ---------------------------------------------------------------------------


def _rows(sql: str) -> list[tuple]:
    return list(ch.client.query(sql).result_rows)


def _list(values) -> str:
    return ", ".join(q(v) for v in values)


def _mine(service: str, ranking: Ranking) -> str:
    return f"service = {q(service)} AND idx = {q(ranking.id)}"


def _current_sql(
    service: str, ranking: Ranking, total_ids: list[tuple[str, str]], entries: str, documents: str, only: str
) -> str:
    """What each document should be ranked with now: (doc_id, group_id, author_key,
    newest_first, inputs). ``only`` narrows ``entries`` the way that table is sorted."""
    groups = _list(ranking.groups)
    joins, inputs = "", []
    for n, (item, (total_service, idx)) in enumerate(zip(ranking.inputs, total_ids, strict=True)):
        where = f" AND k2 = {q(item.where)}" if item.where is not None else ""
        joins += (
            f" LEFT JOIN (SELECT k1, group_id, sum({item.value}) AS v FROM index_totals FINAL WHERE service = "
            f"{q(total_service)} AND idx = {q(idx)} AND group_id IN ({groups}){where} AND k1 IN ({documents}) "
            f"GROUP BY k1, group_id) t{n} ON t{n}.k1 = e.doc_id AND t{n}.group_id = e.group_id"
        )
        inputs.append(f"toFloat64(t{n}.v)")
    tags = f" AND NOT hasAny(tags, [{_list(ranking.without)}])" if ranking.without else ""
    return (
        "SELECT e.doc_id AS doc_id, e.group_id AS group_id, e.author_key AS author_key, e.newest_first AS newest_first, "
        f"CAST([{', '.join(inputs)}], 'Array(Float64)') AS inputs FROM (SELECT doc_id, group_id, author_key, "
        f"rank AS newest_first FROM {entries} FINAL WHERE service = {q(service)} AND idx = 'newest' "
        f"AND group_id IN ({groups}){tags} AND {only}) e{joins}"
    )


def _ranks_sql(service: str, ranking: Ranking, states: str, settle: bool = False) -> str:
    """Rank rows for ``states`` rows of (doc_id, group_id, author_key, newest_first,
    inputs, version, deleted), one for each setting. ``settle`` is for a mix of old and
    new states: when both give the same score they are one row, and it stays."""
    deleted, settled = "deleted", ""
    if settle:
        deleted, settled = "min(deleted)", " GROUP BY group_id, knobs, r, newest_first, author_key, doc_id, version"
    settings = ", ".join(
        f"({q(ranking.key(values))}, CAST([{', '.join(map(repr, values))}], 'Array(Float64)'))"
        for values in ranking.settings
    )
    return (
        "INSERT INTO index_ranks (service, idx, group_id, knobs, rank, newest_first, author_key, doc_id, version, "
        f"deleted) SELECT {q(service)}, {q(ranking.id)}, group_id, knobs, "
        f"r, newest_first, author_key, doc_id, version, {deleted} FROM (SELECT *, -toInt64(round(if(isFinite(s), greatest(-{_LIMIT}, least({_LIMIT}, s)), -{_LIMIT}) * {_SCALE})) AS r "
        "FROM (SELECT *, x.1 AS knobs, x.2 AS k, inputs AS i, "
        f"-newest_first / 86400000 AS posted, {ranking.score} AS s FROM (SELECT *, arrayJoin([{settings}]) AS x "
        f"FROM ({states})))){settled}"
    )


def _states_literal(rows: list[tuple], version: int) -> str:
    items = ", ".join(
        f"({q(doc)}, {q(group)}, {q(author)}, toInt64({int(newest)}), "
        f"CAST([{', '.join(repr(float(v)) for v in inputs)}], 'Array(Float64)'), toUInt8({int(gone)}))"
        for (doc, group, author, newest, inputs), gone in rows
    )
    return (
        "SELECT x.1 AS doc_id, x.2 AS group_id, x.3 AS author_key, x.4 AS newest_first, x.5 AS inputs, "
        f"toUInt64({version}) AS version, x.6 AS deleted FROM (SELECT arrayJoin([{items}]) AS x)"
    )


def _save_states(service: str, ranking: Ranking, rows: list[tuple], version: int, ranked: int) -> None:
    ch.client.command(
        "INSERT INTO index_rank_states (service, idx, doc_id, group_id, author_key, newest_first, inputs, ranked, "
        f"version, deleted) SELECT {q(service)}, {q(ranking.id)}, doc_id, group_id, author_key, newest_first, inputs, "
        f"{ranked}, version, deleted FROM ({_states_literal(rows, version)})"
    )


def rescore(service: str, ranking: Ranking, total_ids, changed: dict[str, set[str]], clock) -> int:
    """Rank these documents (with any authors already known) again if their numbers changed. A crash at any step leaves
    states that are not marked ranked, so the next pass finishes the job."""
    count, documents = 0, sorted(changed)
    for at in range(0, len(documents), BATCH_DOCUMENTS):
        batch = documents[at : at + BATCH_DOCUMENTS]
        ids = _list(batch)
        have: dict[tuple, int] = {}
        pairs = {(author, doc) for doc in batch for author in changed[doc]}
        for *row, inputs, ranked in _rows(
            "SELECT doc_id, group_id, author_key, newest_first, inputs, ranked FROM index_rank_states FINAL "
            f"WHERE {_mine(service, ranking)} AND doc_id IN ({ids})"
        ):
            have[(*row, tuple(inputs))] = ranked
            pairs.add((row[2], row[0]))
        if not pairs:
            continue  # counted, but not a document of this ranking
        # Reads after this clock see every write a lower version could have seen.
        version = clock()
        want = {
            (*row, tuple(inputs))
            for *row, inputs in _rows(
                _current_sql(
                    service,
                    ranking,
                    total_ids,
                    "index_entries_by_doc",
                    ids,
                    "(author_key, doc_id) IN (" + ", ".join(f"({q(a)}, {q(d)})" for a, d in sorted(pairs)) + ")",
                )
            )  # fmt: skip
        }
        if want == {state for state, ranked in have.items() if ranked} and len(have) == len(want):
            continue
        fresh = [state for state in want if not have.get(state)]
        gone = [state for state in have if state not in want]
        if fresh:
            _save_states(service, ranking, [(s, False) for s in fresh], version, ranked=0)
        touched = [(s, False) for s in fresh] + [(s, True) for s in gone]
        ch.client.command(_ranks_sql(service, ranking, _states_literal(touched, version), settle=True))
        _save_states(service, ranking, touched, version + 1, ranked=1)
        count += len({s[0] for s in fresh + gone})
    return count


def build(service: str, ranking: Ranking, total_ids, clock, heartbeat) -> int:
    """Rank everything that exists. Returns the clock from before it started."""
    started = clock()
    for table in TABLES:
        if _rows(f"SELECT count() FROM {table} WHERE {_mine(service, ranking)}")[0][0]:
            ch.client.command(f"DELETE FROM {table} WHERE {_mine(service, ranking)}")
    source = f"service = {q(service)} AND idx = 'newest' AND group_id IN ({_list(ranking.groups)})"
    slices = _rows(f"SELECT count() FROM index_entries WHERE {source}")[0][0] // BUILD_SLICE_DOCUMENTS + 1
    for n in range(slices):
        heartbeat()
        version = clock()
        slice_only = f"cityHash64(doc_id) % {slices} = {n}"
        documents = f"SELECT doc_id FROM index_entries WHERE {source} AND {slice_only}"
        ch.client.command(
            "INSERT INTO index_rank_states (service, idx, doc_id, group_id, author_key, newest_first, inputs, ranked, "
            f"version, deleted) SELECT {q(service)}, {q(ranking.id)}, doc_id, group_id, author_key, newest_first, inputs, "
            f"1, {version}, 0 FROM ({_current_sql(service, ranking, total_ids, 'index_entries', documents, slice_only)}) "
            "SETTINGS max_threads = 4"
        )
        # From the saved numbers, never from a second read of the originals.
        ch.client.command(
            _ranks_sql(
                service, ranking,
                "SELECT doc_id, group_id, author_key, newest_first, inputs, version, deleted FROM index_rank_states "
                f"WHERE {_mine(service, ranking)} AND version = {version}",
            )
            + " SETTINGS max_threads = 4"
        )  # fmt: skip
    return started


def changed_since(service: str, ranking: Ranking, total_ids, since: int) -> dict[str, set[str]]:
    """Documents written, moved or counted since then (microseconds), with the authors
    this knows. A count names no author; the saved state does."""
    groups, since = _list(ranking.groups), int(since)
    parts = [
        f"SELECT doc_id, author_key FROM index_entries_by_doc WHERE service = {q(service)} AND idx = 'newest' AND group_id IN "
        f"({groups}) AND (author_key, doc_id) IN (SELECT author_key, doc_id FROM index_stamps WHERE version >= {since})"
    ]
    for total_service, idx in dict.fromkeys(total_ids):
        parts.append(
            f"SELECT k1 AS doc_id, '' AS author_key FROM index_totals WHERE service = {q(total_service)} AND idx = {q(idx)} "
            f"AND group_id IN ({groups}) AND version >= {since}"
        )
    found: dict[str, set[str]] = {}
    for doc, author in _rows(f"SELECT DISTINCT doc_id, author_key FROM ({' UNION ALL '.join(parts)})"):
        found.setdefault(doc, set()).update([author] if author else [])
    return found


def table_sql(service: str, ranking: Ranking, groups: list[str], visible: str) -> str:
    """The rows this reader may see. ``visible`` is the block, hide and ban rules."""
    mine = [g for g in ranking.groups if g in set(groups)]
    scope = f"group_id = {q(mine[0])}" if len(mine) == 1 else f"group_id IN ({_list(mine)})" if mine else "1 = 0"
    return (
        "SELECT doc_id, author_key, group_id, fromUnixTimestamp64Milli(-newest_first) AS created_at, newest_first, "
        f"knobs, rank FROM index_ranks FINAL WHERE {_mine(service, ranking)} AND {scope} AND {visible}"
    )
