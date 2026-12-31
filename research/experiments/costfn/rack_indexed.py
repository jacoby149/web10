"""Social's feed and Discover board through fast indexes, on the rack research VM.

Replays the requests in ``social-indexed-wire-v1.json``, which a Social test
records from the real app and library. Expected answers are the ones the plain
runners use, so both paths are held to the same standard.
"""
import argparse
import asyncio
import json
import time
from collections import Counter
from datetime import UTC, datetime
from pathlib import Path

import httpx
import provenance
import rack_discover as discover
import rack_feed as feed
import rack_host
from smoke_realism import literals, timestamp_ms

WIRE = Path(__file__).resolve().parent / "evidence/social-indexed-wire-v1.json"
INDEXES = {"reactions": {"by_target": {"by": ["ref_value", "type"]}}, "comments": {"by_post": {"by": ["post_id"]}},
           "posts": {"by_repost": {"by": ["repost_of"]}}}  # and Social's ranking, posts.hot


def fill(request, reader, token, groups, rows):
    """Put one reader, their groups and the page's own rows into a recorded request."""
    body = json.loads(json.dumps(request["payload"]).replace("__READER__", reader))
    body["token"] = token
    ids = [row["doc_id"] for row in rows]
    authors = list(dict.fromkeys(row["author_key"] for row in rows))
    if "sql" in body:
        body["sql"] = (body["sql"].replace("'__POST_0__', '__POST_1__'", literals(ids) if ids else "''")
                       .replace("'__AUTHOR_0__', '__AUTHOR_1__'", literals(authors) if authors else "''"))
    if "doc_ids" in body:
        body["doc_ids"] = ids
    scope = []
    for group in body["groups"]:
        if "__FOLLOWED__" in group:
            scope += groups
        elif "__AUTHOR_0__" in group:
            scope += [discover.followers(author) for author in authors]
        elif "__AUTHOR_1__" not in group:
            scope.append(group)
    body["groups"] = list(dict.fromkeys(scope))
    if "__" in json.dumps({k: v for k, v in body.items() if k != "token"}):
        raise ValueError("a recorded placeholder was not filled")
    return request["path"], body


def counts(answers):
    """The like and comment numbers the app would show."""
    likes, comments = Counter(), Counter()
    for path, body, answer in answers:
        if "by_target_totals" in body.get("sql", ""):
            for row in answer["rows"]:
                if row["type"] == "like":
                    likes[row["ref_value"]] += int(row["n"])
        elif "by_post_totals" in body.get("sql", ""):
            for row in answer["rows"]:
                comments[row["post_id"]] += int(row["n"])
    return likes, comments


def check_views(answers, before, after):
    for path, _, answer in answers:
        if path == "/v3/contentViews":
            for doc in after:
                for field in ("impressions", "reach"):
                    low, high = (int(v.get(doc, {}).get(field, 0)) for v in (before, after))
                    if doc in answer and not low <= answer[doc][field] <= high:
                        raise ValueError("views outside the observed range")


def check_feed(reader, rows, answers, facts):
    scope = set(facts["groups"][reader])
    if [row["doc_id"] for row in rows] != facts["pages"][reader]:
        raise ValueError("wrong posts or order")
    likes, comments = counts(answers)
    profiles = {row["author_key"]: feed.as_object(row["body"]) for _, body, answer in answers
                if "FROM profile" in body.get("sql", "") for row in answer["rows"]}
    for row in rows:
        want = facts["posts"][row["doc_id"]]
        if row["author_key"] != want["author_key"] or feed.as_object(row["body"]) != json.loads(want["body"]):
            raise ValueError("wrong author or body")
        if timestamp_ms(row["created_at"]) != int(want["ms"]) or row["group_id"] not in scope:
            raise ValueError("wrong time or group")
        if profiles.get(row["author_key"]) != facts["profiles"][want["author_key"]]:
            raise ValueError("wrong profile")
        # A post in two of the reader's groups counts each link, as the plain follow-up does not.
        links = Counter()
        for item in facts["engagement"].get(row["doc_id"], ()):
            links[item["kind"]] += int(item["n"]) * len((scope | {discover.DISCOVER}).intersection(item["groups"]))
        if likes[row["doc_id"]] != links["like"] or comments[row["doc_id"]] != links["comment"]:
            raise ValueError("wrong counts")


def ranked_facts(stack):
    """The Balanced page worked out from the original tables with real ages: a weighted
    mean of likes and comments, cooling by e^-2 a day. Written apart from the app's text."""
    inside = f"doc_id IN (SELECT doc_id FROM doc_groups FINAL WHERE deleted=0 AND group_id='{discover.DISCOVER}')"
    posts = stack.sql(f"""SELECT p.doc_id AS doc_id, p.author_key AS author_key, p.ms AS ms, e.likes AS likes,
            e.comments AS comments, 0.6*log1p(likes) + 0.4*log1p(comments)
                - 2 * (toUnixTimestamp64Milli(now64(3)) - ms) / 86400000 AS score
        FROM (SELECT doc_id, author_key, toUnixTimestamp64Milli(created_at) AS ms FROM documents FINAL WHERE deleted=0
            AND collection_name='posts' AND NOT hasAny(tags, ['ad', 'product']) AND {inside}) p
        LEFT JOIN (SELECT ref_value, countIf(collection_name='reactions' AND JSONExtractString(body, 'type')='like') AS likes,
            countIf(collection_name='comments') AS comments FROM documents FINAL WHERE deleted=0
            AND collection_name IN ('reactions', 'comments') AND ref_value!='' GROUP BY ref_value) e
        ON e.ref_value=p.doc_id ORDER BY score DESC LIMIT {discover.BOARD} WITH TIES""")
    top = max(float(post["score"]) for post in posts)
    for post in posts:
        post["score"] = float(post["score"]) - top  # the same at any hour
    ranked = sorted((round(post["score"], 9) for post in posts), reverse=True)[:discover.BOARD]
    return {"posts": {post["doc_id"]: post for post in posts}, "ranked": ranked}


def check_board(rows, answers, want):
    discover.check_board(rows, want, "balanced")
    likes, comments = counts(answers)
    for row in rows:
        post = want["posts"][row["doc_id"]]
        if likes[row["doc_id"]] != int(post["likes"]) or comments[row["doc_id"]] != int(post["comments"]):
            raise ValueError("wrong counts")


async def load(client, origin, requests, session, reader, start, due):
    token, groups = session
    began = time.perf_counter()
    record = {"due_s": due, "lag_ms": (began - start - due) * 1000, "ok": False, "failure": None, "page_ms": None}

    async def send(request, rows):
        path, body = fill(request, reader, token, groups, rows)
        answer = await client.post(path, json=body, headers={"Origin": origin})
        if answer.status_code == 403 and "FROM profile" in body.get("sql", ""):
            return path, body, {"rows": []}  # followers-only profiles in this data set
        if answer.status_code != 200:
            raise RuntimeError(f"http_{answer.status_code}")
        return path, body, answer.json()

    rows = answers = None
    try:
        _, _, page = await send(requests[0], [])
        record["page_ms"] = (time.perf_counter() - began) * 1000
        if not page["rows"]:
            raise RuntimeError("empty_page")
        answers = await asyncio.gather(*(send(request, page["rows"]) for request in requests[1:]))
        rows, record["ok"] = page["rows"], True
    except httpx.TimeoutException:
        record["failure"] = "client_timeout"
    except httpx.HTTPError:
        record["failure"] = "connection_error"
    except RuntimeError as error:
        record["failure"] = str(error)
    record["done_s"] = time.perf_counter() - start
    return record, rows, answers


async def phase(stack, args, manifest, kind, requests, readers, rate, facts):
    name = f"{kind}-" + ("one-at-a-time" if rate is None else f"burst-{rate:g}")
    print(f"[rack] {name}", flush=True)
    docs = (sorted({d for r in readers for d in facts["pages"][r]}) if kind == "feed" else sorted(facts["posts"]))
    before = feed.views(stack, docs)
    limits = httpx.Limits(max_connections=None, max_keepalive_connections=256)
    async with httpx.AsyncClient(base_url=stack.receipt["api"], timeout=args.timeout, limits=limits, trust_env=False) as client:
        if kind == "feed":
            sessions, listing = await feed.sign_in(client, manifest, readers, facts)
        else:
            sessions, listing = {}, None
            for reader in readers:
                answer = await client.post("/v3/login", json={"username": reader, "password": manifest["password"], "site": "costfn"})
                answer.raise_for_status()
                sessions[reader] = answer.json()["token"], []
        usage, wall, start = stack.usage(), time.time(), time.perf_counter()
        if rate is None:
            results = [await load(client, manifest["origin"], requests, sessions[reader], reader, start,
                                  time.perf_counter() - start) for reader in readers]
        else:
            tasks = []
            for reader, due in zip(readers, feed.arrivals(len(readers), rate)):
                await asyncio.sleep(max(0, start + due - time.perf_counter()))
                tasks.append(asyncio.create_task(load(client, manifest["origin"], requests, sessions[reader], reader, start, due)))
            results = await asyncio.gather(*tasks)
    done, used = time.time(), stack.usage()
    after = feed.views(stack, docs)
    loads = []
    for reader, (record, rows, answers) in zip(readers, results):
        if rows is not None:
            try:
                if kind == "feed":
                    check_feed(reader, rows, answers, facts)
                else:
                    check_board(rows, answers, facts)
                check_views(answers, before, after)
            except ValueError as error:
                record.update(ok=False, failure="wrong_answer: " + str(error))
        loads.append(record)
    native = stack.native(wall, done)
    summary = feed.summarize(loads, len(readers) / rate if rate else done - wall)
    summary["load_ms"] = summary.pop("feed_ms")
    result = {"phase": name, "rate_per_s": rate, "started_utc": datetime.fromtimestamp(wall, UTC).isoformat(),
              "group_list_status": listing, "wall_s": round(done - wall, 2), **summary,
              "cpu_s": {s: round(used[s]["cpu_s"] - usage[s]["cpu_s"], 2) for s in usage},
              "memory_bytes": {s: used[s]["memory_bytes"] for s in used},
              "oom_kills": {s: used[s]["oom_kills"] - usage[s]["oom_kills"] for s in usage},
              "clickhouse_rows": sum(int(row["rows"]) for row in native),
              "clickhouse_bytes": sum(int(row["bytes"]) for row in native), "queries": native}
    (args.out / f"{name}.json").write_text(json.dumps({**result, "loads": loads}, indent=1))
    print("[rack] " + json.dumps({k: v for k, v in result.items() if k != "queries"}), flush=True)
    return result


async def measure(args):
    host, chosen = rack_host.require(), rack_host.profile(args.profile)
    receipt = json.loads(args.receipt.read_bytes())
    manifest = json.loads((args.directory / "manifest.json").read_bytes())
    if not receipt.get("node_import_complete") or receipt["dataset_id"] != manifest["dataset_id"]:
        raise ValueError("a completed restore of this dataset is required")
    wire = json.loads(WIRE.read_bytes())
    args.out.mkdir(parents=True, exist_ok=False)
    stack = feed.Stack(receipt, chosen, args.workers)
    stack.boot()
    state = {r["name"]: r["value"] for r in stack.sql("SELECT name, argMax(value, updated_at) AS value FROM index_state GROUP BY name")}
    waiting = [k for k, v in state.items() if (k in ("builtin", "memberships") or k.startswith("index:")) and v != "ready"]
    if waiting or not {"builtin", "memberships"} <= state.keys():
        raise ValueError(f"indexes are not ready: {waiting}")
    sizes = [args.serial, *(round(rate * args.seconds) for rate in args.rates)]
    pool, phases = manifest["readers"][1:], []
    for kind in args.kinds:
        if kind == "feed":
            facts, _ = feed.page_facts(stack, pool, sum(sizes))
            people = list(facts["pages"])
        else:
            facts, people = ranked_facts(stack), list(pool)
        for rate, size in zip((None, *args.rates), sizes):
            if size > len(people):
                raise ValueError("not enough unused readers")
            readers, people = people[:size], people[size:]
            phases.append(await phase(stack, args, manifest, kind, wire[kind], readers, rate, facts))
            if phases[-1]["failures"]:
                stack.boot()
    summary = {"host": host, "profile": chosen, "api_workers": args.workers, "dataset_id": manifest["dataset_id"],
               "accounts": manifest["recipe"].get("accounts"), "engine": stack.sql("SELECT version() AS v")[0]["v"],
               "burst_seconds": args.seconds, "drain_check_s": feed.DRAIN_CHECK, "client_timeout_s": args.timeout,
               "sources": provenance.sources(), "phases": phases,
               "scope": "Short first-use loads with the load generator on the same VM. Not sustained capacity."}
    (args.out / "summary.json").write_text(json.dumps(summary, indent=1))


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("directory", type=Path, help="dataset directory with manifest.json")
    parser.add_argument("--receipt", type=Path, required=True)
    parser.add_argument("--out", type=Path, required=True)
    parser.add_argument("--profile", choices=rack_host.PROFILES, default="16x32")
    parser.add_argument("--workers", type=int, default=4)
    parser.add_argument("--kinds", nargs="+", choices=("feed", "discover"), default=("feed", "discover"))
    parser.add_argument("--serial", type=int, default=10)
    parser.add_argument("--rates", type=float, nargs="*", default=[])
    parser.add_argument("--seconds", type=float, default=60)
    parser.add_argument("--timeout", type=float, default=60)
    asyncio.run(measure(parser.parse_args()))


if __name__ == "__main__":
    main()
