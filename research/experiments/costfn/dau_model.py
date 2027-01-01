"""How many daily users one server could carry, from measured page costs and assumed habits.

    python dau_model.py

Costs and capacity come from rack receipts. Who visits, how often and what they open are
inputs in ``HABITS``; each says where it comes from. The contract is DAU-MODEL.md.
"""
import json
from pathlib import Path

EVIDENCE = Path(__file__).resolve().parent / "evidence"
DAY = 86_400
DESIGNS = ("fifty", "ahead", "scroll")

# People, as shares of daily users. X logs of 209 US users (Yang et al., WWW 2026, doi 10.1145/3774904.3792964).
PEOPLE = {"lurker": 0.6045, "interactor": 0.3252, "creator": 0.0703}
# Everything below is an assumption. `low` means less work for the server, `high` more.
HABITS = {
    "phone": {"low": 0.9, "middle": 0.8, "high": 0.6},  # operator, 1 January 2027
    "visits": {"low": 2, "middle": 4, "high": 8},  # a day
    "glance": {"low": 0.7, "middle": 0.5, "high": 0.3},  # visits that open Discover for about 10 seconds and leave
    "peak": {"low": 2, "middle": 3, "high": 5.3},  # busiest minutes against the day's average
}
# Opened in a visit that is not a glance, after Discover's first two pages.
READING = {"discover_page": 3, "feed": 2, "profile": 0.3, "own": 0.1, "followers": 0.05, "following": 0.05, "people": 0.1, "groups": 0.05, "search": 0.1}
# Likes and comments, then posts, in a visit that is not a glance.
WRITES = {"lurker": (0.3, 0.02), "interactor": (4, 0.1), "creator": (3, 0.8)}


def read(name):
    return json.loads((EVIDENCE / name).read_bytes())


def cores(cpu):
    return cpu["api"] + cpu["clickhouse"]


def costs():
    """CPU-seconds of the API and ClickHouse for one load of each screen, and for one write."""
    blocks, out = read("rack-read-blocks-20270101/receipts.json"), {}
    for kind, rate in (("feed", 10), ("discover", 6)):
        burst = next(p for p in blocks[f"g256-{kind}"]["phases"] if p["phase"] == f"{kind}-burst-{rate}")
        out[kind] = cores(burst["cpu_s"]) / burst["offered"]
    for burst in read("rack-pages-20270101/pages.json")["phases"]:
        if burst["rate_per_s"] == 4:
            out[burst["phase"].removesuffix("-burst-4")] = cores(burst["cpu_s"]) / burst["offered"]
    mix = blocks["g256-mixed"]["phases"][-1]
    done = {kind: mix[kind]["offered"] for kind in ("feed", "discover", "like", "post")}
    out["write"] = (cores(mix["cpu_s"]) - sum(done[k] * out[k] for k in ("feed", "discover"))) / (done["like"] + done["post"])
    return out


def sizes():
    """Measured CPU-seconds of a Discover visit by page plan, averaged over the repeats."""
    plans = {}
    for phase in read("rack-page-sizes-20270101/page-sizes.json")["phases"]:
        plans.setdefault(phase["plan"], []).append(cores(phase["cpu_s_per_visit"]))
    return {plan: sum(values) / len(values) for plan, values in plans.items()}


def held():
    """Cores in use at the highest full mix that kept up, and how well page costs predict it."""
    cost, best = costs(), None
    for mix in read("rack-pages-20270101/mixed.json")["phases"]:
        kinds = {k: v for k, v in mix.items() if isinstance(v, dict) and "offered" in v}
        predicted = sum(v["offered"] * cost["write" if k in ("like", "post") else k] for k, v in kinds.items())
        if not any(v["unfinished_at_drain_check"] for v in kinds.values()):
            best = {"phase": mix["phase"], "cores": cores(mix["cpu_s"]) / 60, "predicted": predicted / 60}
    return best


def habits(level="middle", **changes):
    return {**{name: values[level] for name, values in HABITS.items()}, **changes}


def discover(habit, design):
    """CPU-seconds of Discover in a glance, and what reading further adds."""
    plan = sizes()
    phone, wide = habit["phone"], 1 - habit["phone"]
    both = phone * plan["6+6"] + wide * plan["12+12"]
    one = phone * plan["6"] + wide * plan["12"]
    return {
        # Everything arrives at once, which also covers the pages a reader would open later.
        "fifty": (plan["50"], 0),
        # 6 then 6 on a phone, 12 then 12 elsewhere, and the same again while scrolling.
        "ahead": (both, READING["discover_page"] * (both - one)),
        # 6 or 12, then 50 only for someone who scrolls.
        "scroll": (one, plan["50"]),
    }[design]


def per_person(habit, design):
    """CPU-seconds one average daily user needs in a day."""
    cost = costs()
    glance, reading = discover(habit, design)
    reading += sum(n * cost[kind] for kind, n in READING.items() if kind != "discover_page")
    reading += sum(share * sum(WRITES[who]) for who, share in PEOPLE.items()) * cost["write"]
    return habit["visits"] * (glance + (1 - habit["glance"]) * reading)


def daily_users(habit, design):
    return held()["cores"] * DAY / habit["peak"] / per_person(habit, design)


def old_estimate():
    """10 feed pages, 3 Discover loads, 10 likes and 1 post each, in the tested mix."""
    return 5 * DAY / 10 / 5.317


def main():
    capacity, plan = held(), sizes()
    print(f"full mix held: {capacity['phase']}, {capacity['cores']:.2f} cores (page costs predict {capacity['predicted']:.2f})")
    print("CPU-seconds a load:", {k: round(v, 2) for k, v in costs().items()})
    print("CPU-seconds a Discover visit:", {k: round(v, 2) for k, v in plan.items()})
    print(f"everyone the same, old habits: {old_estimate():,.0f}")
    for level in ("high", "middle", "low"):
        habit = habits(level)
        print(f"{level:>7} use:", {d: f"{daily_users(habit, d):,.0f}" for d in DESIGNS})
    for name, values in HABITS.items():
        ends = [daily_users(habits(**{name: values[level]}), "fifty") for level in ("high", "low")]
        print(f"  only {name} changes, 50 posts: {ends[0]:,.0f} to {ends[1]:,.0f}")


if __name__ == "__main__":
    main()
