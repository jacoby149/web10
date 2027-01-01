"""Rankings against a real ClickHouse: ``python -m tests.rankings_clickhouse``.

Random writes, crashes and two workers at once. After each, every stored list is
compared with an order worked out in Python from the raw documents, using the real
age at several different times. The formula below is a power mean times freshness,
but only this file and the app know that.
"""

import math
import random
import time
from collections import Counter
from types import SimpleNamespace

from fastapi.testclient import TestClient

from app.v3.services import clickhouse as ch
from app.v3.services import indexes, rankings
from tests.indexes_clickhouse import BOARD, CLUB, PEOPLE, PRIVATE, prepare, signed, together

NOTES, MARKS = "notes", "marks"
ROLES = [{"name": "member", "permissions": {s: ["readAll", "create"] for s in (NOTES, MARKS)}}]
SETTINGS = [
    {"l": a, "w": b, "f": f, "c": c}
    for a, b in ((1, 0), (0, 1), (0.6, 0.4), (0.25, 0.75))
    for f in (0, 0.7, 4.4)
    for c in (-1, 0, 1)
] + [{"l": 0, "w": 0, "f": 1, "c": 0}]
SPEC = {
    "groups": [BOARD, PRIVATE],
    "without": ["ad"],
    "inputs": {
        "likes": {"total": "marks.by_note", "where": "like"},
        "weight": {"total": "marks.by_note", "value": "total"},
    },
    "settings": SETTINGS,
    "score": "if(l + w = 0, 0, if(c = 0, l * ln(1 + likes) + w * ln(1 + weight), "
    "ln(l * pow(1 + likes, c) + w * pow(1 + weight, c)) / c)) + f * posted",
}


def live_hotness(likes, weight, posted_ms, now_ms, w, f, c, **rest):
    """The formula the way a person would write it: a power mean, cooled by real age."""
    l_ = rest["l"]
    if l_ + w == 0:
        mean = 1.0
    elif c == 0:
        mean = (1 + likes) ** l_ * (1 + weight) ** w
    else:
        mean = (l_ * (1 + likes) ** c + w * (1 + weight) ** c) ** (1 / c)
    return mean * math.exp(-f * (now_ms - posted_ms) / 86_400_000)


def raw():
    docs, links = {}, {}
    for row in ch.client.query(
        "SELECT author_key, doc_id, collection_name, body, ref_value, tags, updated_at, deleted, "
        f"toUnixTimestamp64Milli(created_at) FROM documents WHERE collection_name IN ('{NOTES}', '{MARKS}')"
    ).result_rows:
        if row[1] not in docs or (row[6], row[7]) >= (docs[row[1]][6], docs[row[1]][7]):
            docs[row[1]] = row
    for doc, group, updated, deleted in ch.client.query(
        "SELECT doc_id, group_id, updated_at, deleted FROM doc_groups"
    ).result_rows:
        if (doc, group) not in links or (updated, deleted) >= links[doc, group]:
            links[doc, group] = (updated, deleted)
    attached = {}
    for (doc, group), (_, removed) in links.items():
        if not removed and doc in docs and not docs[doc][7]:
            attached.setdefault(doc, []).append(group)
    likes, weight = Counter(), Counter()
    for doc, groups in attached.items():
        if docs[doc][2] == MARKS:
            body = ch._parse_json(docs[doc][3])
            for group in groups:
                likes[docs[doc][4], group] += body["type"] == "like"
                weight[docs[doc][4], group] += body["weight"]
    return [
        (group, doc, likes[doc, group], weight[doc, group], docs[doc][8])
        for doc, groups in attached.items()
        if docs[doc][2] == NOTES and "ad" not in docs[doc][5]
        for group in groups
        if group in SPEC["groups"]
    ]


def compare(label):
    ranking = indexes.for_service(NOTES)["hot"]
    stored = {}
    for group, knobs, doc in ch.client.query(
        f"SELECT group_id, knobs, doc_id FROM index_ranks FINAL WHERE idx = '{ranking.id}' "
        "ORDER BY group_id, knobs, rank, newest_first"
    ).result_rows:
        stored.setdefault((group, knobs), []).append(doc)
    facts, checked = raw(), 0
    now = max((f[4] for f in facts), default=0)
    for group in SPEC["groups"]:
        rows = {f[1]: f[2:] for f in facts if f[0] == group}
        for setting in SETTINGS:
            got = stored.pop((group, rankings.knobs_key(setting)), [])
            assert sorted(got) == sorted(rows), (label, group, setting, set(got) ^ set(rows))
            for later in (0, 86_400_000, 30 * 86_400_000):
                heat = [live_hotness(*rows[doc], now + later, **setting) for doc in got]
                # Equal hotness may come in either order.
                assert all(a >= b * (1 - 1e-7) for a, b in zip(heat, heat[1:])), (label, group, setting, later)
                checked += 1
    assert not stored, (label, "rows nobody asked for", list(stored)[:3])
    print(f"[ok] {label}: {checked} orders match the live formula")


class Writer:
    def __init__(self, seed, notes=()):
        self.rng, self.notes, self.marks = random.Random(seed), list(notes), []

    def note(self):
        author = self.rng.choice(PEOPLE)
        doc = ch.insert_document(author, NOTES, {"text": "x"}, "", self.rng.choice([[], [], ["ad"]]), posted_by=author)[
            "doc_id"
        ]
        # Spread over years, so freshness has something to do.
        back = self.rng.choice([0, 1, 3, 40, 3650]) * 86400 + self.rng.randint(0, 80000)
        ch.client.command(
            f"INSERT INTO documents SELECT * REPLACE (created_at - INTERVAL {back} SECOND AS created_at, updated_at + "
            f"INTERVAL 1 MILLISECOND AS updated_at) FROM documents WHERE doc_id = '{doc}'"
        )
        ch.attach_doc_to_groups(doc, self.rng.sample([BOARD, CLUB, PRIVATE], self.rng.randint(1, 3)))
        indexes.refresh(NOTES, author, doc)
        self.notes.append((author, doc))

    def step(self):
        rng = self.rng
        action = rng.choice(["note", "mark", "mark", "mark", "mark", "unmark", "edit", "move", "delete"])
        if action == "note" or not self.notes:
            return self.note()
        author, doc = rng.choice(self.notes)
        if action == "mark":
            who = rng.choice(PEOPLE)
            mark = ch.insert_document(
                who, MARKS, {"type": rng.choice(["like", "like", "dislike"]), "weight": rng.randint(1, 5)}, doc, [],
                posted_by=who,
            )["doc_id"]  # fmt: skip
            ch.attach_doc_to_groups(mark, rng.sample([BOARD, PRIVATE], rng.randint(1, 2)))
            indexes.refresh(MARKS, who, mark)
            self.marks.append((who, mark))
        elif action == "unmark" and self.marks:
            who, mark = self.marks.pop(rng.randrange(len(self.marks)))
            ch.delete_document(mark, who, MARKS)
            ch.detach_doc_from_groups(mark)
            indexes.refresh(MARKS, who, mark)
        elif action == "edit":
            ch.update_document(doc, author, NOTES, {"text": "y"}, "", rng.choice([[], ["ad"]]))
            indexes.refresh(NOTES, author, doc)
        elif action == "move":
            ch.replace_doc_groups(doc, rng.sample([BOARD, CLUB, PRIVATE], rng.randint(0, 3)))
            indexes.refresh(NOTES, author, doc)
        elif action == "delete" and rng.random() < 0.3:
            ch.delete_document(doc, author, NOTES)
            ch.detach_doc_from_groups(doc)
            indexes.refresh(NOTES, author, doc)
            self.notes.remove((author, doc))


def crashes(writer):
    """Stop a pass at each of its writes. The next pass must finish the job."""
    real, stopped = ch.client.command, 0
    for at in range(1, 5):
        [writer.step() for _ in range(8)]
        seen = 0

        def failing(sql, *args, at=at, **kwargs):
            nonlocal seen
            if "INTO index_rank" in sql:
                seen += 1
                if seen == at:
                    raise RuntimeError("crash")
            return real(sql, *args, **kwargs)

        original, ch.client = ch.client, SimpleNamespace(command=failing, query=ch.client.query)
        try:
            indexes.follow_rankings("a")
        except RuntimeError:
            stopped += 1
        ch.client = original
        [writer.step() for _ in range(4)]
        indexes.follow_rankings("a")
        compare(f"after a crash at write {at}")
    assert stopped >= 3, stopped


def questions(client):
    best = {"l": 0.6, "w": 0.4, "f": 0.7, "c": 0}

    def ask(sql, reader=PEOPLE[0], groups=(BOARD, PRIVATE), status=200, **extra):
        answer = client.post("/v3/query", json={"token": signed(reader), "sql": sql, "groups": list(groups), **extra})
        assert answer.status_code == status, (sql, answer.status_code, answer.text[:300])
        return answer.json()

    page = f"SELECT doc_id, author_key, group_id FROM {NOTES}.hot WHERE knobs = '{rankings.knobs_key(best)}' ORDER BY rank LIMIT 5"
    rows = ask(page, groups=[BOARD], prepare={"documents": True})["rows"]
    facts = {f[1]: f[2:] for f in raw() if f[0] == BOARD}
    now = time.time() * 1000
    heat = sorted((live_hotness(*v, now, **best) for v in facts.values()), reverse=True)[:5]
    assert [round(live_hotness(*facts[r["doc_id"]], now, **best) / h, 6) for r, h in zip(rows, heat)] == [1.0] * len(
        heat
    )
    assert all(r["body"]["text"] in "xy" for r in rows)
    # Someone outside the private group sees none of it.
    seen = {r["group_id"] for r in ask(f"SELECT DISTINCT group_id FROM {NOTES}.hot", reader=PEOPLE[4])["rows"]}
    assert seen == {BOARD}, seen
    ask(f"SELECT * FROM {NOTES}.hot", reader=PEOPLE[4], groups=[PRIVATE], status=403)
    ask("SELECT * FROM index_ranks", status=403)
    ask("SELECT * FROM index_rank_states", status=403)
    listed = client.post("/v3/indexes/list", json={"service": NOTES})
    assert PRIVATE not in listed.text and '"settings":37' in listed.text, listed.text[:400]
    author = ask(page, groups=[BOARD])["rows"][0]["author_key"]
    if author != PEOPLE[0]:
        ch.block_user(author, PEOPLE[0])
        assert author not in {r["author_key"] for r in ask(page, groups=[BOARD])["rows"]}
    print("[ok] pages, permissions and blocks")


def main():
    from app.main import app

    prepare()
    for group in (BOARD, CLUB, PRIVATE):
        ch.update_group(group, roles=ROLES)
    assert indexes.ensure_schema()
    indexes.BUILD_DELAY_S = 0
    indexes.declare(MARKS, {"by_note": {"by": ["ref_value", "type"], "sum": "weight"}}, "admin")
    indexes.run_once("a")
    writer = Writer(1)
    [writer.step() for _ in range(80)]
    indexes.declare(NOTES, {"hot": SPEC}, "admin")
    for name, change in (("x", {"score": "now()"}), ("y", {"inputs": {"likes": {"total": "marks.nothing"}}})):
        try:
            indexes.declare(NOTES, {name: {**SPEC, **change}}, "admin")
            raise AssertionError(name)
        except indexes.IndexRefused:
            pass
    during = Writer(2, writer.notes)
    together([lambda: indexes.run_once("a"), lambda: [during.step() for _ in range(30)]])
    indexes.run_once("a")
    indexes.follow_rankings("a")
    compare("built while people were writing")

    during.marks += writer.marks
    for n in range(4):
        [during.step() for _ in range(30)]
        assert indexes.follow_rankings("a") > 0
        compare(f"30 changes, round {n + 1}")
    assert indexes.follow_rankings("a") == 0, "nothing changed, so nothing is ranked again"

    crashes(during)

    # Two workers that both believe they hold the job, while people write.
    claim, indexes._claim = indexes._claim, lambda *_: True
    crowd = [Writer(seed, during.notes) for seed in range(10, 14)]
    together(
        [lambda w=w: [w.step() for _ in range(12)] for w in crowd]
        + [lambda o=o: [indexes.follow_rankings(o) for _ in range(6)] for o in "ab"]
    )
    indexes._claim = claim
    indexes.follow_rankings("a")
    compare("two workers at once")

    for table in rankings.TABLES:
        ch.client.command(f"OPTIMIZE TABLE {table} FINAL")
    compare("after storage merges")

    questions(TestClient(app, raise_server_exceptions=False))

    try:
        indexes.remove(MARKS, "by_note")
        raise AssertionError("removed a total in use")
    except indexes.IndexRefused:
        pass
    indexes.remove(NOTES, "hot")
    indexes.run_once("a")
    assert not any(ch.client.query(f"SELECT count() FROM {t}").result_rows[0][0] for t in rankings.TABLES)
    print("[ok] removed a ranking and its rows")


if __name__ == "__main__":
    main()
