# Social scale plan: reads, writes, and where extra state would go

**What this map answers:** when someone posts, follows, reacts, or opens a
profile/group, which current tables and queries participate—and which proposed
optimizations would add persistent state.

This is a source map, not an architecture approval. Solid paths below are the
current implementation. Dashed paths marked **PROPOSED** are design candidates
from the scale queue, not shipped code or approved migrations. The existing
ClickHouse model remains canonical: one `documents` table, `doc_groups` for
attachments, and group policy/membership tables. Reactions, comments, profiles,
and posts are service-named document rows, not separate content tables.

## The short version

The small user/developer model can stay small: create ordinary documents, attach
them to groups, and query with readable groups. Most optimizations change how
those operations are batched or queried. The complicated category is maintained
derived state: tally/count rows must be kept in sync with canonical writes and
must never replace live authorization.

| Optimization | Main change | New persistent state? | Complexity level |
|---|---|---:|---|
| G11/G15 — reuse batched group counts; answer profile follow state from group detail | Client read composition + count semantics | No, if existing seams suffice | Low–medium; following-total design remains open |
| G12 — share the same in-flight board read | Client request reuse | No | Low |
| G18 — resolve group faces for a page together | Client batching | No | Low |
| G19(a) — stop counting the entire media collection on every page | Client read/UI semantics | No | Low; exact total label changes unless retained separately |
| G16/G17 — multi-field face preparation / dedupe before prepare | Generic query-engine behavior | No schema change expected | Medium; broad parity and permission tests |
| G03 — engagement tallies | Maintain and read a generic derived counter | **Yes, likely** | High; schema, backfill, write maintenance, freshness, drift repair, rollout |
| G13 — membership counts / latest-followers window | Maintain graph projections | **Yes, likely** | High; schema, backfill, join/leave hooks, reconciliation, rollback |
| G19(b) — maintained group-media count | Maintain a derived count | **Yes, likely**, perhaps same generic satellite | High; recipe/scope and lifecycle still need design |
| G09(2) — persisted bounded candidate window, if chosen | Precompute/rank candidate state | **Possibly** | High if persisted; design choice is open. Keyset pagination alone needs no new table |

“No schema change expected” is not “no work”: generic query changes still need
exact response parity, denial controls, observability, and rollback discipline.

## Current table map

```mermaid
erDiagram
    documents {
        String doc_id PK
        String author_key PK
        String collection_name "posts / comments / reactions / profile / ..."
        String body "JSON service payload"
        String ref_value "universal target link"
        Array_tags tags
        DateTime64 updated_at
        UInt8 deleted
    }
    doc_groups {
        String doc_id PK
        String group_id PK
        DateTime64 updated_at
        UInt8 deleted
    }
    group_contracts {
        String group_id PK
        String roles
        String join_policy
        Array_tags tags
        UInt8 deleted
    }
    group_members {
        String group_id PK
        String member_key PK
        String role
        DateTime64 joined_at
        DateTime64 updated_at
        UInt8 deleted
    }
    group_hidden_docs {
        String group_id PK
        String doc_id PK
        UInt8 deleted
    }
    documents ||--o{ doc_groups : "attached to"
    doc_groups }o--|| group_contracts : "visible under group policy"
    group_contracts ||--o{ group_members : "membership / role"
    group_contracts ||--o{ group_hidden_docs : "moderation exclusions"
```

`Array_tags` is a diagram label, not a literal ClickHouse type name. Media bytes
live in object storage; media documents and references participate in the
document/query path. Updates and deletes are versioned rows/tombstones, so a
read must select the canonical latest row before filtering deleted state.

## Scenario 1 — Publish a post, then read a feed

### Current write and read path

```mermaid
flowchart LR
    composer[Social composer] -->|createPost / w.create posts| api[Node CRUD + live authorization]
    api -->|canonical body row| docs[(documents: posts)]
    api -->|group attachments| links[(doc_groups)]
    media[Media upload] -->|object bytes| blob[(Object storage)]
    media -->|media document / ref| docs
    reader[Feed / Discover reader] -->|w.query + readable groups| query[Query engine]
    query -->|authorize group + service| access[group_contracts + group_members]
    query -->|current attached post rows| docs
    query -->|current attachment rows| links
    query -->|prepare media refs / URLs| prep[Prepare pass]
    prep --> blob
    prep --> ui[Cards / profile / group UI]
    style docs fill:#dcecff,stroke:#4978a8
    style links fill:#dcecff,stroke:#4978a8
    style access fill:#dcecff,stroke:#4978a8
```

**What the optimization changes:** G09's keyset pagination can change how the
query finds the next page without changing these canonical writes. A bounded
candidate window is a separate design: if it is persisted, it creates another
derived structure and write/rebuild lifecycle. Do not treat the two as the same
change.

## Scenario 2 — Like or comment on a post

### Current write path and expensive read shape

```mermaid
flowchart LR
    human[Reader] -->|like / comment| social[Social data layer]
    social -->|create or update service document| api[Node CRUD + live authorization]
    api -->|collection_name=reactions or comments| engagement[(documents)]
    api -->|ref_value = post / parent id| engagement
    api -->|Discover or selected group attachment| links[(doc_groups)]
    feed[Feed / ranked Discover / profile feed] -->|authorized post scope| query[Query engine]
    query --> docs[(documents: posts)]
    query -->|current readable engagement rows| engagement
    query -->|group & service policy| access[group_contracts + group_members]
    query -->|today: aggregate/dedup engagement rows| counts[Counts joined into response]
    counts --> ui[Like / comment totals]
```

The current response is assembled from canonical post rows plus readable
engagement documents. Some paths aggregate broad reaction/comment collections;
the profile feed also has per-post reads. A service name like `reactions` is a
`collection_name` inside `documents`, not a separate ClickHouse table.

### G03 candidate — same canonical writes, optional derived tally

```mermaid
flowchart LR
    action[Reaction / comment create, update, delete] --> canonical[Canonical documents + doc_groups]
    canonical -->|PROPOSED: maintenance hook| tally[(PROPOSED generic tally satellite)]
    read[Reader query] -->|first: live authorization / scope| gate[Current readable post + group scope]
    gate --> canonical
    gate -->|lookup value only after authorized scope is known| tally
    tally --> response[Exact displayed count]
    canonical -.->|oracle / rebuild / drift reconciliation| verify[Compare derived value with canonical rows]
    verify -.-> tally
    style tally stroke-dasharray:5 5,fill:#fff4d6,stroke:#be8a2c
    style verify stroke-dasharray:5 5
```

**The important boundary:** the proposed tally can supply a number; it cannot
grant access to the post or its engagement. Canonical readable scope and current
policy checks still decide what the reader may see. G03 is a real storage/write
change, not merely a faster `SELECT`: a production version needs a schema and
migration plan, initial backfill, exact comparison, write/update/delete handling,
freshness policy, drift repair, and rollback. The research tally receipts do not
implement that production path.

## Scenario 3 — Follow someone and open a profile

### Current graph writes and profile reads

```mermaid
flowchart LR
    follow[Follow / unfollow] -->|join / leave target followers group| api[Groups API]
    api --> members[(group_members)]
    contract[(group_contracts)] --> members
    visitor[Visitor opens profile] --> face[Profile document read]
    face --> docs[(documents: profile + posts)]
    visitor --> counts[Current count helpers]
    counts -->|pages 100 members at a time| members
    visitor --> state[readFollow / getMyGroups]
    state --> members
    docs -->|public post scopes: followers + Discover| query[Authorized query + prepare]
    members --> query
    query -->|client dedupes after prepare today| page[Profile response]
    style members fill:#dcecff,stroke:#4978a8
    style contract fill:#dcecff,stroke:#4978a8
```

`group_members` is already the canonical social graph: following a person means
joining their followers group. It is not a separate follows table. The current
profile count loops enumerate that canonical graph, while `GET /v3/groups/detail`
already has a batched member count and `is_member` seam that may replace some
calls. The directory and profile currently count reserved/owner rows
differently; G15 must settle one user-visible meaning before sharing the number.

### G13 candidate — add maintained graph values only if justified

```mermaid
flowchart LR
    join[Join / leave edge] --> canonical[(Canonical group_members row)]
    canonical -->|PROPOSED: same write transaction/path| projection[(PROPOSED membership count / recent window)]
    profile[Profile or People read] -->|authorize and check freshness| guard[Live graph policy + freshness gate]
    guard --> projection
    guard -.->|stale / missing / drift| canonical
    canonical -.->|reconcile / rebuild| projection
    projection --> display[Count or latest-followers page]
    style projection stroke-dasharray:5 5,fill:#fff4d6,stroke:#be8a2c
    style guard stroke-dasharray:5 5
```

That projection would add real operational obligations: migrate/backfill existing
memberships, update it for every join/leave/tombstone path, define visibility and
count semantics, detect drift, reconcile, and safely fall back. The scalable
“how many groups does this principal follow?” count is **not solved** merely by
reading one `by-user` page; G13 needs an explicit generic design if G01 says it
matters. None of this is implemented by the current group tables.

## Scenario 4 — Join a community and publish into it

Joining writes a membership edge. Publishing creates one canonical post and
attaches it to the chosen group. The current model does not copy the post body
into every member's collection.

```mermaid
flowchart LR
    joiner[Member joins] -->|joinGroup| api[Groups API]
    api --> edge[(group_members)]
    owner[Group owner publishes] -->|createPost with group target| crud[Node CRUD]
    crud --> doc[(documents: posts)]
    crud --> attach[(doc_groups)]
    page[Group detail / media page] -->|group-scoped query| query[Query engine]
    query -->|membership + group policy| edge
    query -->|canonical attachment + document| attach
    query --> doc
    query -->|prepare refs| media[Object storage / media docs]
    media --> page
    style edge fill:#dcecff,stroke:#4978a8
    style doc fill:#dcecff,stroke:#4978a8
    style attach fill:#dcecff,stroke:#4978a8
```

G18 (batch group faces) and G19(a) (stop recounting the media collection per
page) change the read shape, not these writes. G19(b)'s maintained media count
would add derived state and needs the same migration/reconciliation story as
G03. The separate D113 `fanout` design is **not** part of these current group
read optimizations: its own contract says research design, not production schema
or rollout. If it is ever reconsidered, diagram and gate it separately; it adds
recipient pointers and a write-maintenance path.

## What would make this Frankenstein—and what keeps it coherent

It gets Frankenstein-like if every screen owns its own cache, counter, fallback,
and invalidation rule. The coherent version has:

1. **One canonical truth:** `documents`, `doc_groups`, `group_contracts`, and
   `group_members` continue to own content, placement, policy, and membership.
2. **A small set of generic readers:** client batching and generic query-engine
   features are reused by surfaces; no Social-only database tables/endpoints.
3. **Derived state only with a lifecycle:** one documented schema family,
   authoritative rebuild, exact parity checks, freshness/drift repair, and
   rollback. If those costs exceed the read savings, do not ship the projection.
4. **A visible before/after receipt:** requests, database calls/rows/bytes,
   exact ordered output, and latency are recorded separately; no synthetic
   microbenchmark is presented as a production scale claim.

### Current vs proposed at a glance

```mermaid
flowchart TB
    subgraph now[CURRENT — canonical data only]
        write[Social write] --> doc[(documents)]
        write --> link[(doc_groups)]
        follow[Follow / join] --> member[(group_members)]
        read[Social read] --> auth[Live group/service authorization]
        auth --> doc
        auth --> link
        auth --> member
        doc --> prep[Query + prepare]
        prep --> screen[Screen response]
    end
    subgraph candidate[PROPOSED — only after design + gates]
        canon[Canonical write] -.-> derived[(Tally / graph projection)]
        approved[Authorized read scope] -.-> derived
        derived -.-> output[Count / rank / recent window]
        rebuild[Backfill + reconcile + rollback] -.-> derived
    end
    style derived stroke-dasharray:5 5,fill:#fff4d6,stroke:#be8a2c
    style output stroke-dasharray:5 5
    style rebuild stroke-dasharray:5 5
```

The proposed box is deliberately not wired into the current box. No migration,
write hook, or production cutover follows from this explanatory diagram.

## Source anchors

- Social writes: `marketing/web10-social/src/data/posts.ts` (`createPost`),
  `comments.ts` (`createComment`), `reactions.ts` (`toggleReactionKind`), and
  `follows.ts` (`followUser` / `unfollowUser`).
- Social reads: `marketing/web10-social/src/data/feed.ts` (`readFeedPage`),
  `posts.ts` (`readUserPublicProfile`), `profile.ts` (`readProfile`),
  `groups.ts` (`readGroupDetail` / `readGroupMediaPage`), and
  `components/Bio/ProfileFeed.tsx` (profile engagement enrichment).
- Generic node write/read seams: `api/app/v3/endpoints/documents.py`,
  `api/app/v3/endpoints/query.py` (`_prepare_rows` / `_prepare_face`), and
  `api/app/v3/endpoints/groups.py` (`/v3/groups/detail`).
- Current tables and dedup/tombstone read rules:
  [`../web10-v3/db/clickhouse.md`](../web10-v3/db/clickhouse.md).
- Tally design and its explicit non-production status:
  [`../web10-v3/db/tallies.md`](../web10-v3/db/tallies.md).
- Group delivery/fanout research design, explicitly not implemented:
  [`../web10-v3/db/group-delivery.md`](../web10-v3/db/group-delivery.md).
- Surface findings and acceptance bars:
  [`surfaces/profiles.md`](surfaces/profiles.md),
  [`surfaces/groups.md`](surfaces/groups.md),
  [`surfaces/people.md`](surfaces/people.md),
  [`surfaces/discover.md`](surfaces/discover.md),
  [`surfaces/feed.md`](surfaces/feed.md).
- Queue and gates:
  [`../strategy/scalability-gains.md`](../strategy/scalability-gains.md).
