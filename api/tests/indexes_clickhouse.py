"""Fast indexes against a real ClickHouse: ``python -m tests.indexes_clickhouse``.

Not collected by pytest, whose suite replaces the driver. CI runs it with a
disposable server. Random writes, some at the same time, then every index row and
total is compared with a full recount written separately from the product's SQL.
"""

import os
import random
import re
import threading
import time
from collections import Counter
from datetime import UTC, datetime, timedelta
from pathlib import Path

os.environ.setdefault("INDEX_WORKER_ENABLED", "false")

import jwt
from fastapi.testclient import TestClient

import app.settings as settings
from app.services import config
from app.services.auth import get_password_hash
from app.v3.services import clickhouse as ch
from app.v3.services import indexes

BOARD = "node/groups/board"
CLUB = "node/groups/club"
PRIVATE = "node/groups/private"
GROUPS = [BOARD, CLUB, PRIVATE]
SERVICE = "reviews"
PEOPLE = [f"p{n}" for n in range(6)]
TARGETS = [f"item-{n}" for n in range(5)] + ["it's \\ odd", "日本"]
WORDS = ["Pizza", "pizzeria", "café", "d'accord", "100%_sure", "new york", "日本 語"]
ROLES = [
    {"name": "member", "permissions": {s: ["readAll", "create", "updateOwn", "deleteOwn"] for s in (SERVICE, "posts")}}
]


def prepare():
    database = settings.CLICKHOUSE_DATABASE
    assert database.startswith("index_test"), "refusing to run outside a throwaway database"
    template = Path(__file__).parents[2] / "clickhouse-init/001-init-v3-schema.sql.template"
    for statement in re.sub(r"--[^\n]*", "", template.read_text()).split(";"):
        if "CREATE TABLE" in statement:
            ch.client.command(statement)
    ch.ensure_apps_schema()
    ch.ensure_users_domain_schema()
    ch.ensure_account_properties_schema()
    ch.ensure_app_actions_schema()
    for group in GROUPS:
        ch.create_group(group, ROLES, "open")
    for person in PEOPLE:
        ch.create_user(person, get_password_hash("password"))
        ch.add_group_member(BOARD, person, "member")
    for person in PEOPLE[:3]:
        ch.add_group_member(CLUB, person, "member")
    ch.add_group_member(PRIVATE, PEOPLE[0], "member")


def body(rng):
    result = {"product_id": rng.choice([*TARGETS, ""]), "verdict": rng.choice(["good", "bad"])}
    result["text"] = " ".join(rng.sample(WORDS, rng.randint(0, 3)))
    result["title"] = rng.choice(["", "Zebra-Crossing", "ÉCOLE 9"])
    if rng.random() < 0.9:
        result["stars"] = rng.randint(1, 5)
    return result


class Writer:
    """The same service calls the endpoints make, in the same order."""

    def __init__(self, seed):
        self.rng, self.docs = random.Random(seed), []

    def step(self):
        rng = self.rng
        action = rng.choice(["create"] * 4 + ["edit", "edit", "attach", "regroup", "delete"])
        if action == "create" or not self.docs:
            author = rng.choice(PEOPLE)
            doc = ch.insert_document(
                author, SERVICE, body(rng), rng.choice([*TARGETS, ""]), rng.sample(["a", "b", "node_ad"], rng.randint(0, 2)),
                posted_by=author,
            )  # fmt: skip
            ch.attach_doc_to_groups(doc["doc_id"], rng.sample(GROUPS, rng.randint(0, 3)))
            self.docs.append((author, doc["doc_id"]))
            indexes.refresh(SERVICE, author, doc["doc_id"])
            return
        author, doc_id = rng.choice(self.docs)
        self.change(action, author, doc_id)

    def change(self, action, author, doc_id):
        rng = self.rng
        if action == "edit":
            ch.update_document(doc_id, author, SERVICE, body(rng), rng.choice(TARGETS), rng.sample(["a", "b"], 1))
        elif action == "attach":
            ch.set_doc_attachment(doc_id, rng.choice(GROUPS), rng.random() < 0.5)
        elif action == "regroup":
            ch.replace_doc_groups(doc_id, rng.sample(GROUPS, rng.randint(0, 3)))
        else:
            ch.delete_document(doc_id, author, SERVICE)
            ch.detach_doc_from_groups(doc_id)
        indexes.refresh(SERVICE, author, doc_id)


def expected():
    """Current documents and groups, worked out in Python from raw history."""
    docs, links = {}, {}
    for row in ch.client.query(
        "SELECT author_key, doc_id, collection_name, body, ref_value, tags, updated_at, deleted FROM documents"
    ).result_rows:
        key, rank = (row[0], row[1]), (row[6], row[7])
        if key not in docs or rank >= docs[key][0]:
            docs[key] = (rank, row)
    for doc_id, group, updated, deleted in ch.client.query(
        "SELECT doc_id, group_id, updated_at, deleted FROM doc_groups"
    ).result_rows:
        if (doc_id, group) not in links or (updated, deleted) >= links[doc_id, group]:
            links[doc_id, group] = (updated, deleted)
    rows = Counter()
    for (author, doc_id), (rank, row) in docs.items():
        for (linked, group), (_, removed) in links.items():
            if linked != doc_id or removed or rank[1]:
                continue
            data, tags = ch._parse_json(row[3]), row[5]
            rows["newest", group, "", "", author, doc_id, 0.0] += 1
            for tag in tags:
                rows["tagged", group, tag, "", author, doc_id, 0.0] += 1
            if row[4]:
                rows["linked", group, row[4], "", author, doc_id, 0.0] += 1
            if row[2] == SERVICE and data.get("product_id"):
                rows[
                    "by_product",
                    group,
                    data["product_id"],
                    data["verdict"],
                    author,
                    doc_id,
                    float(data.get("stars", 0)),
                ] += 1
            if row[2] == SERVICE and "stars" in data:
                rows["by_stars", group, str(data["stars"]), "", author, doc_id, 0.0] += 1
    return rows


def compare(label):
    names = {i.id: i.name for i in indexes.for_service(SERVICE).values()}
    want = expected()
    got = Counter(
        (names[idx], *rest)
        for idx, *rest in ch.client.query(
            "SELECT idx, group_id, k1, k2, author_key, doc_id, num FROM index_entries FINAL"
        ).result_rows
    )
    assert got == want, (label, list((want - got).items())[:5], list((got - want).items())[:5])
    totals, wanted = {}, {}
    for (name, group, k1, k2, _, _, num), count in want.items():
        if name not in ("newest", "tagged"):
            n, total = wanted.get((name, group, k1, k2), (0, 0.0))
            wanted[name, group, k1, k2] = (n + count, total + num)
    for idx, group, k1, k2, n, total in ch.client.query(
        "SELECT idx, group_id, k1, k2, n, total FROM index_totals FINAL WHERE n > 0"
    ).result_rows:
        totals[names[idx], group, k1, k2] = (n, total)
    assert totals == wanted, (label, set(totals.items()) ^ set(wanted.items()))
    print(f"[ok] {label}: {sum(want.values())} rows, {len(wanted)} totals")
    same_words(label)


def same_words(label):
    """Every search against one done in Python over the raw documents."""
    import string

    docs, split = {}, re.compile(f"[{re.escape(string.punctuation + string.whitespace)}]+")
    for author, doc_id, raw in ch.client.query(
        f"SELECT author_key, doc_id, argMax(body, (updated_at, deleted)) FROM documents WHERE collection_name = '{SERVICE}' GROUP BY 1, 2"
    ).result_rows:
        data = ch._parse_json(raw)
        docs[author, doc_id] = f"{data.get('title', '')} {data.get('text', '')}".lower()
    live = {(author, doc, group) for name, group, _, _, author, doc, _ in expected() if name == "newest"}
    checked = 0
    for looked_for in ("pizza", "PIZZA café", "zebra", "crossing zebra", "école", "9", "york new", "piz", "missing"):
        want = {
            key
            for key in live
            if set(looked_for.lower().split()) <= {w for w in split.split(docs[key[0], key[1]]) if w}
        }
        got = set(
            ch.client.query(
                "SELECT author_key, doc_id, group_id FROM index_texts FINAL WHERE startsWith(idx, 'words~') "
                f"AND hasAllTokens(text, '{looked_for}')"
            ).result_rows
        )
        assert got == want, (label, looked_for, len(got), len(want), list(got ^ want)[:4])
        checked += len(want)
    kept = set(ch.client.query("SELECT author_key, doc_id, group_id FROM index_texts FINAL").result_rows)
    assert kept == {key for key in live if docs[key[0], key[1]].strip()}, label
    print(f"[ok] words, {label}: {checked} matches in {len(kept)} rows")


def directories():
    """People and Groups must give the same pages from the kept sizes as from a full count."""
    home = settings.PROVIDER
    public = {"name": "reader", "permissions": {"profile": ["readAll"]}}
    rng, names = random.Random(8), [f"person_{n}" for n in range(30)] + ["Zoë", "a%b"]
    for n, name in enumerate(names):
        group = f"{home}/groups/users/{name}/followers"
        ch.create_user(name, "unused")
        roles = [
            {"name": "member", "permissions": {"profile": ["readAll"]}},
            {"name": "none", "permissions": {}},
            public,
        ]
        ch.create_group(group, roles, "open", discoverable=n % 2 == 0)
        ch.add_group_member(group, name, "member")
        for follower in rng.sample(names, rng.randint(0, 9)):
            ch.add_group_member(group, follower, "member")
        if n % 5:
            ch.add_group_member(
                group, rng.choice(["anyone", "authenticated"]), rng.choice(["reader", "reader", "none"])
            )
        if n % 3:
            doc = ch.insert_document(
                name, "profile", {"display_name": f"{rng.choice(WORDS)} {n}", "bio": "pizza"}, posted_by=name
            )
            ch.attach_doc_to_groups(doc["doc_id"], [group])
            indexes.refresh("profile", name, doc["doc_id"])
    indexes.declare("profile", {"names": {"text": ["display_name"]}}, "admin")
    indexes.run_once("worker-a")

    def pages():
        out = {}
        for reader in ("anon", *names[:4], PEOPLE[0]):
            for sort in ("popular", "newest"):
                for q in ("", "PERSON_1", "pizz", "zoë", "%", "nobody"):
                    for offset in (0, 3):
                        out[reader, sort, q, offset] = ch.list_public_users(
                            reader, reader != "anon", 7, offset, sort, q
                        )
        for sort in ("popular", "newest", "name"):
            for q in ("", "person_2", "FOLLOWERS", "%"):
                out["groups", sort, q] = [g["group_id"] for g in ch.list_discoverable_groups(6, 1, sort, q)]
        return out

    def listed(sort, q):
        """The directory worked out in Python from each group's own contract and members."""
        out = []
        for (group,) in ch.client.query("SELECT DISTINCT group_id FROM group_contracts").result_rows:
            contract = ch.get_group(group)
            if contract and contract["discoverable"] and any(q.lower() in p.lower() for p in group.split("/")[-2:]):
                made = contract["created_at"] if sort == "newest" else ""
                size = len(ch.get_group_members(group, limit=1000)) if sort == "popular" else 0
                out.append((made, size, group))
        out.sort(key=lambda g: g[2])
        return [g[2] for g in sorted(out, key=lambda g: g[:2], reverse=True)]

    def check(label):
        assert indexes.ready("group_sizes")
        for sort in ("popular", "newest", "name"):
            for q in ("", "person_2", "FOLLOWERS", "%"):
                got = [g["group_id"] for g in ch.list_discoverable_groups(6, 1, sort, q)]
                assert got == listed(sort, q)[1:7], (label, sort, q)
        fast = pages()
        # Only the kept sizes are switched off: the profile word index decides what ``q`` searches.
        ready, indexes.ready = indexes.ready, lambda name="builtin": name != "group_sizes" and ready(name)
        plain = pages()
        indexes.ready = ready
        for key in plain:
            assert fast[key] == plain[key], (label, key, fast[key][:3], plain[key][:3])
        assert sum(map(bool, plain.values())) > len(plain) / 2, label
        print(f"[ok] {label}: {len(plain)} directory pages match a full count")

    indexes.follow_group_sizes("worker-a")
    check("People and Groups")
    for _ in range(60):
        group = f"{home}/groups/users/{rng.choice(names)}/followers"
        who = rng.choice([*names, "anyone"])
        ch.remove_group_member(group, who) if rng.random() < 0.5 else ch.add_group_member(
            group, who, "member" if who != "anyone" else "reader"
        )
    indexes._set_state("lease:group_sizes", "")
    assert indexes.follow_group_sizes("worker-b") > 0
    check("after 60 follows and unfollows")


def newest_pages():
    """A page found through a cutoff must equal the page from a full read, also when the
    cutoff is too early because old versions and hidden posts filled it."""
    real, used = indexes.cutoff, Counter()

    def short(service, index, groups, tag, enough):
        found = real(service, index, groups, tag, max(1, enough // 20))
        used[found is not None] += 1
        return found

    for reader in ("anon", *PEOPLE[:3]):
        for group in GROUPS:
            for tags in (None, ["a"], ["node_ad"]):
                for limit, offset in ((1, 0), (5, 0), (20, 3), (500, 0)):
                    pages = []
                    for indexes.cutoff in (lambda *_: None, real, short):
                        docs = ch.read_documents_in_groups(
                            [group], reader, SERVICE, limit, offset, require_membership=False, tags=tags
                        )
                        pages.append([d["created_at"] for d in docs])
                    assert pages[0] == pages[1] == pages[2], (reader, group, tags, limit, offset)
    indexes.cutoff = real
    assert used[True] > 20, used
    print(f"[ok] newest pages are the same with and without a cutoff ({used[True]} used one)")


def member_counts():
    """Counts for many groups at once, against the full member lists."""
    home, rng = settings.PROVIDER, random.Random(11)
    names = [f"fan{n}" for n in range(25)]
    groups = [f"{home}/groups/users/{name}/followers" for name in names] + [f"{home}/groups/club/{n}" for n in range(5)]
    for n, group in enumerate(groups):
        ch.create_group(group, ROLES, "open", membership_visibility="public" if n % 4 else "hidden", tags=["fans"])
        for key in rng.sample([*names, "anyone", f"{home}/users/fan1", "far.test/users/fan2"], rng.randint(0, 20)):
            ch.add_group_member(group, key, rng.choice(["member", "member", "owner"]))
        for key in rng.sample(names, 6):
            ch.remove_group_member(group, key)
    gone = groups[-1]
    ch.delete_group(gone)
    indexes._set_state("lease:group_sizes", "")
    indexes.follow_group_sizes("worker-a")
    fresh = f"{home}/groups/club/fresh"
    ch.create_group(fresh, ROLES, "open", membership_visibility="public")
    ch.add_group_member(fresh, "fan1", "member")
    assert indexes.ready("group_sizes") and ch.group_member_counts([fresh]) == {fresh: 1}, (
        "a new group shows its members at once"
    )
    ready = indexes.ready
    for kept, reader in (
        (k, r) for k in (True, False) for r in (None, "fan1", "fan2", "far.test/users/fan2", "stranger")
    ):
        indexes.ready = ready if kept else lambda name="builtin": name != "group_sizes" and ready(name)
        forms = {reader, f"{home}/users/{reader}"} if reader and "/" not in reader else {reader}
        want = {}
        for n, group in enumerate(groups[:-1]):
            rows = {m["member_key"]: m["role"] for m in ch.get_group_members(group, limit=1000)}
            mine = [rows[k] for k in rows if k in forms]
            if n % 4 == 0 and not mine:
                continue  # hidden, and the reader is not in it
            maker = names[n] if n < len(names) else None
            people = {
                k: r for k, r in rows.items() if k not in {"anyone", maker, f"{home}/{maker}", f"{home}/users/{maker}"}
            }
            want[group] = (Counter(people.values()), len(set(people) & set(names[:9])), mine)
        got = ch.count_group_members([*groups, "no/such/group"], reader, names[:9])
        assert got.keys() == want.keys(), reader
        for group, (joined, matching, mine) in want.items():
            assert (got[group]["joined"], got[group]["matching"]) == (joined, matching), (reader, group)
            assert got[group]["my_role"] in (mine or [None]), (reader, group)
    indexes.ready = ready
    for name in names:
        rows = ch.get_user_public_groups(name, tag="fans", limit=1000)
        assert ch.count_user_public_groups(name, "fans") == Counter(r["role"] for r in rows), name
        assert not ch.count_user_public_groups(name, "other")
    print(f"[ok] member counts for {len(groups)} groups match their member lists, kept or counted now")


def together(jobs):
    failures = []

    def run(job):
        try:
            job()
        except Exception as error:
            failures.append(error)

    threads = [threading.Thread(target=run, args=(job,)) for job in jobs]
    [t.start() for t in threads]
    [t.join() for t in threads]
    assert not failures, failures


def same_answers(client):
    """Existing reads must not change when they start using indexes."""
    from app.v3.services import clickhouse

    clickhouse.block_user(PEOPLE[1], PEOPLE[0])
    clickhouse.ban_user(PEOPLE[2], "admin")
    hidden = ch.read_documents_in_groups([BOARD], PEOPLE[0], SERVICE, 5, require_membership=False)[0]["doc_id"]
    clickhouse.hide_doc_from_group(BOARD, hidden, "admin")
    clickhouse.set_user_group_sharing(PEOPLE[3], CLUB, False)

    def reads():
        keep = ("doc_id", "author_key", "body", "ref_value", "tags", "created_at")
        slim = lambda docs: [{k: d[k] for k in keep} for d in docs]  # noqa: E731
        out = {}
        for reader in PEOPLE[:4]:
            for groups in ([BOARD], [BOARD, CLUB]):
                for tags in (None, ["a"]):
                    for offset in (0, 7):
                        docs = ch.read_documents_in_groups(
                            groups, reader, SERVICE, 10, offset, require_membership=False, tags=tags
                        )
                        # Equal times have no defined order in the original read.
                        out[reader, len(groups), str(tags), offset] = [d["created_at"] for d in docs]
                out[reader, len(groups), "ref"] = slim(ch.read_docs_by_ref(SERVICE, TARGETS, groups, reader, 500))
                out[reader, len(groups), "desc"] = slim(
                    ch.read_docs_by_ref(SERVICE, TARGETS[0], groups, reader, 5, order="desc")
                )
                out[reader, len(groups), "count"] = ch.read_ref_counts_by_ref(SERVICE, TARGETS, groups, reader)
            out[reader, "groups"] = sorted(g["group_id"] for g in ch.get_user_groups(reader))
            out[reader, "manages"] = sorted(g["group_id"] for g in ch.get_groups_manages(reader))
        return out

    fast = reads()
    indexes._enabled = False
    plain = reads()
    indexes._enabled = True
    for key in plain:
        assert fast[key] == plain[key], (key, fast[key][:2], plain[key][:2])
    assert not any(
        d["author_key"] in PEOPLE[1:3] for d in ch.read_docs_by_ref(SERVICE, TARGETS, [BOARD], PEOPLE[0], 500)
    )
    print(f"[ok] {len(plain)} existing reads give the same answers")


def node_ads():
    """The held list of node ads must show every change at once."""
    clickhouse_reads = []
    discover = ch.DISCOVER_GROUP_ID

    def check(label):
        fast = ch.get_active_node_ads()
        indexes._enabled = False
        plain = ch.get_active_node_ads()
        indexes._enabled = True
        assert fast == plain, (label, fast, plain)
        clickhouse_reads.append(len(fast))
        # What a caller does to its copy must not reach the next one.
        [ad["body"].clear() for ad in fast]
        assert ch.get_active_node_ads() == plain, label

    made = []
    for n in range(3):
        doc = ch.insert_document(
            PEOPLE[0], "posts", {"status": "active", "n": n}, "", ["ad", "node_ad"], posted_by=PEOPLE[0]
        )
        ch.attach_doc_to_groups(doc["doc_id"], [discover])
        indexes.refresh("posts", PEOPLE[0], doc["doc_id"])
        made.append(doc["doc_id"])
        check("added")
    ch.update_document(made[0], PEOPLE[0], "posts", {"status": "paused"}, "", ["ad", "node_ad"])
    indexes.refresh("posts", PEOPLE[0], made[0])
    check("paused")
    ch.set_doc_attachment(made[1], discover, False)
    indexes.refresh("posts", PEOPLE[0], made[1])
    check("taken off the board")
    ch.delete_document(made[2], PEOPLE[0], "posts")
    ch.detach_doc_from_groups(made[2])
    indexes.refresh("posts", PEOPLE[0], made[2])
    check("deleted")
    assert clickhouse_reads == [1, 2, 3, 2, 1, 0], clickhouse_reads
    print("[ok] node ads follow every change")


def watch(rng, documents, times):
    """People seeing posts. The usual five-minute limit per reader is off here."""
    for _ in range(times):
        seen = [d for _, d in rng.sample(documents, min(6, len(documents)))]
        ch.log_content_deliveries(seen, SERVICE, rng.choice(PEOPLE), rng.choice(["feed", "discover"]))


def same_views(label, documents):
    ids = [d for _, d in documents]
    assert indexes.ready("event_totals")
    fast = ch.content_event_views_for_docs(ids, SERVICE, GROUPS)
    indexes._enabled = False
    plain = ch.content_event_views_for_docs(ids, SERVICE, GROUPS)
    indexes._enabled = True
    assert fast == plain and plain, (label, fast, plain)
    assert ch.content_event_views_for_docs(ids, SERVICE, []) == {}
    print(f"[ok] views, {label}: {sum(v['impressions'] for v in plain.values())} on {len(plain)} documents")


def queries(client, token):
    def ask(sql, status=200, reader=PEOPLE[0], groups=GROUPS, **extra):
        response = client.post("/v3/query", json={"token": token(reader), "sql": sql, "groups": groups, **extra})
        assert response.status_code == status, (sql, response.status_code, response.text[:300])
        return response.json()

    page = ask(
        f"SELECT doc_id, author_key, group_id FROM {SERVICE}.newest ORDER BY newest_first LIMIT 10",
        prepare={"documents": True}, explain=True,
    )  # fmt: skip
    assert page["rows"] and all("text" in r["body"] for r in page["rows"])
    assert page["stats"]["rows_read"] > 0 and page["stats"]["hints"] == []
    for text in ("hasAllTokens(text, 'pizza CAFÉ')", "lowerUTF8(text) LIKE '%pizz%'"):
        found = ask(
            f"SELECT doc_id, author_key, group_id FROM {SERVICE}.words WHERE {text} ORDER BY newest_first LIMIT 5",
            prepare={"documents": True},
        )["rows"]
        assert found and all("pizz" in r["body"]["text"].lower() for r in found), text
        made = [datetime.fromisoformat(r["created_at"]) for r in found]  # as text, a whole second sorts wrongly
        assert made == sorted(made, reverse=True)
    ask(f"SELECT * FROM {SERVICE}.words", 403, reader=PEOPLE[4], groups=[PRIVATE])
    plain = ask(f"SELECT count() AS n FROM {SERVICE}", explain=True)
    assert "read in full" in plain["stats"]["hints"][0] and f"{SERVICE}.by_product" in plain["stats"]["hints"][0]

    # Someone outside the private group sees none of it, in rows or totals.
    for table in ("newest", "by_product", "by_product_totals", "linked_totals"):
        groups = {
            r["group_id"] for r in ask(f"SELECT DISTINCT group_id FROM {SERVICE}.{table}", reader=PEOPLE[4])["rows"]
        }
        assert groups == {BOARD}, (table, groups)
    ask(f"SELECT * FROM {SERVICE}.newest", 403, reader=PEOPLE[4], groups=[PRIVATE])

    average = ask(
        f"SELECT product_id, sum(total) / sum(n) AS stars FROM {SERVICE}.by_product_totals GROUP BY product_id"
    )
    assert average["rows"] and all(0 <= r["stars"] <= 5 for r in average["rows"])
    cheap = ask(f"SELECT stars, count() AS n FROM {SERVICE}.by_stars WHERE stars < 3 GROUP BY stars ORDER BY stars")
    assert [r["stars"] for r in cheap["rows"]] == [1.0, 2.0]
    joined = ask(
        f"SELECT a.doc_id AS doc_id, t.n AS n FROM {SERVICE}.newest a JOIN {SERVICE}.by_product b ON a.doc_id = b.doc_id "
        f"JOIN {SERVICE}.by_product_totals t ON t.product_id = b.product_id AND t.verdict = b.verdict LIMIT 5"
    )
    assert joined["rows"]

    for sql, status in (
        ("SELECT * FROM documents.newest", 403),
        ("SELECT * FROM index_entries", 403),
        ("SELECT * FROM index_entries.newest", 403),
        ("SELECT * FROM system.tables", 404),
        ("SELECT * FROM index_test.reviews.newest", 403),
        (f"SELECT * FROM {SERVICE}.nothing", 404),
        (f"SELECT * FROM {SERVICE}.newest_totals", 404),
        (f"WITH web10_index_0 AS (SELECT 1 AS a) SELECT * FROM {SERVICE}.newest", 403),
    ):
        ask(sql, status)

    author = PEOPLE[5]
    for where in (
        f"author_key = '{author}'",
        f"author_key IN ('{author}', 'nobody')",
        f"verdict != '' AND author_key = '{author}'",
    ):
        where = where.replace("verdict", "JSONExtractString(body, 'verdict')")
        named = ask(f"SELECT doc_id FROM {SERVICE} WHERE {where} LIMIT 900", explain=True)
        whole = ask(f"SELECT doc_id FROM (SELECT * FROM {SERVICE}) WHERE {where} LIMIT 900")
        assert Counter(r["doc_id"] for r in named["rows"]) == Counter(r["doc_id"] for r in whole["rows"])
        assert named["rows"] and named["stats"]["hints"] == []
    fooled = ask(f"SELECT 'x' AS author_key, doc_id FROM {SERVICE} WHERE author_key = 'x' LIMIT 1", explain=True)
    assert fooled["rows"] and fooled["stats"]["hints"]

    declare = {"service": SERVICE, "indexes": {"by_verdict": {"by": ["verdict"]}}}
    assert client.post("/v3/indexes/declare", json={"token": token(PEOPLE[1]), **declare}).status_code in (401, 403)
    listed = client.post("/v3/indexes/list", json={"service": SERVICE}).json()["indexes"]
    assert {i["name"]: i["status"] for i in listed}["by_product"] == "ready"
    print("[ok] queries, limits and permissions")


def signed(person):
    node = settings.PROVIDER
    claims = {"username": person, "site": "x", "target": node, "provider": node}
    expires = (datetime.now(UTC) + timedelta(hours=1)).isoformat()
    return jwt.encode({**claims, "expires": expires}, settings.PRIVATE_KEY, algorithm=settings.ALGORITHM)


def main():
    from app.main import app

    prepare()
    assert indexes.ensure_schema()
    old = Writer(1)
    indexes._enabled = False  # documents from before the toolkit existed
    [old.step() for _ in range(60)]
    indexes._enabled = True
    indexes.BUILD_DELAY_S, indexes.EVENT_DELAY_S, ch._CONTENT_EVENT_DELIVERY_WINDOW_S = 0, 1, 0
    watch(random.Random(5), old.docs, 40)
    indexes.declare(SERVICE, {"by_product": {"by": ["product_id", "verdict"], "sum": "stars"}}, "admin")
    indexes.declare(SERVICE, {"by_stars": {"by": [{"field": "stars", "type": "number"}]}}, "admin")
    indexes.declare(SERVICE, {"words": {"text": ["title", "text"]}}, "admin")
    indexes.declare(SERVICE, {"by_product": {"by": ["product_id", "verdict"], "sum": "stars"}}, "admin")
    for wrong in (
        {"by_product": {"by": ["verdict"]}},
        {"newest": {"by": ["a"]}},
        {"x": {"by": ["body"]}},
        {"x": {"text": []}},
        {"x": {"text": ["title"], "by": ["title"]}},
        {"X": {"by": ["a"]}},
    ):
        try:
            indexes.declare(SERVICE, wrong, "admin")
            raise AssertionError(wrong)
        except indexes.IndexRefused:
            pass

    # Build while people keep writing, including to the documents being built.
    during = Writer(2)
    during.docs = list(old.docs)
    viewed = list(old.docs)
    together(
        [
            lambda: indexes.run_once("worker-a"),
            lambda: [during.step() for _ in range(40)],
            lambda: watch(random.Random(6), viewed, 150),
        ]
    )
    indexes.sweep(0)
    same_views("counted while people were watching", during.docs)
    # A first build that stopped half way starts again without counting twice.
    indexes._set_state("event_totals", "building")
    indexes.run_once("worker-a")
    watch(random.Random(7), during.docs, 40)
    same_views("built twice", during.docs)
    assert all(i["status"] == "ready" for i in indexes.describe(SERVICE)), indexes.describe(SERVICE)
    compare("built while people were writing")

    writer = Writer(3)
    writer.docs = during.docs
    spent = []
    real = indexes.refresh

    def timed(*args):
        began = time.perf_counter()
        real(*args)
        spent.append(time.perf_counter() - began)

    indexes.refresh = timed
    began = time.perf_counter()
    [writer.step() for _ in range(200)]
    whole = 1000 * (time.perf_counter() - began) / 200
    indexes.refresh = real
    print(f"     {whole:.0f} ms per change, of which {1000 * sum(spent) / 200:.0f} ms is indexing")
    compare("200 changes in a row")

    crowd = [Writer(seed) for seed in range(10, 18)]
    for one in crowd:
        one.docs = list(writer.docs)
    together([lambda one=one: [one.step() for _ in range(25)] for one in crowd])
    compare("8 people changing the same documents at once")

    author, doc_id = writer.docs[-1]
    fighters = [Writer(seed) for seed in range(20, 26)]
    actions = ["edit", "attach", "regroup"]
    together([lambda f=f: [f.change(f.rng.choice(actions), author, doc_id) for _ in range(12)] for f in fighters])
    compare("6 people fighting over one document")

    ch.client.command("OPTIMIZE TABLE index_entries FINAL")
    ch.client.command("OPTIMIZE TABLE documents FINAL")
    compare("after storage merges")

    refresh, indexes.refresh = indexes.refresh, lambda *_: None
    since = indexes._clock()
    lost = Writer(30)
    lost.docs = list(writer.docs)
    [lost.step() for _ in range(30)]
    indexes.refresh = refresh
    assert indexes.sweep(since - 1_000_000) > 0
    compare("sweep repaired 30 missed refreshes")

    config.is_admin = lambda username: username == PEOPLE[0]
    client = TestClient(app, raise_server_exceptions=False)  # without startup hooks
    queries(client, signed)
    same_answers(client)
    node_ads()
    newest_pages()
    directories()
    member_counts()

    indexes.remove(SERVICE, "by_stars")
    indexes.run_once("worker-a")
    left = ch.client.query("SELECT count() FROM index_entries WHERE idx LIKE 'by_stars%'").result_rows[0][0]
    assert left == 0, left
    print("[ok] removed an index and its rows")


if __name__ == "__main__":
    main()
