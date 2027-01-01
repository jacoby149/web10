"""Do web10's permission checks and indexes survive a replicated ClickHouse?

Runs the node's own functions against three ReplicatedMergeTree servers, with
default settings, with majority writes and reads, and with writes that wait for every server.
Started by ``rack_replicas.sh``. It only touches servers named r1, r2 and r3.
"""

import json
import os
import re
import sys
import threading
import time
import uuid

os.environ["INDEX_WORKER_ENABLED"] = "false"
os.environ["CLICKHOUSE_HOST"] = "r1"
os.environ["CLICKHOUSE_DATABASE"] = "index_test_source"

import app.settings as settings  # noqa: E402
import clickhouse_connect  # noqa: E402
from app.v3.services import clickhouse as ch  # noqa: E402
from app.v3.services import indexes  # noqa: E402
from tests import indexes_clickhouse as suite  # noqa: E402

HOSTS = ["r1", "r2", "r3"]
SAFE = {"async_insert": 0, "insert_quorum": 2, "insert_quorum_parallel": 0, "select_sequential_consistency": 1}
# Writes wait for every server, so reads need nothing special.
EVERYWHERE = {"async_insert": 0, "insert_quorum": 3, "insert_quorum_parallel": 1, "insert_quorum_timeout": 2000}
MODES = {"default": None, "majority": SAFE, "everywhere": EVERYWHERE}
MEMBER = [{"name": "member", "permissions": {"posts": ["readAll"]}}]
admin = {h: clickhouse_connect.get_client(host=h, username="web10", password="web10") for h in HOSTS}
pools, real_get = {}, clickhouse_connect.get_client


class Spread:
    """One address in front of several servers: each statement goes to the next one."""

    def __init__(self, hosts, extra):
        self.clients = [
            real_get(
                host=h, username="web10", password="web10", database=settings.CLICKHOUSE_DATABASE,
                settings=extra, autogenerate_session_id=False,
            )
            for h in hosts
        ]  # fmt: skip
        self.turn = 0

    def __getattr__(self, name):
        def call(*args, **kwargs):
            self.turn += 1
            return getattr(self.clients[self.turn % len(self.clients)], name)(*args, **kwargs)

        return call


def use(hosts, extra=None):
    key = (tuple(hosts), str(extra), settings.CLICKHOUSE_DATABASE, threading.get_ident())
    ch._thread_local.client = pools.setdefault(key, Spread(hosts, extra or {}))


def build(name):
    """The node's schema, with every table replicated. Nothing else is changed."""
    source = "index_test_source"
    rows = admin["r1"].query(
        f"SELECT name, create_table_query, engine FROM system.tables WHERE database = '{source}' AND NOT startsWith(name, '.inner')"
    ).result_rows
    rows.sort(key=lambda r: r[2] == "MaterializedView")
    for host in HOSTS:
        admin[host].command(f"CREATE DATABASE {name}")
        for table, ddl, engine in rows:
            ddl = ddl.replace(f"{source}.", f"{name}.")
            if engine != "MaterializedView":
                path = f"'/{name}/{table}', '{host}'"
                ddl = re.sub(
                    r"ENGINE = (\w*MergeTree)(?:\(([^)]*)\))?",
                    lambda m: f"ENGINE = Replicated{m[1]}({path}{', ' + m[2] if m[2] else ''})", ddl, count=1,
                )  # fmt: skip
            admin[host].command(ddl)
    return len(rows)


def sync(table=None):
    db = settings.CLICKHOUSE_DATABASE
    tables = [table] if table else [
        r[0] for r in admin["r1"].query(
            f"SELECT name FROM system.tables WHERE database = '{db}' AND engine LIKE 'Replicated%'").result_rows
    ]  # fmt: skip
    for host in HOSTS:
        for t in tables:
            admin[host].command(f"SYSTEM SYNC REPLICA {db}.{t}")


def allowed(group, person):
    """The node's own read gate."""
    return bool(ch.readable_groups(person, "posts", True, [group]))


def member(mode):
    group, person = f"node/groups/{uuid.uuid4().hex[:10]}", "reader"
    use(["r1"], mode)
    ch.create_group(group, MEMBER, "open")
    ch.add_group_member(group, person, "member")
    return group, person


def percentile(values, p):
    return round(sorted(values)[min(len(values) - 1, int(len(values) * p))], 2) if values else None


def cut_off(mode, trials=30):
    """One server stops receiving updates. Someone is removed. Ask that server."""
    made = [member(mode) for _ in range(trials)]
    sync("group_members"), sync("group_contracts")
    db = settings.CLICKHOUSE_DATABASE
    admin["r3"].command(f"SYSTEM STOP FETCHES {db}.group_members")
    out = {"trials": trials, "still_allowed": 0, "denied": 0, "refused_to_answer": 0}
    try:
        for group, person in made:
            use(["r1"], mode)
            try:
                ch.remove_group_member(group, person)
            except Exception:
                out["removal_reported_as_failed"] = out.get("removal_reported_as_failed", 0) + 1
            use(["r3"], mode)
            try:
                out["still_allowed" if allowed(group, person) else "denied"] += 1
            except Exception as e:
                out["refused_to_answer"] += 1
                out["error"] = re.search(r"\(([A-Z_]+)\)", str(e))[1] if re.search(r"\(([A-Z_]+)\)", str(e)) else type(e).__name__
    finally:
        admin["r3"].command(f"SYSTEM START FETCHES {db}.group_members")
    sync("group_members")
    use(["r3"], mode)
    out["still_allowed_after_reconnect"] = sum(allowed(g, p) for g, p in made)
    return out


def right_away(mode, trials=300):
    """Healthy servers. Remove on one and ask another at once."""
    stale, until, reads, writes = 0, [], [], []
    for _ in range(trials):
        group, person = member(mode)
        sync("group_members"), sync("group_contracts")
        use(["r1"], mode)
        started = time.perf_counter()
        ch.remove_group_member(group, person)
        done = time.perf_counter()
        writes.append((done - started) * 1000)
        use(["r2"], mode)
        first = allowed(group, person)
        reads.append((time.perf_counter() - done) * 1000)
        stale += first
        while first and allowed(group, person):
            pass
        if first:
            until.append((time.perf_counter() - done) * 1000)
    return {
        "trials": trials, "still_allowed": stale, "until_denied_ms_max": round(max(until), 2) if until else 0,
        "check_ms_p50": percentile(reads, 0.5), "check_ms_p95": percentile(reads, 0.95),
        "remove_ms_p50": percentile(writes, 0.5), "remove_ms_p95": percentile(writes, 0.95),
    }  # fmt: skip


def lost_removal(mode, trials=300):
    """Join on one server, be removed through another at once, then wait for everything."""
    made = []
    for _ in range(trials):
        group, person = member(mode)
        use(["r2"], mode)
        ch.remove_group_member(group, person)
        made.append((group, person))
    sync("group_members"), sync("group_contracts")
    use(["r1"], mode)
    return {"trials": trials, "still_allowed_after_full_sync": sum(allowed(g, p) for g, p in made)}


def index_totals(mode, writes=300, hosts=HOSTS):
    """Random writes with every statement on the next server, then a full recount."""
    use(["r1"], mode)
    for group in suite.GROUPS:
        ch.create_group(group, suite.ROLES, "open")
    sync()
    use(hosts, mode)
    indexes._enabled = True
    indexes._declared = (time.monotonic() + 10**9, {suite.SERVICE: {
        "by_product": indexes.parse_spec("by_product", {"by": ["product_id", "verdict"], "sum": "stars"}),
        "by_stars": indexes.parse_spec("by_stars", {"by": [{"field": "stars", "type": "number"}]})}}, {})  # fmt: skip
    suite.same_words = lambda label: None
    failures, real = [], indexes.log.error
    indexes.log.error = lambda *a, **k: failures.append(str(a[-1]))
    writer, refused = suite.Writer(7), 0
    for _ in range(writes):
        try:
            writer.step()
        except Exception as e:
            refused += 1
            print("write refused", str(e)[:200], file=sys.stderr)
    indexes.log.error = real
    sync()
    use(["r1"])
    names = {i.id: i.name for i in indexes.for_service(suite.SERVICE).values()}
    want = suite.expected()
    got = suite.Counter((names[i], *r) for i, *r in ch.client.query(
        "SELECT idx, group_id, k1, k2, author_key, doc_id, num FROM index_entries FINAL").result_rows)  # fmt: skip
    wanted, kept = {}, {}
    for (name, group, k1, k2, _, _, num), count in want.items():
        if name not in ("newest", "tagged"):
            n, total = wanted.get((name, group, k1, k2), (0, 0.0))
            wanted[name, group, k1, k2] = (n + count, total + num)
    for i, group, k1, k2, n, total in ch.client.query(
        "SELECT idx, group_id, k1, k2, n, total FROM index_totals FINAL WHERE n > 0").result_rows:  # fmt: skip
        kept[names[i], group, k1, k2] = (n, total)
    return {
        "writes": writes, "writes_refused": refused, "refresh_failures": len(failures),
        "rows": sum(want.values()), "rows_missing": sum((want - got).values()), "rows_extra": sum((got - want).values()),
        "missing_by_index": dict(suite.Counter(k[0] for k in (want - got).elements())),
        "totals": len(wanted), "totals_wrong": sum(wanted.get(k) != kept.get(k) for k in wanted.keys() | kept.keys()),
    }  # fmt: skip


def at_once(mode, people=8, each=40):
    """Eight people joining groups at the same time, through different servers."""
    made, errors, times = [member(mode)[0] for _ in range(people)], suite.Counter(), []

    def work(n):
        use([HOSTS[n % 3]], mode)
        for i in range(each):
            started = time.perf_counter()
            try:
                ch.add_group_member(made[n], f"p{i}", "member")
            except Exception as e:
                found = re.search(r"\(([A-Z_]{6,})\)", str(e))
                errors[found[1] if found else type(e).__name__] += 1
            times.append((time.perf_counter() - started) * 1000)

    pools.clear()
    threads = [threading.Thread(target=work, args=(n,)) for n in range(people)]
    [t.start() for t in threads], [t.join() for t in threads]
    sync("group_members")
    use(["r1"])
    saved = sum(len(ch.get_group_members(g, limit=1000)) - 1 for g in made)
    return {"writes": people * each, "saved": saved, "refused": dict(errors),
            "write_ms_p50": percentile(times, 0.5), "write_ms_p95": percentile(times, 0.95)}  # fmt: skip


def index_totals_one_server(mode):
    """Control: the same replicated tables, with every statement on one server."""
    return index_totals(mode, hosts=["r1"])


def main():
    admin["r1"].command("CREATE DATABASE index_test_source")
    suite.prepare()
    assert indexes.ensure_schema()
    out = {"clickhouse": admin["r1"].query("SELECT version()").result_rows[0][0], "modes": MODES}
    for label in sys.argv[1:] or MODES:
        mode = MODES[label]
        settings.CLICKHOUSE_DATABASE = f"index_test_{label}"
        out["tables"] = build(settings.CLICKHOUSE_DATABASE)
        out[label] = {}
        for case in (index_totals_one_server, cut_off, right_away, lost_removal, at_once, index_totals):
            if case is index_totals:
                for table in ("documents", "doc_groups", "index_entries", "index_entries_by_doc", "index_totals", "index_stamps", "index_texts"):
                    admin["r1"].command(f"TRUNCATE TABLE {settings.CLICKHOUSE_DATABASE}.{table} SETTINGS alter_sync = 2")
            out[label][case.__name__] = case(mode)
            print(label, case.__name__, json.dumps(out[label][case.__name__]), flush=True)
    with open("/out/results.json", "w") as f:
        json.dump(out, f, indent=1)


if __name__ == "__main__":
    assert threading.current_thread() is threading.main_thread()
    main()
