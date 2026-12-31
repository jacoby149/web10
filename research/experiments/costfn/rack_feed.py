"""Real Social feed loads against ordinary web10 on the rack research VM.

Each load is the captured four-request feed: the page query, then reactions,
comments and views together. Every reader is used once, so nothing is measured
twice from a warm per-reader cache. Expected answers come from separate SQL over
the restored tables, never from the API. A slow or failed load is a result.
"""
import argparse
import asyncio
import json
import os
import time
from collections import Counter
from datetime import UTC, datetime
from pathlib import Path

import core_feed
import httpx
import provenance
import rack_host
import restore_dataset
import restore_realism as restore
from smoke_realism import literals, timestamp_ms

HERE = Path(__file__).resolve().parent
DISCOVER = "api.localhost/groups/web10/discover"
FOLLOWUPS = ("reactions", "comments", "views")
DRAIN_CHECK = 3
CHUNK = 50
VIEW_CHUNK = 2000


def percentile(values, share):
    """Nearest rank, so a reported value is always one that was observed."""
    ordered = sorted(values)
    return round(ordered[max(0, -(-len(ordered) * share // 100) - 1)], 1) if ordered else None


def arrivals(count, rate):
    """Fixed open schedule: a slow answer never delays the next arrival."""
    if count < 1 or rate <= 0:
        raise ValueError("positive load count and rate required")
    return [index / rate for index in range(count)]


def split_readers(pool, serial, bursts):
    """Disjoint readers for every phase; refuse to reuse one."""
    if serial + sum(bursts) > len(pool):
        raise ValueError(f"{serial + sum(bursts)} distinct readers needed, {len(pool)} usable")
    pool, slices = list(pool), []
    for size in (serial, *bursts):
        slices.append(pool[:size])
        pool = pool[size:]
    return slices[0], slices[1:]


def scoped_counts(engagement, doc, scope):
    """Count each engagement once when any of its groups is readable."""
    totals = Counter()
    for row in engagement.get(doc, ()):
        if scope.intersection(row["groups"]):
            totals[row["kind"]] += int(row["n"])
    return totals


def as_object(value):
    return json.loads(value) if isinstance(value, str) else value


def check(reader, main, followups, facts):
    """Raise on the first difference from the independently computed answer."""
    scope, page = set(facts["groups"][reader]), facts["pages"][reader]
    rows = main["rows"]
    if [row["doc_id"] for row in rows] != page:
        raise ValueError("wrong posts or order")
    reactions = {row["ref_value"]: row for row in followups[0]["rows"]}
    comments = {row["post_id"]: row for row in followups[1]["rows"]}
    if not (set(reactions) | set(comments) | set(followups[2])) <= set(page):
        raise ValueError("follow-up returned a post that was not asked for")
    for row in rows:
        doc = row["doc_id"]
        want = facts["posts"][doc]
        if row["author_key"] != want["author_key"] or as_object(row["body"]) != json.loads(want["body"]):
            raise ValueError("wrong author or body")
        if timestamp_ms(row["created_at"]) != int(want["ms"]) or row["group_id"] not in scope:
            raise ValueError("wrong time or group")
        if as_object(row["profile_body"]) != facts["profiles"][want["author_key"]]:
            raise ValueError("wrong profile")
        near = scoped_counts(facts["engagement"], doc, scope)
        if (row["likes"], row["dislikes"], row["comments"], row["reposts"]) != (
                near["like"], near["dislike"], near["comment"], 0):
            raise ValueError("wrong page counts")
        wide = scoped_counts(facts["engagement"], doc, scope | {DISCOVER})
        got = reactions.get(doc, {})
        if (int(got.get("like_count", 0)), int(got.get("dislike_count", 0))) != (wide["like"], wide["dislike"]):
            raise ValueError("wrong reaction counts")
        if int(comments.get(doc, {}).get("comment_count", 0)) != wide["comment"]:
            raise ValueError("wrong comment count")
        # Other loads add deliveries while this one runs, so views are bounded.
        for field in ("impressions", "reach"):
            low, high = (facts[when].get(doc, {}).get(field, 0) for when in ("views_before", "views_after"))
            if not int(low) <= followups[2].get(doc, {}).get(field, 0) <= int(high):
                raise ValueError("views outside the observed range")


def summarize(loads, duration):
    """Score by completion time from the first scheduled arrival."""
    good = [load for load in loads if load["ok"]]
    waits = [load["done_s"] - load["due_s"] for load in good]
    return {
        "offered": len(loads), "correct": len(good),
        "correct_in_window": sum(load["done_s"] <= duration for load in good),
        "unfinished_at_drain_check": sum(load["done_s"] > duration + DRAIN_CHECK for load in loads),
        "last_finish_s": round(max(load["done_s"] for load in loads), 2),
        "feed_ms": {f"p{share}": percentile([wait * 1000 for wait in waits], share) for share in (50, 95, 99)},
        "page_ms": {f"p{share}": percentile([load["page_ms"] for load in good], share) for share in (50, 95)},
        "failures": dict(Counter(load["failure"] for load in loads if not load["ok"])),
        "max_start_lag_ms": round(max(load["lag_ms"] for load in loads), 1),
    }


class Stack:
    """One restored project, served by ordinary web10 with explicit caps."""

    def __init__(self, receipt, chosen, workers):
        self.receipt = receipt
        base = restore.commands(receipt["project"], receipt["api_port"], receipt["overlay"])
        self.compose = base[:-2] + ["-f", str(HERE / "rack.compose.yml")] + base[-2:]
        self.env = {**os.environ, **rack_host.environment(chosen, workers), "API_PORT": str(receipt["api_port"]),
                    "COSTFN_RESEARCH_DIR": str(HERE), "COSTFN_REPO_DIR": str(HERE.parents[2])}

    def run(self, *args, data=None):
        return restore.command(self.compose, self.env, *args, data=data)

    def sql(self, text, seconds=600):
        # stdin, not argv: identifier lists exceed the per-argument limit.
        text += f" SETTINGS max_execution_time={seconds}, max_memory_usage=10000000000 FORMAT JSON"
        return json.loads(self.run("exec", "-T", "clickhouse", "clickhouse-client", "--user", "web10",
                                   "--password", "web10", "--database", "web10", data=text.encode()))["data"]

    def boot(self):
        self.run("up", "-d", "clickhouse", "minio")
        restore_dataset.wait_for(lambda: restore.server_ready(self.compose, self.env), "ClickHouse")
        self.run("up", "-d", "--no-deps", "--build", "--force-recreate", "api")
        restore_dataset.wait_api_ready(self.compose, self.env, self.receipt["api"], self.receipt["project"])

    def usage(self):
        """Cumulative CPU seconds and memory events straight from each cgroup."""
        result = {}
        for service in ("api", "clickhouse", "minio"):
            ident = self.run("ps", "-q", "--no-trunc", service).decode().strip()
            group = Path(f"/sys/fs/cgroup/system.slice/docker-{ident}.scope")
            cpu = dict(line.split() for line in (group / "cpu.stat").read_text().splitlines())
            events = dict(line.split() for line in (group / "memory.events").read_text().splitlines())
            result[service] = {"cpu_s": int(cpu["usage_usec"]) / 1e6, "oom_kills": int(events["oom_kill"]),
                               "memory_bytes": int((group / "memory.current").read_text())}
        return result

    def native(self, start, end):
        """What ClickHouse did for the API in one phase, by query shape."""
        self.run("exec", "-T", "clickhouse", "clickhouse-client", "--user", "web10", "--password", "web10",
                 "--query", "SYSTEM FLUSH LOGS")
        return self.sql(f"""SELECT toString(cityHash64(normalized_query_hash)) AS shape, any(query_kind) AS kind,
            arraySort(any(tables)) AS tables, count() AS calls, countIf(type!='QueryFinish') AS failed,
            groupUniqArray(exception_code) AS codes, sum(query_duration_ms) AS total_ms,
            round(quantileExact(0.5)(query_duration_ms)) AS p50_ms, max(query_duration_ms) AS max_ms,
            sum(read_rows) AS rows, sum(read_bytes) AS bytes, max(memory_usage) AS peak_bytes,
            round(sum(ProfileEvents['OSCPUVirtualTimeMicroseconds'])/1e6,3) AS cpu_s
            FROM system.query_log WHERE type!='QueryStart' AND is_initial_query AND interface=2
            AND event_time_microseconds BETWEEN fromUnixTimestamp64Micro({int(start * 1e6)})
            AND fromUnixTimestamp64Micro({int(end * 1e6)}) GROUP BY normalized_query_hash
            ORDER BY total_ms DESC""")


def page_facts(stack, readers, wanted):
    """Expected answers from the canonical tables, until enough readers qualify."""
    facts = {key: {} for key in ("groups", "pages", "posts", "profiles", "engagement")}
    skipped = Counter()
    for at in range(0, len(readers), CHUNK):
        if len(facts["pages"]) >= wanted:
            break
        chunk = readers[at:at + CHUNK]
        member = ("SELECT member_key, group_id FROM group_members FINAL WHERE deleted=0 AND "
                  f"endsWith(group_id,'/followers') AND member_key IN ({literals(chunk)})")
        groups = {}
        for row in stack.sql(member):
            groups.setdefault(row["member_key"], []).append(row["group_id"])
        found = {}
        for row in stack.sql(f"""WITH m AS ({member}),
            l AS (SELECT doc_id, group_id FROM doc_groups FINAL WHERE deleted=0
                AND group_id IN (SELECT group_id FROM m)),
            p AS (SELECT doc_id, toUnixTimestamp64Milli(created_at) AS ms FROM documents FINAL WHERE deleted=0
                AND collection_name='posts' AND NOT hasAny(tags,['ad','product'])
                AND doc_id IN (SELECT doc_id FROM l))
            SELECT DISTINCT m.member_key AS reader, p.doc_id AS doc, p.ms AS ms FROM l
            INNER JOIN p ON p.doc_id=l.doc_id INNER JOIN m ON m.group_id=l.group_id
            ORDER BY reader, ms DESC, doc LIMIT 22 BY reader"""):
            found.setdefault(row["reader"], []).append((int(row["ms"]), row["doc"]))
        for reader in chunk:
            page = found.get(reader, [])
            # The app orders by time only, so a tie has no single right answer.
            if len(page) < 21 or len({ms for ms, _ in page}) != len(page):
                skipped["short page" if len(page) < 21 else "tied times"] += 1
                continue
            facts["groups"][reader], facts["pages"][reader] = groups[reader], [doc for _, doc in page[:21]]
        docs = sorted({doc for r in chunk for doc in facts["pages"].get(r, ())} - set(facts["posts"]))
        if docs:
            ids = literals(docs)
            facts["posts"].update({row["doc_id"]: row for row in stack.sql(
                "SELECT doc_id, author_key, body, toUnixTimestamp64Milli(created_at) AS ms "
                f"FROM documents FINAL WHERE deleted=0 AND collection_name='posts' AND doc_id IN ({ids})")})
            authors = literals(sorted({facts["posts"][doc]["author_key"] for doc in docs}))
            facts["profiles"].update({row["author_key"]: json.loads(row["body"]) for row in stack.sql(
                "SELECT author_key, body FROM documents FINAL WHERE deleted=0 AND collection_name='profile' "
                f"AND author_key IN ({authors})")})
            for row in stack.sql(f"""WITH e AS (SELECT doc_id, ref_value,
                    if(collection_name='comments','comment',JSONExtractString(body,'type')) AS kind
                    FROM documents FINAL WHERE deleted=0 AND collection_name IN ('reactions','comments')
                    AND ref_value IN ({ids})),
                g AS (SELECT doc_id, arraySort(groupUniqArray(group_id)) AS groups FROM doc_groups FINAL
                    WHERE deleted=0 AND doc_id IN (SELECT doc_id FROM e) GROUP BY doc_id)
                SELECT e.ref_value AS doc, e.kind AS kind, g.groups AS groups, count() AS n
                FROM e INNER JOIN g ON g.doc_id=e.doc_id GROUP BY doc, kind, groups"""):
                facts["engagement"].setdefault(row["doc"], []).append(row)
        print(f"[rack] expected answers {len(facts['pages'])}/{wanted}", flush=True)
    if int(stack.sql("SELECT count() AS n FROM documents WHERE collection_name='posts' "
                     "AND JSONExtractString(body,'repost_of')!=''")[0]["n"]):
        raise ValueError("reposts are present but this check expects none")
    return facts, dict(skipped)


def views(stack, docs):
    """In pieces: one list for a large burst exceeds ClickHouse's query size."""
    return {row["doc_id"]: row for at in range(0, len(docs), VIEW_CHUNK) for row in stack.sql(
        "SELECT doc_id, count() AS impressions, uniqExact(reader_key) AS reach FROM content_events "
        f"WHERE service='posts' AND event_type='delivery' AND doc_id IN ({literals(docs[at:at + VIEW_CHUNK])}) "
        "GROUP BY doc_id")}


async def sign_in(client, manifest, readers, facts):
    """Untimed. The app's group list must equal the stored one. If the node cannot
    answer the first request, report that and use stored lists for the phase."""
    gate, sessions = asyncio.Semaphore(8), {}
    listing = {"status": 200}

    async def one(reader):
        async with gate:
            answer = await client.post("/v3/login", json={"username": reader, "password": manifest["password"],
                                                          "site": "costfn"})
            answer.raise_for_status()
            token = answer.json()["token"]
            if listing["status"] != 200:
                sessions[reader] = token, facts["groups"][reader]
                return
            answer = await client.post("/v3/groups/list", json={"token": token}, headers={"Origin": manifest["origin"]})
            if answer.status_code >= 500 and not sessions:
                listing["status"] = answer.status_code
                sessions[reader] = token, facts["groups"][reader]
                return
            answer.raise_for_status()
            groups = [g["group_id"] for g in answer.json() if g["group_id"].endswith("/followers")]
            if sorted(groups) != sorted(facts["groups"][reader]):
                raise ValueError("app group list differs from stored membership")
            sessions[reader] = token, groups

    await one(readers[0])
    await asyncio.gather(*(one(reader) for reader in readers[1:]))
    return sessions, listing["status"]


async def load(client, capture, origin, session, start, due):
    """One feed load. Bodies are kept for checking after the clock stops."""
    token, groups = session
    began = time.perf_counter()
    record = {"due_s": due, "lag_ms": (began - start - due) * 1000, "ok": False, "failure": None, "page_ms": None}

    async def post(item, ids=None):
        answer = await client.post(item["path"], json=core_feed.payload(item["payload"], token, groups, ids),
                                   headers={"Origin": origin})
        if answer.status_code != 200:
            raise RuntimeError(f"http_{answer.status_code}")
        return answer.content

    answers = None
    try:
        page = await post(capture["requests"][0])
        record["page_ms"] = (time.perf_counter() - began) * 1000
        ids = [row["doc_id"] for row in json.loads(page)["rows"]]
        if not ids:
            raise RuntimeError("empty_page")
        answers = [page, *await asyncio.gather(*(post(item, ids) for item in capture["requests"][1:]))]
        record["ok"] = True
    except httpx.TimeoutException:
        record["failure"] = "client_timeout"
    except httpx.HTTPError:
        record["failure"] = "connection_error"
    except RuntimeError as error:
        record["failure"] = str(error)
    record["done_s"] = time.perf_counter() - start
    return record, answers


async def phase(stack, client, capture, manifest, facts, name, readers, rate, out):
    """rate None is one load at a time; otherwise a fixed open schedule."""
    sessions, listing = await sign_in(client, manifest, readers, facts)
    docs = sorted({doc for reader in readers for doc in facts["pages"][reader]})
    before = views(stack, docs)
    usage, wall = stack.usage(), time.time()
    print(f"[rack] {name}: {len(readers)} loads, {'one at a time' if rate is None else f'{rate}/s'}", flush=True)
    start = time.perf_counter()
    if rate is None:
        results = []
        for reader in readers:
            results.append(await load(client, capture, manifest["origin"], sessions[reader], start,
                                      time.perf_counter() - start))
    else:
        tasks = []
        for reader, due in zip(readers, arrivals(len(readers), rate)):
            await asyncio.sleep(max(0, start + due - time.perf_counter()))
            tasks.append(asyncio.create_task(load(client, capture, manifest["origin"], sessions[reader], start, due)))
        results = await asyncio.gather(*tasks)
    ended = time.time()
    after = stack.usage()
    observed = {**facts, "views_before": before, "views_after": views(stack, docs)}
    loads = []
    for reader, (record, answers) in zip(readers, results):
        if answers:
            page, *rest = map(json.loads, answers)
            try:
                check(reader, page, rest, observed)
            except ValueError as error:
                record.update(ok=False, failure="wrong_answer: " + str(error))
        loads.append(record)
    window = len(readers) / rate if rate else ended - wall
    native = stack.native(wall, ended)
    result = {"phase": name, "rate_per_s": rate, "started_utc": datetime.fromtimestamp(wall, UTC).isoformat(),
              "group_list_status": listing,
              "wall_s": round(ended - wall, 2), **summarize(loads, window),
              "cpu_s": {s: round(after[s]["cpu_s"] - usage[s]["cpu_s"], 2) for s in usage},
              "memory_bytes": {s: after[s]["memory_bytes"] for s in after},
              "oom_kills": {s: after[s]["oom_kills"] - usage[s]["oom_kills"] for s in usage},
              "clickhouse_calls": sum(int(row["calls"]) for row in native),
              "clickhouse_failed": sum(int(row["failed"]) for row in native),
              "clickhouse_rows": sum(int(row["rows"]) for row in native),
              "clickhouse_bytes": sum(int(row["bytes"]) for row in native), "queries": native}
    (out / f"{name}.json").write_text(json.dumps({**result, "loads": loads}, indent=1))
    print("[rack] " + json.dumps({k: v for k, v in result.items() if k != "queries"}), flush=True)
    return result


async def measure(args):
    host = rack_host.require()
    chosen = rack_host.profile(args.profile)
    receipt = json.loads(args.receipt.read_bytes())
    manifest = json.loads((args.directory / "manifest.json").read_bytes())
    if not receipt.get("node_import_complete") or receipt["dataset_id"] != manifest["dataset_id"]:
        raise ValueError("a completed restore of this dataset is required")
    capture = core_feed.wire()
    sizes = [round(rate * args.seconds) for rate in args.rates]
    wanted = args.serial + sum(sizes)
    args.out.mkdir(parents=True, exist_ok=False)
    stack = Stack(receipt, chosen, args.workers)
    stack.boot()
    # Reader zero is the generator's deliberate viral probe, not an ordinary reader.
    facts, skipped = page_facts(stack, manifest["readers"][1:], wanted)
    serial, bursts = split_readers(facts["pages"], args.serial, sizes)
    limits = httpx.Limits(max_connections=None, max_keepalive_connections=256)
    phases = []
    async with httpx.AsyncClient(base_url=receipt["api"], timeout=args.timeout, limits=limits, trust_env=False) as client:
        if serial:
            phases.append(await phase(stack, client, capture, manifest, facts, "one-at-a-time", serial, None, args.out))
        for rate, readers in zip(args.rates, bursts):
            phases.append(await phase(stack, client, capture, manifest, facts, f"burst-{rate:g}", readers, rate, args.out))
    summary = {"host": host, "profile": chosen, "api_workers": args.workers, "dataset_id": manifest["dataset_id"],
               "accounts": manifest["recipe"].get("accounts"), "engine": stack.sql("SELECT version() AS v")[0]["v"],
               "burst_seconds": args.seconds, "drain_check_s": DRAIN_CHECK, "client_timeout_s": args.timeout,
               "readers_skipped": skipped, "sources": provenance.sources(), "phases": phases,
               "scope": "Short first-use bursts with the load generator on the same VM. Not sustained capacity."}
    (args.out / "summary.json").write_text(json.dumps(summary, indent=1))
    return summary


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("directory", type=Path, help="dataset directory with manifest.json")
    parser.add_argument("--receipt", type=Path, required=True, help="restore_realism.py --rack receipt")
    parser.add_argument("--out", type=Path, required=True)
    parser.add_argument("--profile", choices=rack_host.PROFILES, default="16x32")
    parser.add_argument("--workers", type=int, default=4, help="API workers; production uses 4")
    parser.add_argument("--serial", type=int, default=10, help="loads run one at a time first")
    parser.add_argument("--rates", type=float, nargs="*", default=[], help="feed loads per second, one burst each")
    parser.add_argument("--seconds", type=float, default=60)
    parser.add_argument("--timeout", type=float, default=60)
    asyncio.run(measure(parser.parse_args()))


if __name__ == "__main__":
    main()
