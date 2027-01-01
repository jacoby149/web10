"""Rebuild ``documents`` and ``doc_groups`` with smaller read blocks, on a live node.

ClickHouse reads a table in blocks of rows, and their size is fixed when the table is
made. Nodes from before 6.107.0 have 8,192, so fetching one post reads thousands of
others. An operator runs this once, in the API container, and the node keeps serving:

    python -m app.v3.services.table_blocks            report only
    python -m app.v3.services.table_blocks --apply    copy, check and swap
    python -m app.v3.services.table_blocks --undo     go back, keeping newer writes
    python -m app.v3.services.table_blocks --finish   delete the old copy

A view copies every new write into the other table, before and after the swap, so both
stay complete until ``--finish``. Do not deploy between ``--apply`` and ``--finish``: a
new column would be missing from the view.
"""

import argparse
import logging
import time

from app.v3.services import clickhouse as ch
from app.v3.services.safe_query import quote_sql_string as q

log = logging.getLogger("web10-table-blocks")

ROWS_PER_BLOCK = 256
TABLES = {"documents": ("author_key", "doc_id"), "doc_groups": ("doc_id", "group_id")}
SLICE_ROWS, THREADS, ATTEMPTS = 2_000_000, 4, 6
# A write that began before the view existed has finished by then.
SETTLE_S = 15
LONG = f"max_threads = {THREADS}, max_execution_time = 0"


class Refused(Exception):
    """Nothing was swapped."""


def _rows(sql: str) -> list[tuple]:
    return list(ch.client.query(sql).result_rows)


def _other(table: str) -> str:
    # Starts with "_", which no service name can, so no app query can name it.
    return f"_{table}_other"


def _mirror(table: str) -> str:
    return f"_{table}_mirror"


def _exists(name: str) -> bool:
    return bool(_rows(f"SELECT 1 FROM system.tables WHERE database = currentDatabase() AND name = {q(name)}"))


def block_rows(table: str) -> int:
    found = _rows(
        "SELECT toUInt64OrZero(extract(engine_full, 'index_granularity = ([0-9]+)')), engine, sorting_key "
        f"FROM system.tables WHERE database = currentDatabase() AND name = {q(table)}"
    )
    if not found or found[0][1] != "ReplacingMergeTree" or found[0][2] != ", ".join(TABLES[table]):
        raise Refused(f"{table} is missing or not laid out as expected")
    return int(found[0][0])


def status(table: str) -> str:
    """``old``, ``copying`` (not swapped), ``swapped`` (old copy still kept) or ``done``."""
    small, other = block_rows(table) == ROWS_PER_BLOCK, _exists(_other(table))
    return ("swapped" if other else "done") if small else ("copying" if other else "old")


def _slices(table: str) -> list[str]:
    """Key ranges that cover everything, each about SLICE_ROWS long."""
    keys = TABLES[table]
    marks = _rows(
        f"SELECT {', '.join(keys)} FROM mergeTreeIndex(currentDatabase(), {q(table)}) ORDER BY {', '.join(keys)}"
    )
    step = max(1, SLICE_ROWS // block_rows(table))
    edges = list(dict.fromkeys(marks[step::step]))
    key = f"({', '.join(keys)})"
    bounds = [f"({', '.join(map(q, edge))})" for edge in edges]
    return [
        " AND ".join([*([f"{key} > {low}"] if low else []), *([f"{key} <= {high}"] if high else [])]) or "1 = 1"
        for low, high in zip([None, *bounds], [*bounds, None])
    ]


def _copy(table: str, source: str, target: str, piece: str) -> None:
    """The current row of every key. A deletion wins a tie, as it does for readers."""
    keys = ", ".join(TABLES[table])
    ch.client.command(
        f"INSERT INTO {target} SELECT * FROM {source} WHERE {piece} "
        f"ORDER BY {keys}, updated_at DESC, deleted DESC, cityHash64(*) DESC LIMIT 1 BY {keys} SETTINGS {LONG}"
    )


def _fingerprint(table: str, name: str, piece: str) -> tuple:
    keys = ", ".join(TABLES[table])
    return _rows(
        f"SELECT count(), sum(cityHash64({keys}, top)) FROM (SELECT {keys}, max((updated_at, deleted, cityHash64(*))) AS top "
        f"FROM {name} WHERE {piece} GROUP BY {keys}) SETTINGS {LONG}"
    )[0]


def _agree(table: str, source: str, target: str) -> int:
    """Compare every current row, and copy again any range that differs."""
    repaired = 0
    for piece in _slices(table):
        for attempt in range(ATTEMPTS):
            if _fingerprint(table, source, piece) == _fingerprint(table, target, piece):
                break
            # A write between the two reads also looks like a difference.
            time.sleep(attempt)
            if _fingerprint(table, source, piece) == _fingerprint(table, target, piece):
                break
            _copy(table, source, target, piece)
            repaired += 1
        else:
            raise Refused(f"{source} and {target} still differ after {ATTEMPTS} tries")
    return repaired


def _check_room(table: str) -> None:
    (kind,), *_ = _rows("SELECT engine FROM system.databases WHERE name = currentDatabase()")
    if kind != "Atomic":
        raise Refused(f"the database is {kind}; swapping two tables at once needs Atomic")
    size, free = _rows(
        "SELECT (SELECT sum(bytes_on_disk) FROM system.parts WHERE active AND database = currentDatabase() "
        f"AND table = {q(table)}), (SELECT min(unreserved_space) FROM system.disks)"
    )[0]
    if free < 3 * size:
        raise Refused(f"{table} needs {3 * size / 1e9:.1f} GB free and has {free / 1e9:.1f} GB")
    if _rows(
        f"SELECT 1 FROM system.mutations WHERE database = currentDatabase() AND table = {q(table)} AND NOT is_done"
    ):
        raise Refused(f"{table} is still being changed by an earlier ALTER")


def _drop(table: str) -> None:
    """The view goes first, or a write would fail for want of its table."""
    ch.client.command(f"DROP VIEW IF EXISTS {_mirror(table)} SYNC")
    time.sleep(SETTLE_S)
    ch.client.command(f"DROP TABLE IF EXISTS {_other(table)} SYNC SETTINGS max_table_size_to_drop = 0")


def apply(table: str) -> None:
    state = status(table)
    if state == "swapped" and _exists(_mirror(table)):  # perhaps stopped before its last check
        _agree(table, _other(table), table)
    if state in ("done", "swapped"):
        return
    _check_room(table)
    other, mirror = _other(table), _mirror(table)
    if state == "copying":
        log.info("[blocks] %s: starting an interrupted copy again", table)
        _drop(table)
    ch.client.command(
        f"CREATE TABLE {other} AS {table} ENGINE = ReplacingMergeTree(updated_at) ORDER BY ({', '.join(TABLES[table])}) "
        f"SETTINGS index_granularity = {ROWS_PER_BLOCK}"
    )
    ch.client.command(f"CREATE MATERIALIZED VIEW {mirror} TO {other} AS SELECT * FROM {table}")
    time.sleep(SETTLE_S)
    slices = _slices(table)
    for n, piece in enumerate(slices, 1):
        _copy(table, table, other, piece)
        log.info("[blocks] %s: copied %d of %d", table, n, len(slices))
    log.info("[blocks] %s: %d range(s) copied again", table, _agree(table, table, other))
    ch.client.command(f"EXCHANGE TABLES {table} AND {other}")
    # A write that was under way during the swap may have reached only the old table.
    time.sleep(SETTLE_S)
    log.info("[blocks] %s: swapped, %d range(s) copied again", table, _agree(table, other, table))


def undo(table: str) -> None:
    state, other = status(table), _other(table)
    if state == "copying":
        _drop(table)
    elif state == "swapped":
        if not _exists(_mirror(table)):
            raise Refused(f"the old copy of {table} no longer gets new writes; use --finish")
        _agree(table, table, other)
        ch.client.command(f"EXCHANGE TABLES {table} AND {other}")
        time.sleep(SETTLE_S)
        _agree(table, other, table)
        _drop(table)
    log.info("[blocks] %s: was %s, now %s", table, state, status(table))


def finish(table: str) -> None:
    if status(table) != "swapped":
        log.info("[blocks] %s: nothing to delete (%s)", table, status(table))
        return
    if _exists(_mirror(table)):  # without it an earlier --finish has checked already
        _agree(table, _other(table), table)
    _drop(table)


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    group = parser.add_mutually_exclusive_group()
    for name in ("apply", "undo", "finish"):
        group.add_argument(f"--{name}", action="store_true")
    args = parser.parse_args()
    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(message)s")
    step = apply if args.apply else undo if args.undo else finish if args.finish else None
    for table in TABLES:
        try:
            if step:
                step(table)
            log.info("[blocks] %s: %s, %d-row blocks", table, status(table), block_rows(table))
        except Refused as error:
            raise SystemExit(f"[blocks] stopped: {error}") from None


if __name__ == "__main__":
    main()
