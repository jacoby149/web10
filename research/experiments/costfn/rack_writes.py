"""What fast indexes add to a write, on a restored rack copy.

Runs in a container of the API's image, against service calls the endpoints make in the
same order. Stop the API first, or its own worker ranks some of the posts. Each write
is timed in two parts: saving it, then refreshing its index rows. Every total is
checked after the write and again after the write is deleted.
"""
import json
import logging
import time
from concurrent.futures import ThreadPoolExecutor

from app.v3.services import clickhouse as ch
from app.v3.services import indexes

COUNT, AT_ONCE = 50, 8
DISCOVER = ch.DISCOVER_GROUP_ID


def rows(sql):
    return ch.client.query(sql).result_rows


def likes(post):
    found = rows("SELECT n FROM index_totals FINAL WHERE service='reactions' AND startsWith(idx, 'by_target~') "
                 f"AND group_id='{DISCOVER}' AND k1='{post}' AND k2='like'")
    return int(found[0][0]) if found else 0


def write(author, service, body, ref, groups):
    began = time.perf_counter()
    doc = ch.insert_document(author, service, body, ref, [], posted_by=author)["doc_id"]
    ch.attach_doc_to_groups(doc, groups)
    saved = time.perf_counter()
    indexes.refresh_documents(service, [(author, doc)])
    return doc, saved - began, time.perf_counter() - saved


def remove(author, service, doc):
    began = time.perf_counter()
    ch.delete_document(doc, author, service)
    ch.detach_doc_from_groups(doc)
    saved = time.perf_counter()
    indexes.refresh_documents(service, [(author, doc)])
    return saved - began, time.perf_counter() - saved


def spread(values):
    values = sorted(1000 * v for v in values)
    return {"p50": round(values[len(values) // 2], 1), "p95": round(values[int(len(values) * .95)], 1)}


def case(name, people, service, body, target, groups, workers=1):
    before = likes(target) if target else None
    with ThreadPoolExecutor(workers) as pool:
        began = time.perf_counter()
        made = list(pool.map(lambda who: write(who, service, body, target, groups), people))
        wall = time.perf_counter() - began
        if target and likes(target) != before + len(people):
            raise SystemExit(f"{name}: wrong total after writing")
        gone = list(pool.map(lambda pair: remove(pair[0], service, pair[1][0]), zip(people, made)))
    if target and likes(target) != before:
        raise SystemExit(f"{name}: wrong total after deleting")
    return {"case": name, "writes": len(people), "at_once": workers, "likes_before": before,
            "save_ms": spread(m[1] for m in made), "index_ms": spread(m[2] for m in made),
            "delete_save_ms": spread(g[0] for g in gone), "delete_index_ms": spread(g[1] for g in gone),
            "writes_per_s": round(len(people) / wall, 1)}


def rank_again(person, posts):
    """Like this many different posts, then time the one pass that ranks them again."""
    made = [write(person, "reactions", {"type": "like"}, post, [DISCOVER])[0] for post in posts]
    before = time.perf_counter()
    ranked = indexes.follow_rankings("rack")
    spent = time.perf_counter() - before
    for doc in made:
        remove(person, "reactions", doc)
    lists = sum(hasattr(i, "settings") for i in indexes.for_service("posts").values())
    if ranked != lists * len(posts) or indexes.follow_rankings("rack") != lists * len(posts):
        raise SystemExit(f"{ranked} posts ranked again, not {len(posts)}")
    before = time.perf_counter()
    if indexes.follow_rankings("rack"):
        raise SystemExit("ranked again with nothing changed")
    return {"posts": len(posts), "lists": sum(len(getattr(i, "settings", ())) for i in indexes.for_service("posts").values()),
            "pass_ms": round(1000 * spent, 1), "idle_pass_ms": round(1000 * (time.perf_counter() - before), 1)}


def main():
    logging.disable(logging.INFO)
    if not (indexes.ensure_schema() and indexes.ready() and indexes.ready("memberships")):
        raise SystemExit("indexes are not ready")
    people = [r[0] for r in rows(f"SELECT username FROM users ORDER BY cityHash64(username) LIMIT {COUNT}")]
    ranked = ("SELECT k1, n FROM index_totals FINAL WHERE service='reactions' AND startsWith(idx, 'by_target~') "
              f"AND group_id='{DISCOVER}' AND k2='like' ORDER BY n DESC, k1 ")
    busiest = rows(ranked + "LIMIT 1")[0][0]
    typical = rows(ranked + f"LIMIT 1 OFFSET {rows(f'SELECT intDiv(count(), 2) FROM ({ranked})')[0][0]}")[0][0]
    like = {"type": "like"}
    results = [
        case("post", people, "posts", {"text": "rack write"}, "", [DISCOVER]),
        case("like, typical post", people, "reactions", like, typical, [DISCOVER]),
        case("like, most liked post", people, "reactions", like, busiest, [DISCOVER]),
        case("like, typical post", people, "reactions", like, typical, [DISCOVER], AT_ONCE),
        case("like, most liked post", people, "reactions", like, busiest, [DISCOVER], AT_ONCE),
    ]
    ranks = []
    if any(hasattr(i, "settings") for i in indexes.for_service("posts").values()):
        # The API that just stopped may still hold the job for a few minutes.
        for ranking in (i for i in indexes.for_service("posts").values() if hasattr(i, "settings")):
            while not indexes._claim(indexes._state_key("posts", ranking), "rack"):
                time.sleep(5)
        indexes.follow_rankings("rack")
        some = [r[0] for r in rows(ranked + "LIMIT 200 OFFSET 1000")]
        ranks = [rank_again(people[0], some[:n]) for n in (1, 20, 200)]
    print(json.dumps({"rank_again": ranks, "users": int(rows("SELECT count() FROM users")[0][0]), "cases": results}, indent=1))


main()
