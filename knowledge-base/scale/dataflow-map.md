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

## Why each planned optimization helps

These are **cost-mechanism explanations**, not production speedup claims. G01
must show whether each mechanism owns meaningful wall time/bytes on the real
system. Use these symbols: `E` = total readable engagement rows; `P` = cards or
posts on one page; `F` = one target's follower count; `G` = group cards in a
page; `O` = requested page offset; `B` = a bounded batch size. “One query” means
one application/database request, not constant CPU regardless of data size.

### Shared substrate — gains that ride several surfaces

| Planned work | Current work | Exact reason it can help | State / qualification |
|---|---|---|---|
| **G02 — serving wins** | Request-log inserts can run on the ASGI request loop; high-K readable-group checks can cause many authorization round trips; Q01 prepare may consider rows later rejected by exact-ID selection. | Moving metadata inserts off the event loop lets request handling continue while ClickHouse writes logs. Batched readable resolution turns per-group checks into chunked checks. Exact-ID pruning avoids preparing media/faces for non-winning candidates. These reduce blocked loop time, network turns, or prepared candidates—not authorization itself. | Request-log writer and batched readable resolution are already merged locally; G02 verifies their gates. No new schema expected. |
| **G03 — engagement tallies** | Several reads aggregate/deduplicate whole engagement collections (`E`) per page or dial; Discover also transfers 500 reactions + 500 comments and counts them client-side, so values cap/approximate beyond those limits. | A completed, authorized tally scope makes the read ask for the values of the page's target IDs rather than rescan/transfer all `E` events. Read work shifts from collection-size-dependent aggregation to target lookups; values can become exact past the old 500-document cap. | **High complexity:** likely persistent state, write hooks, migration/backfill, freshness, rebuild and drift repair. The canonical rows and live authorization must remain authoritative. Research did not ship production tally maintenance. |
| **G04 — prepare batching** | For `P` posts, media metadata can issue up to about `3P` SELECTs and face preparation about `P` SELECTs on the feed path. | Resolve distinct refs/owners in bounded chunks: many per-document lookups become a small number of page/chunk queries. This removes round-trip overhead and duplicate fetches; it does not make the media bytes or the unique refs disappear. | Query/prepare code, no new stored counters. Preserve uploader ownership and exact URL authority. |
| **G05 — windowed preparation** | If the measured prepare pass examines a broad candidate universe before applying the final page rules, it prepares candidates that never appear in the page. | Select page identities first, then run canonical filtering/prepare on those identities: media/face work follows page size rather than candidate-universe size. | Only if G01 confirms broad candidate work. Ordering/parity must match exactly; otherwise it changes results. |
| **G06 — shared query forms** | Identical SQL shapes may be recompiled for many readers even when only bound group/principal values differ. | Reusing a verified immutable form can reduce repeated parse/compile CPU while rebinding per-request values. It cannot reuse reader-specific authority or skip policy checks. | Only if real traffic shows useful hits. No Valkey/Rust assumption; no schema change. |

### Discover and its board-family riders

| Planned work | Current work | Exact reason it can help | State / qualification |
|---|---|---|---|
| **G09(1) — tally-driven rank** | Each ranked page/dial aggregates all readable reactions/comments, then ranks the whole board. | G03 lets ranking fetch count values for candidate post IDs instead of scanning `E` engagement rows for every dial/page. | Depends on G03 exact scopes; compare ranking order before timing. |
| **G09(2) — bounded candidate window** | Dial changes rank the entire Discover board. | Ranking `C` preselected candidates costs work with `C`, not total board size. This only preserves the intended experience if window selection keeps relevant candidates; if it omits posts that should rank, it changes recall/order. | A persisted window adds write/rebuild state; a query-only window still needs an explicit coverage rule. Design is open, not an automatic optimization. |
| **G09(3) — keyset pagination** | `LIMIT/OFFSET` must walk past the first `O` rows before returning the next `P`. | A cursor anchored to the last row seeks after that key, so later-page work need not grow with `O`, given an ordering/access path that supports the seek. | Keyset itself need not add a table; cursor stability and exact ordered parity are required. |
| **G12 — one GlobalSearch board pool** | Video and Posts categories issue the same `readDiscoverFeed(null, 50)` concurrently. | Share that identical in-flight response: two equivalent board reads become one, while category filtering/state stays separate. This halves the duplicate request for that search load; it does not create a durable cache. | Client-only promise sharing, fenced by account/credentials/options. |
| **Watch / Shorts / Music / hashtag / mixed Discover** | These are lenses over the shared board or D73 feed query, with different tags, sort or rendering. | A shared query/prepare/tally fix benefits each rider without adding one custom optimization per screen. | Do not alter lens semantics (tag/render rules) as a side effect. |

### People graph and lists

| Planned work | Current work | Exact reason it can help | State / qualification |
|---|---|---|---|
| **G11 — batched follower counts** | For `P` people, a count can make about `P × ceil(F/100)` client calls; one 5,000-follower target is 50 calls. Mutuals also fetch each card's whole follower group. | Reuse the node's existing batched aggregate: count requests become one page-level aggregate (plus fallback only for missing keys), independent of each target's follower count. The server still performs aggregation work across the requested groups, but avoids serial client round trips. | Reconcile count semantics and private/denied/racing cases. No new endpoint/table if the existing aggregate is sufficient. |
| **G07 — list text/count enrichment** | Followers/following cards each read profile text; counts can be recomputed per person. | Fetch latest profile rows in bounded chunks and reuse known counts. Approximate request count changes from `P` reads to roughly `ceil(P/B)` chunk reads, plus existing face chunks. | Missing/private faces still degrade; keep human follow authority. No schema. |
| **G08 — bounded mutuals fallback** | One member enumeration per card can create `P` concurrent requests and a large latency/memory spike. | Bounded/background concurrency limits simultaneous work and lets the page paint progressively. It can reduce peak pressure and tail blocking. | It does **not** reduce total membership rows or total calls; G14 is the actual query-count reduction. No schema. |
| **G14 — mutuals intersection** | For each card, enumerate that person's followers and compare with the viewer's follows. | One page-level set intersection computes the overlap for all `P` visible groups in one statement, instead of `P` separate member-list requests and transferring those lists to the client. Database work still depends on set sizes. | Use only readable groups and the viewer's own membership set; no disclosure of other readers' graph. A dedicated layout is optional and unproven. |
| **G13 — maintained graph values** | `group_members` reads deduplicate event-history rows with a window; follower totals enumerate members; “latest followers” scans and sorts the group. | A maintained active count turns a repeat full membership dedup/count into a lookup; a maintained recent window turns scan+sort into a seek over the newest `K`. Rare edge writes pay maintenance so frequent reads do less work. | **High complexity:** likely migration/backfill, join/leave/delete hooks, exact count definition, freshness, reconciliation and rollback. The following-total side is still an explicit design gap; one by-user page is not an exact unbounded count. |

### Profile and group surfaces

| Planned work | Current work | Exact reason it can help | State / qualification |
|---|---|---|---|
| **G15 — profile header composition** | Follower count pages the target's full group in 100-row chunks; follow state reads all of `getMyGroups()`; own-profile count repeats the same count loop. | `/v3/groups/detail` already returns a batched group member count and whether the reader is a member. On a target's followers group, that can replace the serial follower-count pages and full-list yes/no check with one server composition. | No new table if existing seam suffices. Unify directory/profile count semantics. Exact scalable following total is **not** solved here; G13 design gate. |
| **G16 — multi-field face prepare** | Avatar and banner use the same profile-row SQL twice because face-prepare resolves one media field each time; lists pay two face requests per batch. | Resolve both media refs in one canonical face read: two profile-face D73 calls become one. For pages of faces, two batch calls become one. | Generic query-engine behavior; no schema, but authorization, collision refusal and URL parity need tests. |
| **G17 — dedupe before prepare** | A public post attached to both followers and Discover can produce two authorized `(doc, group)` rows for a follower. Client dedupes after prepare, so media work may run twice. | After access checks, dedupe identical `doc_id`s before prepare. The prepared-row count can fall from roughly `2P` to `P` for that overlap; the response still contains one post. | No schema. Only safe where output is document-centric; prove exact ordered output and denied/hidden controls. |
| **G18 — group faces per page** | Each of `G` My Groups/Discover cards runs two face queries: about `2G` D73 calls for the page (40 for 20 cards). | Batch all group IDs: two face queries for the page regardless of `G`; after G16, potentially one. | Client/query batching, no schema. Per-group unreadable-face fallback remains. |
| **G19(a) — stop per-page media recount** | Every group-media page fetches the page **and** counts the group's full media-post history. | Removing the full `count()` avoids rescanning history on each turn; `hasMore` can use `posts.length === limit`. | No schema, but no exact total label unless counted separately. A full final page may cause one extra empty request. |
| **G19(b) — maintained media count** | Exact total still requires scanning the group's media posts. | A maintained count makes the displayed total a lookup instead of a history scan. | **Persistent-state proposal:** migration/backfill and updates for create, edit, delete, hide/restore and attachment changes; not part of G19(a). |

### G10 is the proof step, not another optimization

G10 measures sustained behavior after absorption. It exists because none of the
mechanism-level explanations above proves whole-system capacity. The comparison
must include the actual writes, maintenance overhead, read work, and drain—not
just a fast isolated lookup.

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

**Why keyset helps:** with offset `O`, the database must traverse or discard the
preceding rows before returning page size `P`; with a matching cursor/order key,
it can resume after the last item. The desired change is page work tied to `P`,
not to how many earlier rows the reader has paged through. This is a query-path
claim to verify, not an assumed ClickHouse guarantee for every sort.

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

**Why G03 helps here:** today, a request for `P` post counts can cause a scan
over `E` engagement rows even though only `P` answers are displayed. The
candidate tally changes the read shape to authorized lookups for those `P`
targets. It trades repeated read aggregation for extra work on every relevant
engagement write and an explicit repair lifecycle. That trade is worthwhile
only if baseline wall time/bytes show the scan is material.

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

**Why G15 helps without a counter table:** one authenticated group-detail
request can return the target followers group's current aggregate count and
whether this viewer is a member. That replaces a client loop over 100-member
pages for follower count plus a separate whole-`getMyGroups()` follow check.
It does **not** make the target's following total constant-cost; that remains
paginated until a generic exact design is chosen.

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

**Why G18/G19(a) help:** group cards currently pay two D73 face reads each, so
the call count follows card count. Page batching pays two for the whole page.
The media grid's exact `count()` reads the entire group history on every page
turn; removing it makes later turns page-only, at the visible cost of dropping
or delaying the exact total. A maintained total restores that UI value but
reintroduces write/schema/reconciliation complexity as G19(b).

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
