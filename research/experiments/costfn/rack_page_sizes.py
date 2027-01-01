"""What a Discover visit costs at different page sizes, on the rack research VM.

Replays the recorded Discover requests with a smaller LIMIT. ``12+12`` loads a page of 12,
then the next 12. Every page must be the matching slice of the 50-post board, with the
like and comment counts worked out from the original tables.
"""
import argparse
import asyncio
import json
import time
from pathlib import Path

import httpx
import provenance
import rack_discover as discover
import rack_feed as feed
import rack_host
import rack_indexed as indexed

PLANS = {"50": [50], "12": [12], "12+12": [12, 12], "6": [6], "6+6": [6, 6]}


def page(requests, size, offset):
    """The app's requests for one page: each list gives up to the last post needed."""
    first = json.loads(json.dumps(requests[0]))
    sql = first["payload"]["sql"]
    body, tail = sql.removesuffix("LIMIT 50"), f"LIMIT {size}" + (f" OFFSET {offset}" if offset else "")
    if body == sql or body.count("LIMIT 50)") != 2:
        raise ValueError("the recorded board request changed")
    first["payload"]["sql"] = body.replace("LIMIT 50)", f"LIMIT {size + offset})") + tail
    return [first, *requests[1:]]


async def visit(client, origin, requests, sizes, session, reader, start, due):
    pages, offset = [], 0
    for size in sizes:
        record, rows, answers = await indexed.load(client, origin, page(requests, size, offset), session, reader, start, due)
        pages.append((record, rows, answers, offset, size))
        offset += size
        if not record["ok"]:
            break
    return pages


def check(pages, board, facts):
    for record, rows, answers, offset, size in pages:
        if not record["ok"]:
            return record["failure"]
        if [row["doc_id"] for row in rows] != board[offset:offset + size]:
            return "wrong_answer: posts or order"
        likes, comments = indexed.counts(answers)
        for row in rows:
            post = facts["posts"][row["doc_id"]]
            if (likes[row["doc_id"]], comments[row["doc_id"]]) != (int(post["likes"]), int(post["comments"])):
                return "wrong_answer: counts"
    return None


async def measure(args):
    host, chosen = rack_host.require(), rack_host.profile(args.profile)
    receipt = json.loads(args.receipt.read_bytes())
    manifest = json.loads((args.directory / "manifest.json").read_bytes())
    requests = json.loads(indexed.WIRE.read_bytes())["discover"]
    stack = feed.Stack(receipt, chosen, 4)
    stack.boot()
    facts, pool, phases = discover.board_facts(stack, "balanced", time.time() * 1000), iter(manifest["readers"][1:]), []
    count = round(args.rate * args.seconds)
    async with httpx.AsyncClient(base_url=receipt["api"], timeout=60, trust_env=False,
                                 limits=httpx.Limits(max_connections=None, max_keepalive_connections=256)) as client:
        async def sign_in(reader):
            answer = await client.post("/v3/login", json={"username": reader, "password": manifest["password"], "site": "costfn"})
            answer.raise_for_status()
            return answer.json()["token"], []
        reader = next(pool)
        _, rows, answers = await indexed.load(client, manifest["origin"], requests, await sign_in(reader), reader, time.perf_counter(), 0)
        indexed.check_board(rows, answers, facts)
        board = [row["doc_id"] for row in rows]
        for turn in range(args.repeats):
            for name, sizes in (PLANS if turn % 2 == 0 else dict(reversed(PLANS.items()))).items():
                readers = [next(pool) for _ in range(count)]
                sessions = [await sign_in(r) for r in readers]
                usage, start = stack.usage(), time.perf_counter()
                tasks = []
                for who, session, due in zip(readers, sessions, feed.arrivals(count, args.rate)):
                    await asyncio.sleep(max(0, start + due - time.perf_counter()))
                    tasks.append(asyncio.create_task(visit(client, manifest["origin"], requests, sizes, session, who, start, due)))
                visits = await asyncio.gather(*tasks)
                used = stack.usage()
                failures = [f for f in (check(v, board, facts) for v in visits) if f]
                shown = [1000 * (v[0][0]["done_s"] - v[0][0]["due_s"]) for v in visits if v[0][0]["ok"]]
                first = [v[0][0]["page_ms"] for v in visits if v[0][0]["page_ms"]]
                phases.append({"plan": name, "turn": turn, "visits": count, "rate_per_s": args.rate, "failures": failures,
                               "posts_ms": {p: round(feed.percentile(first, p)) for p in (50, 95)},
                               "first_page_done_ms": {p: round(feed.percentile(shown, p)) for p in (50, 95)},
                               "cpu_s_per_visit": {s: round((used[s]["cpu_s"] - usage[s]["cpu_s"]) / count, 3) for s in ("api", "clickhouse")}})
                print("[rack] " + json.dumps(phases[-1]), flush=True)
                args.out.write_text(json.dumps({"host": host, "profile": chosen, "dataset_id": manifest["dataset_id"],
                                                "accounts": manifest["recipe"].get("accounts"), "seconds": args.seconds,
                                                "sources": provenance.sources(), "phases": phases}, indent=1))


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("directory", type=Path)
    parser.add_argument("--receipt", type=Path, required=True)
    parser.add_argument("--out", type=Path, required=True)
    parser.add_argument("--profile", choices=rack_host.PROFILES, default="16x32")
    parser.add_argument("--rate", type=float, default=3)
    parser.add_argument("--seconds", type=float, default=60)
    parser.add_argument("--repeats", type=int, default=2)
    asyncio.run(measure(parser.parse_args()))


if __name__ == "__main__":
    main()
