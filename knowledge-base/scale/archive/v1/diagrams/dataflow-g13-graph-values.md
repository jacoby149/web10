# Diagram: G13 — optional maintained graph values

**Question:** what moves from follow writes to People/Profile reads if graph
counts and recent-follower windows are maintained?

```mermaid
flowchart LR
    follow[Follow / unfollow] --> canonical[(Canonical group_members history)]
    reader[People / Profile read] --> current[Deduplicate and count / sort]
    current --> canonical
    follow -.->|PROPOSED: maintain on every edge change| projection[(Graph count / recent window)]
    reader -.->|only after freshness and parity gate| projection
    projection -.->|missing, stale, or drifted| fallback[Read canonical group_members]
    fallback --> canonical
    rebuild[Backfill / reconcile / rollback] -.-> projection
```

**Why it can help:** `group_members` stores a version history. Reads currently
deduplicate that history before counting. A maintained active-member value can
turn repeat dedup/count work into a lookup. “Latest followers” currently scans
and sorts edges; a maintained recent window can make it a bounded seek. Since
follows are rarer than reads, the intended trade is more work on each edge
change for less work on repeated reads.

**Why this is the high-complexity branch:** it requires persistent state,
backfill, join/leave/delete maintenance, one canonical count definition,
freshness limits, drift detection, reconciliation and rollback. Never serve a
stale projection as authority. The generic exact count of how many groups a
principal follows is a separate unresolved design question; G13's per-group
member count does not automatically answer it.

**Status:** proposed in G13, not production storage or an approved migration.
**Source:** `knowledge-base/scale/surfaces/people.md` and
`knowledge-base/web10-v3/db/clickhouse.md`.
