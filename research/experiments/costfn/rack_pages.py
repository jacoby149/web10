"""People, Groups, profiles, follower lists and search, on the rack research VM.

Replays ``social-pages-wire-v1.json``, which a Social test records from the real app.
Each page waits for its answers in the order the app does. Expected answers come from
separate SQL over the original tables. ``--mixed`` adds feeds, Discover, likes and posts.
"""
import argparse
import asyncio
import json
import time
import zlib
from collections import Counter
from pathlib import Path
from urllib.parse import unquote

import httpx
import provenance
import rack_discover as discover
import rack_feed as feed
import rack_host
import rack_indexed as indexed
import rack_mixed as mixed
from smoke_realism import literals, timestamp_ms

WIRE = Path(__file__).resolve().parent / "evidence/social-pages-wire-v1.json"
KINDS = ("people", "groups", "profile", "own", "followers", "following", "search")
# For each feed load, on top of rack_mixed's Discover, likes and posts.
MIX = {**mixed.MIX, "profile": 0.3, "own": 0.1, "followers": 0.05, "following": 0.05, "people": 0.05, "groups": 0.05, "search": 0.1}
WORDS = ("synthetic", "derived post", "214", "u000190", "account 39", "nothingmatches")


def fill(request, reader, token, person, word, people, followed):
    """Put one visit's own names into a recorded request."""
    path = unquote(request["path"]).replace("__PERSON__", person).replace("qqword", word.replace(" ", "%20"))
    if "payload" not in request:
        return path, None
    text = json.dumps(request["payload"]).replace("__READER__", reader).replace("__PERSON__", person).replace("qqword", word)
    body = json.loads(text)
    if "token" in body:
        body["token"] = token
    if "sql" in body:
        body["sql"] = body["sql"].replace("'__ONE__', '__TWO__'", literals(people) if people else "''")
        if word in body["sql"] and "posts.words" in body["sql"]:
            body["sql"] = body["sql"].replace(f"lowerUTF8(text) LIKE '%{word}%'", word_test(word))
    for field in ("groups", "group_ids"):
        if any("__ONE__" in g for g in body.get(field, ())):
            body[field] = [discover.followers(name) for name in people]
    if body.get("members") == ["__FOLLOWED__"]:
        body["members"] = [name for name in followed if name != reader]
    if "__" in json.dumps({k: v for k, v in body.items() if k != "token"}):
        raise ValueError("a recorded placeholder was not filled")
    return path, body


def word_test(word):
    """The app's rule: whole words, and the one still being typed once it has four letters."""
    parts = word.split()
    whole = parts if len(parts[-1]) < 4 else parts[:-1]
    tests = [f"hasAllTokens(text, '{' '.join(whole)}')"] if whole else []
    return " AND ".join(tests + ([f"lowerUTF8(text) LIKE '%{parts[-1]}%'"] if len(whole) < len(parts) else []))


def listed(path, answer):
    """People named by a first answer, who the next requests are about."""
    if path == "/v3/users/directory":
        return [row["username"] for row in answer["users"]]
    if path == "/v3/groups/members/list":
        return [row["member_key"] for row in answer if row["role"] == "member"]
    if path.startswith("/v3/groups/by-user") and "limit=20" in path:
        return [row["owner"] for row in answer["groups"] if row["role"] == "member"]
    return None


async def load(client, origin, requests, reader, token, person, word, start, due):
    began = time.perf_counter()
    record = {"due_s": due, "lag_ms": (began - start - due) * 1000, "ok": False, "failure": None, "page_ms": None}
    people, followed, answers = [], [], []

    async def send(request):
        path, body = fill(request, reader, token, person, word, people, followed)
        answer = await client.request(request["method"], path, json=body, headers={"Origin": origin})
        if answer.status_code == 403 and ("FROM profile" in (body or {}).get("sql", "") or (body or {}).get("service") == "profile"):
            return path, body, {"rows": []}  # profiles in this data set are for followers only
        if answer.status_code != 200:
            raise RuntimeError(f"http_{answer.status_code}")
        return path, body, answer.json()

    try:
        for stage in range(1 + max(request["stage"] for request in requests)):
            due_now = [r for r in requests if r["stage"] == stage and (stage == 0 or people or r["path"] == "/v3/groups/list")]
            found = await asyncio.gather(*(send(request) for request in due_now))
            answers += found
            for path, _, answer in found:
                names = listed(path, answer)
                people = names if names is not None else people
                if path == "/v3/groups/list" and isinstance(answer, list) and answer:
                    followed = [g["group_id"].split("/")[-2] for g in answer if g["group_id"].endswith("/followers")]
            record["page_ms"] = record["page_ms"] or (time.perf_counter() - began) * 1000
        record["ok"] = True
    except httpx.TimeoutException:
        record["failure"] = "client_timeout"
    except httpx.HTTPError:
        record["failure"] = "connection_error"
    except RuntimeError as error:
        record["failure"] = str(error)
    record["done_s"] = time.perf_counter() - start
    return record, answers


def facts_for(stack, visits):
    """Independent answers for every (kind, reader, person, word) about to be loaded."""
    readers = sorted({v[1] for v in visits})
    people = sorted({v[2] for v in visits} | set(readers))
    follows = {}
    for at in range(0, len(people), 500):
        for row in stack.sql(f"SELECT member_key, groupArray(group_id) AS g FROM group_members FINAL WHERE deleted=0 AND member_key IN "
                             f"({literals(people[at:at + 500])}) AND endsWith(group_id,'/followers') GROUP BY member_key"):
            follows[row["member_key"]] = {g.split("/")[-2] for g in row["g"]}
    names = sorted(set().union(*(follows[r] for r in readers), people))
    size = {row["name"]: (int(row["n"]), int(row["fans"])) for at in range(0, len(names), 2000) for row in stack.sql(
        "SELECT splitByChar('/',group_id)[4] AS name, count() AS n, countIf(role='member') AS fans FROM group_members FINAL "
        f"WHERE deleted=0 AND group_id IN ({literals([discover.followers(n) for n in names[at:at + 2000]])}) GROUP BY group_id")}
    shown = {row["author_key"]: json.loads(row["body"]).get("display_name", "") for at in range(0, len(names), 2000) for row in stack.sql(
        f"SELECT author_key, body FROM documents FINAL WHERE deleted=0 AND collection_name='profile' AND author_key IN ({literals(names[at:at + 2000])})")}
    posts = {}
    for at in range(0, len(people), 200):
        for row in stack.sql(f"""WITH p AS (SELECT doc_id, author_key, toUnixTimestamp64Milli(created_at) AS ms FROM documents FINAL
                WHERE deleted=0 AND collection_name='posts' AND NOT hasAny(tags,['ad','product']) AND author_key IN ({literals(people[at:at + 200])}))
            SELECT p.author_key AS author, g.group_id AS group_id, p.ms AS ms, p.doc_id AS doc FROM p INNER JOIN
            (SELECT doc_id, group_id FROM doc_groups FINAL WHERE deleted=0 AND doc_id IN (SELECT doc_id FROM p)) g ON g.doc_id=p.doc_id"""):
            posts.setdefault(row["author"], []).append((row["group_id"], int(row["ms"]), row["doc"]))
    members = {row["name"]: row["m"] for row in stack.sql(
        "SELECT splitByChar('/',group_id)[4] AS name, groupArray((member_key, role)) AS m FROM (SELECT group_id, member_key, role FROM group_members FINAL "
        f"WHERE deleted=0 AND group_id IN ({literals([discover.followers(v[2]) for v in visits if v[0] == 'followers'])}) "
        "ORDER BY group_id, member_key LIMIT 20 BY group_id) GROUP BY group_id")} if any(v[0] == "followers" for v in visits) else {}
    found = {word: [int(row["ms"]) for row in stack.sql(
        "SELECT toUnixTimestamp64Milli(created_at) AS ms FROM documents FINAL WHERE deleted=0 AND collection_name='posts' AND NOT hasAny(tags,['ad']) "
        f"AND doc_id IN (SELECT doc_id FROM doc_groups FINAL WHERE deleted=0 AND group_id='{discover.DISCOVER}') AND "
        + word_test(word).replace("text", "lowerUTF8(JSONExtractString(body,'text'))") + " ORDER BY ms DESC LIMIT 50")] for word in sorted({v[3] for v in visits if v[0] == "search"})}
    groups = discover.directory_facts(stack, "groups-popular", ["any"])["any"] if any(v[0] == "groups" for v in visits) else []
    return {"follows": follows, "size": size, "shown": shown, "posts": posts, "members": members, "found": found, "groups": groups}


def same(got, want, what):
    if got != want:
        raise ValueError(f"wrong {what}")


def check_counts(body, answer, facts, reader):
    for group in body["group_ids"]:
        name = group.split("/")[-2]
        got = answer["groups"][group]
        same(got["joined"].get("member", 0), facts["size"][name][1] if name in facts["size"] else got["joined"].get("member", 0), "follower count")
        same(got["my_role"], "owner" if name == reader else "member" if name in facts["follows"][reader] else None, "follow state")


def check_posts(rows, want, limit):
    """Posts are ordered by time alone, so compare the times and membership of the set."""
    want = sorted(want, key=lambda row: -row[1])
    same([timestamp_ms(row["created_at"]) for row in rows], [ms for _, ms, _ in want[:limit]], "posts")
    if not {row["doc_id"] for row in rows} <= {doc for _, _, doc in want}:
        raise ValueError("a post from somewhere else")


def check(kind, reader, person, word, answers, facts):
    visible = facts["follows"][reader] | {reader}
    for path, body, answer in answers:
        sql = (body or {}).get("sql", "")
        if path == "/v3/groups/members/count":
            check_counts(body, answer, facts, reader)
        elif path == "/v3/users/directory":
            q = body.get("q", "").lower()
            able = [n for n in visible if q in n.lower() or q in facts["shown"].get(n, "").lower()]
            want = sorted(((n, facts["size"][n][0]) for n in able), key=lambda item: (-item[1], item[0]))[:body["limit"]]
            same([(row["username"], int(row["follower_count"])) for row in answer["users"]], want, "people")
        elif path.startswith("/v3/groups/directory") and "q=" not in path:
            same([(row["group_id"], int(row["member_count"])) for row in answer["groups"]], facts["groups"], "groups")
        elif path.startswith("/v3/groups/by-user") and "web10-social-followers" in path:
            follows = sorted(discover.followers(n) for n in facts["follows"][person])
            same([g["group_id"] for g in answer["groups"]], follows[:20 if "limit=20" in path else 100], "following list")
            if "count=" in path:
                same(answer["roles"].get("member", 0), len(facts["follows"][person] - {person}), "following count")
        elif path == "/v3/groups/members/list":
            same([(row["member_key"], row["role"]) for row in answer], [tuple(row) for row in facts["members"][person]], "follower list")
        elif "posts.newest" in sql or "FROM posts p" in sql:
            who = reader if kind == "own" else person
            scope = set(body["groups"]) if kind == "own" or person in visible else {discover.DISCOVER}
            check_posts(answer["rows"], [row for row in facts["posts"].get(who, ()) if row[0] in scope], 50)
        elif "posts.words" in sql:
            same([timestamp_ms(row["created_at"]) for row in answer["rows"]], facts["found"][word], "search results")


def choose(kind, reader, follows, number):
    """A person the reader follows, and a word. Popular people are followed more, so they are visited more."""
    pool = sorted(follows) or [reader]
    return kind, reader, pool[zlib.crc32(reader.encode()) % len(pool)], WORDS[number % len(WORDS)]


def plan_visits(stack, kinds, readers):
    follows = {}
    for at in range(0, len(readers), 500):
        for row in stack.sql(f"SELECT member_key, groupArray(group_id) AS g FROM group_members FINAL WHERE deleted=0 AND role='member' AND "
                             f"endsWith(group_id,'/followers') AND member_key IN ({literals(readers[at:at + 500])}) GROUP BY member_key"):
            follows[row["member_key"]] = {g.split("/")[-2] for g in row["g"]}
    return [choose(kind, reader, follows.get(reader, ()), number) for number, (kind, reader) in enumerate(zip(kinds, readers))]


async def tokens_for(client, manifest, readers):
    gate, out = asyncio.Semaphore(8), {}

    async def one(reader):
        async with gate:
            answer = await client.post("/v3/login", json={"username": reader, "password": manifest["password"], "site": "costfn"})
            answer.raise_for_status()
            out[reader] = answer.json()["token"]
    await asyncio.gather(*(one(reader) for reader in readers))
    return out


def client_for(stack, args):
    limits = httpx.Limits(max_connections=None, max_keepalive_connections=256)
    return httpx.AsyncClient(base_url=stack.receipt["api"], timeout=args.timeout, limits=limits, trust_env=False)


def judge(visit, record, answers, facts):
    if record["ok"]:
        try:
            check(*visit, answers, facts)
        except (ValueError, KeyError, TypeError) as error:
            record.update(ok=False, failure=f"wrong_answer: {error!r}"[:120])


async def phase(stack, args, manifest, wire, name, visits, rate):
    """One kind of page. rate None is one at a time."""
    print(f"[rack] {name}: {len(visits)} loads", flush=True)
    facts = facts_for(stack, visits)
    async with client_for(stack, args) as client:
        tokens = await tokens_for(client, manifest, sorted({v[1] for v in visits}))
        usage, wall, start = stack.usage(), time.time(), time.perf_counter()

        async def go(visit, due):
            return await load(client, manifest["origin"], wire[visit[0]], visit[1], tokens[visit[1]], visit[2], visit[3], start, due)
        if rate is None:
            results = [await go(visit, time.perf_counter() - start) for visit in visits]
        else:
            tasks = []
            for visit, due in zip(visits, feed.arrivals(len(visits), rate)):
                await asyncio.sleep(max(0, start + due - time.perf_counter()))
                tasks.append(asyncio.create_task(go(visit, due)))
            results = await asyncio.gather(*tasks)
    done, used = time.time(), stack.usage()
    for visit, (record, answers) in zip(visits, results):
        judge(visit, record, answers, facts)
    native = stack.native(wall, done)
    summary = feed.summarize([record for record, _ in results], len(visits) / rate if rate else done - wall)
    summary["load_ms"] = summary.pop("feed_ms")
    result = {"phase": name, "rate_per_s": rate, "wall_s": round(done - wall, 2), **summary,
              "cpu_s": {s: round(used[s]["cpu_s"] - usage[s]["cpu_s"], 2) for s in usage},
              "memory_bytes": {s: used[s]["memory_bytes"] for s in used},
              "oom_kills": {s: used[s]["oom_kills"] - usage[s]["oom_kills"] for s in usage}, "queries": native[:12]}
    print("[rack] " + json.dumps({k: v for k, v in result.items() if k != "queries"}), flush=True)
    return result


async def mixed_phase(stack, args, manifest, wires, readers, rates, facts, targets):
    """Every kind of page and write at once, each at its own steady rate."""
    name = f"everything-at-{rates['feed']:g}-feeds"
    schedule = mixed.plan(rates, args.seconds)
    print(f"[rack] {name}: {len(schedule)} requests", flush=True)
    pool = iter(readers)
    jobs = [(due, kind, next(pool) if kind in ("feed", "discover", *KINDS) else None) for due, kind in schedule]
    paged = [(kind, reader) for _, kind, reader in jobs if kind in KINDS]
    visits = dict(zip([reader for _, reader in paged], plan_visits(stack, [k for k, _ in paged], [r for _, r in paged])))
    wanted = facts_for(stack, list(visits.values()))
    writers, new = [next(pool) for _ in range(args.writers)], {}
    async with client_for(stack, args) as client:
        sessions, _ = await feed.sign_in(client, manifest, [r for _, kind, r in jobs if r and kind not in KINDS] + writers, facts["feed"])
        for writer in writers:
            await mixed.approve(client, manifest["origin"], sessions[writer][0])
        tokens = await tokens_for(client, manifest, list(visits))
        posts, usage, wall, start, tasks = iter(targets * 9), stack.usage(), time.time(), time.perf_counter(), []

        async def go(number, due, kind, reader):
            if kind in KINDS:
                v = visits[reader]
                record, answers = await load(client, manifest["origin"], wires["pages"][kind], reader, tokens[reader], v[2], v[3], start, due)
                return kind, reader, record, answers, None
            if kind in ("feed", "discover"):
                session = sessions[reader] if kind == "feed" else (sessions[reader][0], [])
                record, rows, answers = await indexed.load(client, manifest["origin"], wires["main"][kind], session, reader, start, due)
                return kind, reader, record, answers, rows
            token = sessions[writers[number % len(writers)]][0]
            return kind, None, await mixed.write(client, manifest["origin"], token, kind, next(posts), start, due, new), None, None
        for number, (due, kind, reader) in enumerate(jobs):
            await asyncio.sleep(max(0, start + due - time.perf_counter()))
            tasks.append(asyncio.create_task(go(number, due, kind, reader)))
        done = await asyncio.gather(*tasks)
        finished, used = time.time(), stack.usage()
        records = []
        for kind, reader, record, answers, rows in done:
            record = {**record, "kind": kind, "ms": record.get("ms", 1000 * (record["done_s"] - record["due_s"]))}
            if kind in KINDS:
                # New posts from this run would change a search, so those answers are only checked alone.
                judge(visits[reader], record, [a for a in answers if "posts.words" not in (a[1] or {}).get("sql", "")], wanted)
            elif rows is not None:
                try:
                    if kind == "feed":
                        indexed.check_feed(reader, rows, answers, facts["feed"])
                    else:
                        mixed.check_board(rows, answers, facts["discover"], new)
                except ValueError as error:
                    record.update(ok=False, failure=f"wrong_answer: {error}")
            records.append(record)
        gone = 0
        for doc, token in new.items():
            answer = await client.post("/v3/delete", json={"token": token, "doc_id": doc}, headers={"Origin": manifest["origin"]})
            gone += answer.status_code == 200
    result = {"phase": name, "rates_per_s": rates, "wall_s": round(finished - wall, 2), **mixed.summarize(records, args.seconds),
              "cpu_s": {s: round(used[s]["cpu_s"] - usage[s]["cpu_s"], 1) for s in usage},
              "memory_bytes": {s: used[s]["memory_bytes"] for s in used}, "written": len(new), "deleted": gone}
    print("[rack] " + json.dumps(result), flush=True)
    if gone != len(new):
        raise SystemExit("some test writes were not deleted")
    return result


async def measure(args):
    host, chosen = rack_host.require(), rack_host.profile(args.profile)
    receipt = json.loads(args.receipt.read_bytes())
    manifest = json.loads((args.directory / "manifest.json").read_bytes())
    if not receipt.get("node_import_complete") or receipt["dataset_id"] != manifest["dataset_id"]:
        raise ValueError("a completed restore of this dataset is required")
    wire = json.loads(WIRE.read_bytes())
    stack = feed.Stack(receipt, chosen, args.workers)
    stack.boot()
    pool, phases = list(manifest["readers"][1:]), []

    def save():
        args.out.write_text(json.dumps({
            "host": host, "profile": chosen, "api_workers": args.workers, "dataset_id": manifest["dataset_id"],
            "accounts": manifest["recipe"].get("accounts"), "burst_seconds": args.seconds, "drain_check_s": feed.DRAIN_CHECK,
            "sources": provenance.sources(), "phases": phases,
            "scope": "Short bursts with the load generator on the same VM. Not sustained capacity."}, indent=1))
    for kind in args.kinds:
        for rate in (None, *args.rates):
            size = args.serial if rate is None else round(rate * args.seconds)
            readers, pool = pool[:size], pool[size:]
            name = f"{kind}-" + ("one-at-a-time" if rate is None else f"burst-{rate:g}")
            phases.append(await phase(stack, args, manifest, wire, name, plan_visits(stack, [kind] * size, readers), rate))
            save()
            if phases[-1]["failures"]:
                stack.boot()
        if args.biggest and kind in ("profile", "followers"):
            big = stack.sql("SELECT group_id FROM group_members WHERE endsWith(group_id,'/followers') GROUP BY group_id ORDER BY count() DESC LIMIT 1")
            person, readers, pool = big[0]["group_id"].split("/")[-2], pool[:args.serial], pool[args.serial:]
            phases.append(await phase(stack, args, manifest, wire, f"{kind}-most-followed-person", [(kind, r, person, WORDS[0]) for r in readers], None))
            save()
    if args.mixed:
        loads = [{kind: round(rate * share, 3) for kind, share in MIX.items()} for rate in args.mixed]
        need = [sum(k not in ("like", "post") for _, k in mixed.plan(rates, args.seconds)) + args.writers for rates in loads]
        facts = {"feed": feed.page_facts(stack, pool, sum(need))[0], "discover": discover.board_facts(stack, "balanced", time.time() * 1000)}
        targets, readers = mixed.like_targets(stack, facts), list(facts["feed"]["pages"])
        for rates, size in zip(loads, need):
            mine, readers = readers[:size], readers[size:]
            phases.append(await mixed_phase(stack, args, manifest, {"pages": wire, "main": json.loads(indexed.WIRE.read_bytes())}, mine, rates, facts, targets))
            save()
            stack.boot()
    failures = Counter(k for p in phases for k in p.get("failures", {}))
    print(f"[rack] done: {len(phases)} phases, {dict(failures)}", flush=True)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("directory", type=Path)
    parser.add_argument("--receipt", type=Path, required=True)
    parser.add_argument("--out", type=Path, required=True)
    parser.add_argument("--profile", choices=rack_host.PROFILES, default="16x32")
    parser.add_argument("--workers", type=int, default=4)
    parser.add_argument("--writers", type=int, default=40)
    parser.add_argument("--kinds", nargs="*", choices=KINDS, default=[])
    parser.add_argument("--serial", type=int, default=10)
    parser.add_argument("--rates", type=float, nargs="*", default=[])
    parser.add_argument("--biggest", action="store_true", help="also visit the most followed person")
    parser.add_argument("--mixed", type=float, nargs="*", default=[], help="feeds a second; the rest follows MIX")
    parser.add_argument("--seconds", type=float, default=60)
    parser.add_argument("--timeout", type=float, default=60)
    asyncio.run(measure(parser.parse_args()))


if __name__ == "__main__":
    main()
