"""Feeds, Discover, likes and posts at the same time, on the rack research VM.

The other runners send one kind of request. This one offers all of them through the
real API for a minute, and checks every page as they do. What it writes is deleted.
Likes go to posts no page shows, and new posts are set aside when a board is checked,
so the expected answers hold while the node is being written to.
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

# For each feed load: a third of a Discover load, one like and a tenth of a post.
MIX = {"feed": 1, "discover": 0.3, "like": 1, "post": 0.1}


def without_new(rows, facts, new):
    """The board as it was before this run's own posts."""
    kept = [row for row in rows if row["doc_id"] not in new]
    return kept, {**facts, "ranked": facts["ranked"][:len(kept)]}


def check_board(rows, answers, facts, new):
    kept, want = without_new(rows, facts, new)
    indexed.check_board(kept, answers, want)


def plan(rates, seconds):
    """(due, kind) for every request, evenly spread within each kind."""
    due = [(at, kind) for kind, rate in rates.items() if rate for at in feed.arrivals(round(rate * seconds), rate)]
    return sorted(due)


async def approve(client, origin, token):
    """The data set's people only let the app read. Writers also let it write, as they
    would on the consent screen. This stays in the restored copy."""
    allowed = {s: ["readAll"] for s in ("posts", "profile", "reactions", "comments")}
    allowed.update({s: ["readAll", "create", "deleteOwn"] for s in ("posts", "reactions")})
    answer = await client.post("/v3/app-contracts/add", json={"token": token, "allowed_origin": origin, "permissions": allowed})
    answer.raise_for_status()


async def write(client, origin, token, kind, target, start, due, new):
    record = {"kind": kind, "due_s": due, "ok": False, "failure": None}
    body = {"token": token, "groups": [discover.DISCOVER], **(
        {"service": "reactions", "body": {"type": "like"}, "ref_value": target} if kind == "like"
        else {"service": "posts", "body": {"text": "rack mixed"}})}
    began = time.perf_counter()
    try:
        answer = await client.post("/v3/create", json=body, headers={"Origin": origin})
        if answer.status_code == 200:
            record["ok"] = True
            new[answer.json()["doc_id"]] = token
        else:
            record["failure"] = f"http_{answer.status_code}"
    except httpx.HTTPError as error:
        record["failure"] = type(error).__name__
    record.update(ms=1000 * (time.perf_counter() - began), done_s=time.perf_counter() - start)
    return record


def spread(values):
    return {f"p{share}": feed.percentile(values, share) for share in (50, 95)} if values else None


def summarize(records, seconds):
    out = {}
    for kind in sorted({r["kind"] for r in records}):
        mine = [r for r in records if r["kind"] == kind]
        failures = {}
        for r in mine:
            if not r["ok"]:
                failures[r["failure"]] = failures.get(r["failure"], 0) + 1
        out[kind] = {"offered": len(mine), "correct": sum(r["ok"] for r in mine),
                     "correct_in_window": sum(r["ok"] and r["done_s"] <= seconds for r in mine),
                     "unfinished_at_drain_check": sum(r["done_s"] > seconds + feed.DRAIN_CHECK for r in mine),
                     "ms": spread([r["ms"] for r in mine if r["ok"]]), "failures": failures}
    return out


async def phase(stack, args, manifest, wire, readers, rates, facts, targets):
    name = "-".join(f"{kind}{rate:g}" for kind, rate in rates.items() if rate)
    schedule = plan(rates, args.seconds)
    print(f"[rack] {name}: {len(schedule)} requests", flush=True)
    new, pool = {}, iter(readers)
    limits = httpx.Limits(max_connections=None, max_keepalive_connections=256)
    async with httpx.AsyncClient(base_url=stack.receipt["api"], timeout=args.timeout, limits=limits, trust_env=False) as client:
        people = [next(pool) for _, kind in schedule if kind in ("feed", "discover")]
        writers = [next(pool) for _ in range(args.writers)]
        sessions, _ = await feed.sign_in(client, manifest, [*people, *writers], facts["feed"])
        for writer in writers:
            await approve(client, manifest["origin"], sessions[writer][0])
        feeders, scribes, posts = iter(people), 0, iter(targets * 9)
        usage, wall, start, tasks = stack.usage(), time.time(), time.perf_counter(), []
        for due, kind in schedule:
            await asyncio.sleep(max(0, start + due - time.perf_counter()))
            if kind in ("feed", "discover"):
                reader = next(feeders)
                session = sessions[reader] if kind == "feed" else (sessions[reader][0], [])

                async def read(kind=kind, reader=reader, session=session, due=due):
                    record, rows, answers = await indexed.load(client, manifest["origin"], wire[kind], session, reader, start, due)
                    return {**record, "kind": kind, "ms": 1000 * (record["done_s"] - due)}, reader, rows, answers
                tasks.append(asyncio.create_task(read()))
            else:
                token = sessions[writers[scribes % len(writers)]][0]
                scribes += 1
                tasks.append(asyncio.create_task(write(client, manifest["origin"], token, kind, next(posts), start, due, new)))
        done = await asyncio.gather(*tasks)
        finished, used = time.time(), stack.usage()
        records = []
        for item in done:
            if isinstance(item, dict):
                records.append(item)
                continue
            record, reader, rows, answers = item
            if rows is not None:
                try:
                    if record["kind"] == "feed":
                        indexed.check_feed(reader, rows, answers, facts["feed"])
                    else:
                        check_board(rows, answers, facts["discover"], new)
                except ValueError as error:
                    record.update(ok=False, failure="wrong_answer: " + str(error))
            records.append(record)
        gone = 0
        for doc, token in new.items():
            answer = await client.post("/v3/delete", json={"token": token, "doc_id": doc},
                                       headers={"Origin": manifest["origin"]})
            gone += answer.status_code == 200
    result = {"phase": name, "rates_per_s": rates, "wall_s": round(finished - wall, 2), **summarize(records, args.seconds),
              "cpu_s": {s: round(used[s]["cpu_s"] - usage[s]["cpu_s"], 1) for s in usage},
              "memory_bytes": {s: used[s]["memory_bytes"] for s in used}, "written": len(new), "deleted": gone}
    print("[rack] " + json.dumps(result), flush=True)
    if gone != len(new):
        raise SystemExit("some test writes were not deleted")
    return result


def like_targets(stack, facts):
    """Posts no page shows, so liking them changes no expected answer."""
    shown = set(facts["discover"]["posts"]).union(*facts["feed"]["pages"].values())
    likes = stack.sql("SELECT k1 AS doc FROM index_totals FINAL WHERE service='reactions' AND startsWith(idx, 'by_target~') "
                      f"AND group_id='{discover.DISCOVER}' AND k2='like' AND n BETWEEN 5 AND 500 ORDER BY cityHash64(k1) LIMIT 5000")
    return [row["doc"] for row in likes if row["doc"] not in shown]


async def measure(args):
    host, chosen = rack_host.require(), rack_host.profile(args.profile)
    receipt = json.loads(args.receipt.read_bytes())
    manifest = json.loads((args.directory / "manifest.json").read_bytes())
    if not receipt.get("node_import_complete") or receipt["dataset_id"] != manifest["dataset_id"]:
        raise ValueError("a completed restore of this dataset is required")
    wire = json.loads(indexed.WIRE.read_bytes())
    stack = feed.Stack(receipt, chosen, args.workers)
    stack.boot()
    loads = [{kind: round(rate * share, 3) for kind, share in MIX.items()} for rate in args.feeds]
    loads += [{"like": rate} for rate in args.likes]
    sizes = [sum(kind in ("feed", "discover") for _, kind in plan(rates, args.seconds)) + args.writers for rates in loads]
    facts = {"feed": feed.page_facts(stack, manifest["readers"][1:], sum(sizes))[0],
             "discover": discover.board_facts(stack, "balanced", time.time() * 1000)}
    targets = like_targets(stack, facts)
    readers, phases = list(facts["feed"]["pages"]), []
    for rates, size in zip(loads, sizes):
        mine, readers = readers[:size], readers[size:]
        phases.append(await phase(stack, args, manifest, wire, mine, rates, facts, targets))
        stack.boot()
    args.out.write_text(json.dumps({
        "host": host, "profile": chosen, "api_workers": args.workers, "dataset_id": manifest["dataset_id"],
        "accounts": manifest["recipe"].get("accounts"), "seconds": args.seconds, "drain_check_s": feed.DRAIN_CHECK,
        "sources": provenance.sources(), "phases": phases,
        "scope": "One-minute bursts with the load generator on the same VM. Not sustained capacity."}, indent=1))


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("directory", type=Path)
    parser.add_argument("--receipt", type=Path, required=True)
    parser.add_argument("--out", type=Path, required=True)
    parser.add_argument("--profile", choices=rack_host.PROFILES, default="16x32")
    parser.add_argument("--workers", type=int, default=4)
    parser.add_argument("--writers", type=int, default=40)
    parser.add_argument("--feeds", type=float, nargs="*", default=[], help="feed loads a second; the rest follows MIX")
    parser.add_argument("--likes", type=float, nargs="*", default=[], help="likes a second with nothing else")
    parser.add_argument("--seconds", type=float, default=60)
    parser.add_argument("--timeout", type=float, default=60)
    asyncio.run(measure(parser.parse_args()))


if __name__ == "__main__":
    main()
