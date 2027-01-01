"""Real Social Discover loads against ordinary web10 on the rack research VM.

Covers what a signed-in person opens: the post board (Newest and Balanced) and
the People and Groups directories (Popular and Newest). Each load sends the
request that paints the screen, then the follow-ups the app sends after it.
Expected answers come from separate SQL. A slow or failed load is a result.
"""
import argparse
import asyncio
import json
import math
import time
from collections import Counter
from datetime import UTC, datetime
from pathlib import Path

import core_feed
import httpx
import provenance
import rack_feed as feed
import rack_host
from smoke_realism import literals, timestamp_ms

DISCOVER = feed.DISCOVER
PROVIDER = DISCOVER.split("/groups/")[0]
BOARD, DIRECTORY = 50, 20
# The app counts Discover likes and comments from this many recent documents.
RECENT = 2000
# lib/powerMean.ts: the Balanced preset after knobStateToSort.
BALANCED = {"recency": 2, "likes": 0.6, "comments": 0.4, "half_life_ms": 86400000, "character": 0}
SURFACES = ("board-newest", "board-balanced", "people-popular", "people-newest", "groups-popular", "groups-newest")
GIVE_UP = 3


def followers(username):
    return f"{PROVIDER}/groups/users/{username}/followers"


def score(age_ms, likes, comments):
    """Balanced, written from the app's formula rather than the node's SQL."""
    def floor(value):
        return max(0.05, min(1, value))
    signals = ((BALANCED["recency"], math.exp(-age_ms / BALANCED["half_life_ms"])),
               (BALANCED["likes"], math.log1p(likes) / (1 + math.log1p(likes))),
               (BALANCED["comments"], 0.5 * math.log1p(comments) / (1 + 0.5 * math.log1p(comments))))
    return math.exp(sum(w * math.log(floor(x)) for w, x in signals) / sum(w for w, _ in signals))


def first_request(surface, token):
    kind, order = surface.split("-")
    if kind == "board":
        body = {"service": "posts", "groups": [DISCOVER], "limit": BOARD, "offset": 0, "surface": "discover", "token": token}
        return "POST", "/v3/read", {**body, "sort": BALANCED} if order == "balanced" else body
    if kind == "people":
        return "POST", "/v3/users/directory", {"limit": DIRECTORY, "offset": 0, "sort": order, "token": token}
    return "GET", f"/v3/groups/directory?limit={DIRECTORY}&offset=0&sort={order}", None


def board_followups(rows, reader, token):
    ids = [row["doc_id"] for row in rows]
    authors = sorted({row["author_key"] for row in rows})
    face = {"bodyField": "body", "mediaField": "avatar_ref", "urlField": "avatar_url"}
    return {
        "reactions": ("/v3/read", {"service": "reactions", "groups": [DISCOVER], "limit": RECENT, "token": token}),
        "comments": ("/v3/read", {"service": "comments", "groups": [DISCOVER], "limit": RECENT, "token": token}),
        "reposts": ("/v3/query", {"sql": "SELECT JSONExtractString(body, 'repost_of') AS repost_of, "
                    "count(DISTINCT doc_id) AS n FROM posts WHERE JSONExtractString(body, 'repost_of') IN "
                    f"({literals(ids)}) GROUP BY JSONExtractString(body, 'repost_of')", "groups": [DISCOVER], "token": token}),
        "own_posts": ("/v3/read", {"service": "posts", "groups": [followers(reader)], "token": token}),
        "views": ("/v3/contentViews", {"service": "posts", "doc_ids": ids, "groups": [DISCOVER], "token": token}),
        "faces": ("/v3/query", {"sql": "SELECT author_key AS author_key, body AS body FROM profile "
                  f"WHERE author_key IN ({literals(authors)}) QUALIFY row_number() OVER "
                  "(PARTITION BY author_key ORDER BY created_at DESC) = 1",
                  "groups": [followers(a) for a in authors], "prepare": {"face": face}, "token": token}),
    }


def check_board(rows, want, order):
    """Ties have no single right order, so compare the ranked values."""
    if len(rows) != len(want["ranked"]) or len({row["doc_id"] for row in rows}) != len(rows):
        raise ValueError("wrong number of posts")
    for row in rows:
        post = want["posts"].get(row["doc_id"])
        if post is None:
            raise ValueError("post outside the expected top of the board")
        if row["author_key"] != post["author_key"] or timestamp_ms(row["created_at"]) != int(post["ms"]):
            raise ValueError("wrong author or time")
    got = [int(want["posts"][row["doc_id"]]["ms"]) if order == "newest"
           else round(want["posts"][row["doc_id"]]["score"], 9) for row in rows]
    if got != want["ranked"]:
        raise ValueError("wrong order")


def shown_counts(rows, answers, want):
    """What the app would display, against the exact totals."""
    likes = Counter(d["ref_value"] for d in answers["reactions"] if feed.as_object(d["body"]).get("type") == "like")
    comments = Counter(feed.as_object(d["body"]).get("post_id") for d in answers["comments"])
    posts = [want["posts"][row["doc_id"]] for row in rows]
    return {"posts": len(rows),
            "posts_with_wrong_counts": sum(likes[p["doc_id"]] != int(p["likes"]) or comments[p["doc_id"]] != int(p["comments"])
                                           for p in posts),
            "likes_shown": sum(likes[p["doc_id"]] for p in posts), "likes_true": sum(int(p["likes"]) for p in posts),
            "comments_shown": sum(comments[p["doc_id"]] for p in posts), "comments_true": sum(int(p["comments"]) for p in posts)}


def check_directory(kind, answer, want):
    if kind == "people":
        got = [(row["username"], int(row["follower_count"])) for row in answer["users"]]
    else:
        got = [(row["group_id"], int(row["member_count"])) for row in answer["groups"]]
    if got != want:
        raise ValueError("wrong directory page")


def board_facts(stack, order, now_ms):
    """The expected page plus every post tied with its last place."""
    base = (f"FROM documents FINAL WHERE deleted=0 AND collection_name='posts' AND doc_id IN "
            f"(SELECT doc_id FROM doc_groups FINAL WHERE deleted=0 AND group_id='{DISCOVER}' "
            "AND doc_id IN (SELECT doc_id FROM documents WHERE collection_name='posts'))")
    counts = ("SELECT ref_value, countIf(collection_name='reactions') AS likes, countIf(collection_name='comments') AS comments "
              "FROM documents FINAL WHERE deleted=0 AND collection_name IN ('reactions','comments')")
    fields = "doc_id, author_key, toUnixTimestamp64Milli(created_at) AS ms"
    if order == "newest":
        posts = stack.sql(f"SELECT {fields} {base} ORDER BY ms DESC LIMIT {BOARD} WITH TIES")
        ranked = [int(post["ms"]) for post in posts]
    else:
        # Recency only matters above the 0.05 floor; below it the order is by counts alone.
        posts = stack.sql(f"""SELECT p.doc_id AS doc_id, p.author_key AS author_key, p.ms AS ms,
            e.likes AS likes, e.comments AS comments FROM (SELECT {fields} {base}) p
            LEFT JOIN ({counts} AND ref_value!='' GROUP BY ref_value) e ON e.ref_value=p.doc_id
            ORDER BY 0.6*log(greatest(0.05, log1p(likes)/(1+log1p(likes))))
                + 0.4*log(greatest(0.05, 0.5*log1p(comments)/(1+0.5*log1p(comments)))) DESC LIMIT {BOARD} WITH TIES""")
        newest = int(stack.sql(f"SELECT max(toUnixTimestamp64Milli(created_at)) AS ms {base}")[0]["ms"])
        if math.exp(-(now_ms - newest) / BALANCED["half_life_ms"]) >= 0.05:
            raise ValueError("dataset is too recent for a fixed expected order")
        for post in posts:
            post["score"] = score(now_ms - int(post["ms"]), int(post["likes"]), int(post["comments"]))
        ranked = sorted((round(post["score"], 9) for post in posts), reverse=True)
    # Exact totals on the board. The ranking above counted every group, which can only be higher,
    # so equal totals for the top posts also prove the ranking.
    wanted = literals([post["doc_id"] for post in posts])
    exact = {row["ref_value"]: row for row in stack.sql(
        f"{counts} AND ref_value IN ({wanted}) AND doc_id IN (SELECT doc_id FROM doc_groups FINAL WHERE deleted=0 "
        f"AND group_id='{DISCOVER}' AND doc_id IN (SELECT doc_id FROM documents WHERE ref_value IN ({wanted}))) "
        "GROUP BY ref_value")}
    for post in posts:
        for field in ("likes", "comments"):
            total = int(exact.get(post["doc_id"], {}).get(field, 0))
            if order == "balanced" and int(post[field]) != total:
                raise ValueError("engagement outside the board changes the expected order")
            post[field] = total
    return {"posts": {post["doc_id"]: post for post in posts}, "ranked": ranked[:BOARD]}


def directory_facts(stack, surface, readers):
    kind, order = surface.split("-")
    if kind == "groups":
        rank = "n DESC, group_id" if order == "popular" else "born DESC, group_id"
        page = stack.sql(f"""SELECT c.group_id AS group_id, m.n AS n, c.created_at AS born
            FROM (SELECT group_id, created_at FROM group_contracts FINAL WHERE deleted=0 AND discoverable=1) c
            LEFT JOIN (SELECT group_id, count() AS n FROM group_members FINAL WHERE deleted=0 GROUP BY group_id) m
            ON m.group_id=c.group_id ORDER BY {rank} LIMIT {DIRECTORY}""")
        return dict.fromkeys(readers, [(row["group_id"], int(row["n"])) for row in page])
    # This dataset has no public grants, so a reader sees the people they follow and themselves.
    rows = stack.sql(f"""WITH mine AS (SELECT member_key, group_id FROM group_members FINAL WHERE deleted=0
            AND endsWith(group_id,'/followers') AND member_key IN ({literals(readers)}))
        SELECT mine.member_key AS reader, mine.group_id AS group_id, m.n AS n FROM mine
        INNER JOIN (SELECT group_id, count() AS n FROM group_members FINAL WHERE deleted=0
            AND group_id IN (SELECT group_id FROM mine) GROUP BY group_id) m ON m.group_id=mine.group_id""")
    pages = {reader: [] for reader in readers}
    for row in rows:
        pages[row["reader"]].append((row["group_id"].split("/")[-2], int(row["n"])))
    # Every synthetic account has the same creation time, so Newest falls back to the name.
    by = (lambda item: (-item[1], item[0])) if order == "popular" else (lambda item: item[0])
    return {reader: sorted(set(found), key=by)[:DIRECTORY] for reader, found in pages.items()}


async def load(client, origin, surface, reader, token, start, due):
    began = time.perf_counter()
    record = {"due_s": due, "lag_ms": (began - start - due) * 1000, "ok": False, "failure": None,
              "page_ms": None, "followup_failures": {}, "faces_denied": False}

    async def send(method, path, body):
        answer = await client.request(method, path, json=body, headers={"Origin": origin})
        if answer.status_code != 200:
            raise RuntimeError(f"http_{answer.status_code}")
        return answer.json()

    async def optional(name, path, body):
        """The app hides a failed follow-up and shows zeros or a blank face."""
        try:
            return name, await send("POST", path, body)
        except httpx.TimeoutException:
            record["followup_failures"][name] = "client_timeout"
        except httpx.HTTPError:
            record["followup_failures"][name] = "connection_error"
        except RuntimeError as error:
            # Profiles here are followers-only, so a reader who follows none of these authors is denied.
            if name == "faces" and str(error) == "http_403":
                record["faces_denied"] = True
            else:
                record["followup_failures"][name] = str(error)
        return name, None

    page, answers = None, {}
    try:
        page = await send(*first_request(surface, token))
        record["page_ms"] = (time.perf_counter() - began) * 1000
        if surface.startswith("board"):
            answers = dict(await asyncio.gather(*(optional(name, *item) for name, item in
                                                  board_followups(page, reader, token).items())))
        elif surface.startswith("people"):
            _, mine = await optional("my_groups", "/v3/groups/list", {"token": token})
            if mine:
                gate = asyncio.Semaphore(6)

                async def members(user):
                    async with gate:
                        return await optional("mutuals", "/v3/groups/members/list",
                                              {"group_id": followers(user["username"]), "token": token})
                await asyncio.gather(*(members(user) for user in page["users"]))
        record["ok"] = not record["followup_failures"]
        if record["followup_failures"]:
            record["failure"] = "followup"
    except httpx.TimeoutException:
        record["failure"] = "client_timeout"
    except httpx.HTTPError:
        record["failure"] = "connection_error"
    except RuntimeError as error:
        record["failure"] = str(error)
    record["done_s"] = time.perf_counter() - start
    return record, page, answers


def judge(surface, reader, record, page, answers, want, before, after):
    if page is None:
        return
    kind, order = surface.split("-")
    try:
        if kind == "board":
            check_board(page, want, order)
            if answers.get("reactions") is not None and answers.get("comments") is not None:
                record["shown_counts"] = shown_counts(page, answers, want)
            if answers.get("views") is not None:
                for row in page:
                    for field in ("impressions", "reach"):
                        low, high = (int(v.get(row["doc_id"], {}).get(field, 0)) for v in (before, after))
                        if not low <= answers["views"].get(row["doc_id"], {}).get(field, 0) <= high:
                            raise ValueError("views outside the observed range")
        else:
            check_directory(kind, page, want[reader])
    except ValueError as error:
        record.update(ok=False, failure="wrong_answer: " + str(error))


async def phase(stack, args, manifest, surface, readers, rate):
    """rate None is one load at a time, stopping after repeated failures."""
    name = f"{surface}-" + ("one-at-a-time" if rate is None else f"burst-{rate:g}")
    print(f"[rack] {name}: preparing", flush=True)
    kind, order = surface.split("-")
    want = board_facts(stack, order, time.time() * 1000) if kind == "board" else directory_facts(stack, surface, readers)
    docs = sorted(want["posts"]) if kind == "board" else []
    before = feed.views(stack, docs)
    limits = httpx.Limits(max_connections=None, max_keepalive_connections=256)
    async with httpx.AsyncClient(base_url=stack.receipt["api"], timeout=args.timeout, limits=limits, trust_env=False) as client:
        tokens = {}
        for reader in readers:
            answer = await client.post("/v3/login", json={"username": reader, "password": manifest["password"], "site": "costfn"})
            answer.raise_for_status()
            tokens[reader] = answer.json()["token"]
        usage, wall, start = stack.usage(), time.time(), time.perf_counter()
        if rate is None:
            results = []
            for reader in readers:
                results.append(await load(client, manifest["origin"], surface, reader, tokens[reader], start,
                                          time.perf_counter() - start))
                if len(results) >= GIVE_UP and all(page is None for _, page, _ in results[-GIVE_UP:]):
                    break
        else:
            tasks = []
            for reader, due in zip(readers, feed.arrivals(len(readers), rate)):
                await asyncio.sleep(max(0, start + due - time.perf_counter()))
                tasks.append(asyncio.create_task(load(client, manifest["origin"], surface, reader, tokens[reader], start, due)))
            results = await asyncio.gather(*tasks)
    done, used = time.time(), stack.usage()
    # A timed-out request keeps running on the server. End it so it is logged here, not in the next phase.
    stack.run("exec", "-T", "clickhouse", "clickhouse-client", "--user", "web10", "--password", "web10",
              "--query", "KILL QUERY WHERE query_id != queryID() AND interface = 2 AND query_kind = 'Select' SYNC")
    after = feed.views(stack, docs)
    loads = []
    for reader, (record, page, answers) in zip(readers, results):
        judge(surface, reader, record, page, answers, want, before, after)
        loads.append(record)
    window = len(readers) / rate if rate else done - wall
    native = stack.native(wall, time.time())
    summary = feed.summarize(loads, window)
    summary["load_ms"] = summary.pop("feed_ms")
    painted = [load["page_ms"] for load in loads if load["page_ms"] is not None]
    result = {"phase": name, "surface": surface, "rate_per_s": rate, "planned": len(readers),
              "started_utc": datetime.fromtimestamp(wall, UTC).isoformat(), "wall_s": round(done - wall, 2), **summary,
              "painted": len(painted), "painted_ms": {f"p{s}": feed.percentile(painted, s) for s in (50, 95)},
              "followup_failures": dict(Counter(f"{k}: {v}" for load in loads for k, v in load["followup_failures"].items())),
              "faces_denied": sum(load["faces_denied"] for load in loads),
              "shown_counts": next((load["shown_counts"] for load in loads if "shown_counts" in load), None),
              "cpu_s": {s: round(used[s]["cpu_s"] - usage[s]["cpu_s"], 2) for s in usage},
              "memory_bytes": {s: used[s]["memory_bytes"] for s in used},
              "oom_kills": {s: used[s]["oom_kills"] - usage[s]["oom_kills"] for s in usage},
              "clickhouse_calls": sum(int(row["calls"]) for row in native),
              "clickhouse_failed": sum(int(row["failed"]) for row in native),
              "clickhouse_rows": sum(int(row["rows"]) for row in native),
              "clickhouse_bytes": sum(int(row["bytes"]) for row in native), "queries": native}
    (args.out / f"{name}.json").write_text(json.dumps({**result, "loads": loads}, indent=1))
    print("[rack] " + json.dumps({k: v for k, v in result.items() if k != "queries"}), flush=True)
    return result


async def measure(args):
    host = rack_host.require()
    chosen = rack_host.profile(args.profile)
    receipt = json.loads(args.receipt.read_bytes())
    manifest = json.loads((args.directory / "manifest.json").read_bytes())
    if not receipt.get("node_import_complete") or receipt["dataset_id"] != manifest["dataset_id"]:
        raise ValueError("a completed restore of this dataset is required")
    core_feed.wire()
    args.out.mkdir(parents=True, exist_ok=False)
    stack = feed.Stack(receipt, chosen, args.workers)
    pool, phases = list(manifest["readers"][1:]), []
    stack.boot()
    for surface in args.surfaces:
        for rate in (None, *args.rates):
            size = args.serial if rate is None else round(rate * args.seconds)
            if size > len(pool):
                raise ValueError("not enough unused readers")
            readers, pool = pool[:size], pool[size:]
            phases.append(await phase(stack, args, manifest, surface, readers, rate))
            if phases[-1]["failures"]:
                stack.boot()  # clears abandoned work from the API workers
            if not phases[-1]["painted"]:
                break
    summary = {"host": host, "profile": chosen, "api_workers": args.workers, "dataset_id": manifest["dataset_id"],
               "accounts": manifest["recipe"].get("accounts"), "engine": stack.sql("SELECT version() AS v")[0]["v"],
               "burst_seconds": args.seconds, "drain_check_s": feed.DRAIN_CHECK, "client_timeout_s": args.timeout,
               "sources": provenance.sources(), "phases": phases,
               "scope": "Short first-use loads with the load generator on the same VM. Not sustained capacity."}
    (args.out / "summary.json").write_text(json.dumps(summary, indent=1))
    return summary


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("directory", type=Path, help="dataset directory with manifest.json")
    parser.add_argument("--receipt", type=Path, required=True, help="restore_realism.py --rack receipt")
    parser.add_argument("--out", type=Path, required=True)
    parser.add_argument("--profile", choices=rack_host.PROFILES, default="16x32")
    parser.add_argument("--workers", type=int, default=4, help="API workers; production uses 4")
    parser.add_argument("--surfaces", nargs="+", choices=SURFACES, default=SURFACES)
    parser.add_argument("--serial", type=int, default=10, help="loads run one at a time first")
    parser.add_argument("--rates", type=float, nargs="*", default=[], help="loads per second, one burst each")
    parser.add_argument("--seconds", type=float, default=60)
    parser.add_argument("--timeout", type=float, default=60)
    asyncio.run(measure(parser.parse_args()))


if __name__ == "__main__":
    main()
