# Diagram: join a group, publish, browse media

**Question:** which group optimizations only change reads, and which add
write-maintained state?

```mermaid
flowchart LR
    joiner[Member joins] -->|joinGroup| api[Groups API]
    api --> edge[(group_members)]
    contract[(group_contracts)] --> edge
    owner[Group owner publishes] -->|createPost with group target| crud[Node CRUD]
    crud --> doc[(documents: posts)]
    crud --> attach[(doc_groups)]
    list[My Groups / Discover directory] -->|current: each group separately| face[2 face queries per group]
    face --> identities[(documents: group identities)]
    list -.->|G18: page batch| faces[2 face queries for whole page]
    faces --> identities
    detail[Group detail / media grid] -->|group-scoped query| read[Query engine]
    read --> edge
    read --> attach
    read --> doc
    read -->|current: full-history count each turn| count[Exact media total]
    read -.->|G19(a): no recount; page-length hasMore| grid[Media page]
    edge -.->|G13/G19(b): optional maintained values| projection[(PROPOSED count/window state)]
    projection -.->|lookup after freshness + authorization| grid
    doc --> grid
```

**Why G18 helps:** each of `G` cards currently causes two face-prepare queries,
so a 20-card page can issue 40. Batching all group IDs makes that two queries
per page (possibly one after G16). The number of database turns stops growing
with card count; each unreadable/missing face still falls back independently.
This is a read batching change, not a new table.

**Why G19(a) helps:** the media page already has its `P` rows, but also runs an
exact `count()` over the group's full media history on every turn. Dropping
that count stops repeated history scans; `hasMore` comes from whether the page
is full. The exact “N photos” total must be removed/delayed, and an exactly full
last page may trigger one harmless empty next-page request.

**Why G19(b) is not the same fix:** a maintained media total restores an
immediate exact count, but moves work to post create/edit/delete/hide/restore
and attachment changes. It likely requires persistent state, backfill,
freshness, reconciliation and rollback. The simpler G19(a) should be measured
before accepting that machinery.

The D113 `fanout` design is separate from G18/G19: it proposes recipient
pointers and a write-maintenance path for group distribution, but remains
research design, not production schema or rollout. Do not infer it from this
read optimization.

**Source anchors:** `marketing/web10-social/src/components/Discover/DiscoverGroupsTab.tsx`
(`resolveGroupFace`), `src/data/groups.ts` (`readGroupDetail` /
`readGroupMediaPage`), and
[`../web10-v3/db/group-delivery.md`](../../../../web10-v3/db/group-delivery.md).
