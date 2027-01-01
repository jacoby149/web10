"""The block rebuild on a real ClickHouse: ``python -m tests.table_blocks_clickhouse``.

People keep posting, editing, deleting, sharing and unsharing during every step. Each
acknowledged write must be there afterwards, and nothing deleted may come back.
"""

import os
import random
import threading
import time
from datetime import UTC, datetime

os.environ.setdefault("INDEX_WORKER_ENABLED", "false")

import app.settings as settings
from app.v3.services import clickhouse as ch
from app.v3.services import table_blocks as blocks
from app.v3.services.safe_query import RAW_TABLES

SEED = 40_000
OLD = "index_granularity = 8192"


def prepare():
    assert settings.CLICKHOUSE_DATABASE.startswith("index_test"), "refusing to run outside a throwaway database"
    for table in ("documents", "doc_groups"):
        assert not blocks._exists(table), "needs an empty database"
    ch.client.command(
        "CREATE TABLE documents (doc_id String, author_key String, collection_name String, body String, "
        "ref_value String DEFAULT '', tags Array(String), created_at DateTime64(3), updated_at DateTime64(3), "
        "deleted UInt8 DEFAULT 0, ad_mode String DEFAULT 'none', ad_target String DEFAULT '', posted_by String DEFAULT '') "
        f"ENGINE = ReplacingMergeTree(updated_at) ORDER BY (author_key, doc_id) SETTINGS {OLD}"
    )
    ch.client.command(
        "CREATE TABLE doc_groups (doc_id String, group_id String, created_at DateTime64(3), updated_at DateTime64(3), "
        f"deleted UInt8 DEFAULT 0) ENGINE = ReplacingMergeTree(updated_at) ORDER BY (doc_id, group_id) SETTINGS {OLD}"
    )
    ch.client.command(
        "INSERT INTO documents (doc_id, author_key, collection_name, body, tags, created_at, updated_at, posted_by) "
        "SELECT concat('seed-', toString(number)), concat('a', toString(number % 97)), 'notes', '{\"n\":0}', ['x'], "
        f"now64(3) - 1000, now64(3) - 1000, 'a' FROM numbers({SEED})"
    )
    ch.client.command(
        "INSERT INTO doc_groups SELECT concat('seed-', toString(number)), 'g', now64(3) - 1000, now64(3) - 1000, 0 "
        f"FROM numbers({SEED})"
    )


def swap_with_ties(table):
    """Links removed in the same millisecond they were made, still unmerged when copied."""
    if table == "doc_groups":
        ch.client.command("SYSTEM STOP MERGES doc_groups")
        at = datetime(2026, 1, 1, tzinfo=UTC)
        for name, order in (("tie-a", (0, 1)), ("tie-b", (1, 0))):
            for deleted in order:
                ch.client.insert("doc_groups", [[name, "g", at, at, deleted]])
    blocks.apply(table)


class Person:
    """One person who writes only their own documents, and remembers what was accepted."""

    def __init__(self, n):
        self.n, self.rng, self.docs, self.shared = n, random.Random(n), {}, {}
        self.stopped, self.error, self.writes = False, None, 0

    def run(self):
        try:
            while not self.stopped:
                self.step()
        except Exception as error:
            self.error = error

    def step(self):
        me, rng = f"person-{self.n}", self.rng
        live = [d for d, body in self.docs.items() if body is not None]
        action = rng.choice(["new", "new", "edit", "delete", "share", "unshare"]) if live else "new"
        doc = rng.choice(live) if live and action != "new" else None
        if action == "new":
            doc = ch.insert_document(me, "notes", {"n": 0}, posted_by=me)["doc_id"]
            self.docs[doc] = 0
            ch.attach_doc_to_groups(doc, ["g"])
            self.shared[doc] = 1
        elif action == "edit":
            time.sleep(0.002)
            ch.update_document(doc, me, "notes", {"n": self.docs[doc] + 1})
            self.docs[doc] += 1
        elif action == "delete":
            time.sleep(0.002)
            ch.delete_document(doc, me, "notes")
            self.docs[doc] = None
        elif action == "share":
            time.sleep(0.002)
            ch.attach_doc_to_groups(doc, ["g"])
            self.shared[doc] = 1
        else:
            ch.detach_doc_from_groups(doc)
            self.shared[doc] = 0
        self.writes += 1


def check(people, label):
    """Read what each person should see, with the product's own rule for the latest row."""
    docs = dict(
        ((a, d), None if gone else ch._parse_json(body)["n"])
        for a, d, body, gone in ch.client.query(
            "SELECT author_key, doc_id, body, deleted FROM documents WHERE startsWith(author_key, 'person-') "
            "ORDER BY updated_at DESC, deleted DESC LIMIT 1 BY author_key, doc_id"
        ).result_rows
    )
    shared = dict(
        ch.client.query(
            "SELECT doc_id, 1 - deleted FROM doc_groups ORDER BY updated_at DESC, deleted DESC LIMIT 1 BY doc_id"
        ).result_rows
    )
    for p in people:
        for doc, n in p.docs.items():
            assert docs[f"person-{p.n}", doc] == n, (label, doc, docs.get((f"person-{p.n}", doc)), n)
            assert shared[doc] == p.shared[doc], (label, "sharing", doc)
    assert len(docs) == sum(len(p.docs) for p in people), label
    assert shared.get("tie-a", 0) == shared.get("tie-b", 0) == 0, (label, "a removed link came back")
    seeds = ch.client.query("SELECT uniqExact(doc_id) FROM documents WHERE startsWith(doc_id, 'seed-')").result_rows
    assert seeds[0][0] == SEED, label
    print(f"[ok] {label}: {len(docs)} documents from {sum(p.writes for p in people)} writes")


PEOPLE = [Person(n) for n in range(8)]


def during(label, step):
    """Run one step while eight people write, then check after the last write lands."""
    threads = [threading.Thread(target=p.run) for p in PEOPLE]
    for p, thread in zip(PEOPLE, threads, strict=True):
        p.stopped = False
        thread.start()
    try:
        time.sleep(0.5)
        for table in blocks.TABLES:
            step(table)
        time.sleep(0.5)
    finally:
        for p, thread in zip(PEOPLE, threads, strict=True):
            p.stopped = True
            thread.join()
    assert not any(p.error for p in PEOPLE), [p.error for p in PEOPLE]
    check(PEOPLE, label)
    for table in blocks.TABLES:
        ch.client.command(f"OPTIMIZE TABLE {table} FINAL")
    check(PEOPLE, f"{label}, after merging")


def main():
    states = lambda: {blocks.status(t) for t in blocks.TABLES}  # noqa: E731
    blocks.SETTLE_S, blocks.SLICE_ROWS = 1, 10_000
    for name in map(blocks._other, blocks.TABLES):
        assert name not in RAW_TABLES and not name[0].isalpha()
    prepare()
    assert states() == {"old"}

    real, calls = blocks._copy, []

    def dies(*args):
        calls.append(args)
        if len(calls) % 3 == 0:
            raise RuntimeError("stopped half way")
        real(*args)

    def interrupted(table):
        blocks._copy = dies
        try:
            blocks.apply(table)
            raise AssertionError("expected to stop half way")
        except RuntimeError:
            assert blocks.status(table) == "copying"
        finally:
            blocks._copy = real

    during("stopped half way", interrupted)
    during("started again and swapped", blocks.apply)
    assert states() == {"swapped"}
    during("undone", blocks.undo)
    assert states() == {"old"}
    during("swapped again, with ties", swap_with_ties)
    assert ch.client.query("SELECT count() FROM doc_groups WHERE startsWith(doc_id, 'tie-')").result_rows[0][0] == 2
    during("checked again after a stop", blocks.apply)
    ch.client.command(f"DROP VIEW {blocks._mirror('documents')} SYNC")
    try:
        blocks.undo("documents")
        raise AssertionError("went back to a copy that lacks new writes")
    except blocks.Refused:
        pass
    during("old copy deleted", blocks.finish)
    assert states() == {"done"}
    for table in blocks.TABLES:
        blocks.apply(table)
        assert not blocks._exists(blocks._other(table)) and not blocks._exists(blocks._mirror(table))

    # A range that was never copied must stop the swap.
    ch.client.command(
        "CREATE TABLE lost AS documents ENGINE = ReplacingMergeTree(updated_at) ORDER BY (author_key, doc_id)"
    )
    blocks._copy = lambda *args: None
    try:
        blocks._agree("documents", "documents", "lost")
        raise AssertionError("missing rows were not noticed")
    except blocks.Refused:
        print("[ok] missing rows are noticed")
    finally:
        blocks._copy = real
        ch.client.command("DROP TABLE lost")


if __name__ == "__main__":
    main()
