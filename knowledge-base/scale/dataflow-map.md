# Social scale plan: diagram index and optimization rationale

This page is the **index and cause/effect summary**. Each diagram lives in its
own focused file, with that scenario's rationale beside it. Read solid/current
paths as shipped implementation; dashed **PROPOSED** paths are candidates, not
approved migrations or runtime changes.

## Pick a scenario diagram

| Diagram | What it traces | Main optimization question |
|---|---|---|
| [Canonical tables](dataflow-tables.md) | `documents`, `doc_groups`, `group_contracts`, `group_members`, moderation exclusions | Which table is canonical for content, placement, policy and membership? |
| [Post and feed](dataflow-post-feed.md) | Post/media write → authorized feed read → prepare | Why batching, windowed preparation, keyset and candidate windows change read work |
| [Engagement](dataflow-engagement.md) | Reaction/comment write → count assembly → proposed tally lookup | Why whole-collection engagement scans are expensive and what G03 adds |
| [Follow and profile](dataflow-follow-profile.md) | Index to six focused charts: current load, G15, G13, G14, G16, G17 | Each chart answers one read/write question; avoids combining current behavior with five unrelated treatments |
| [Groups and media](dataflow-groups.md) | Join/publish → group card/detail/media read | Why group-face batching and removing per-turn recounts help; what G19(b) adds |

The [cross-surface map](cross-surface.md) explains which other screens ride the
same two read families and people graph.

## Why the planned changes help, in one pass

These are **mechanism explanations, not measured production speedups**. G01
decides which cost dominates on the real system. Let `E` be readable engagement
rows, `P` the rows/cards on a page, `F` one target's follower count, `G` group
cards in a page, `O` a page offset, `B` a bounded batch size, and `C` a candidate
window size. A bounded number of requests does not mean constant database CPU.

### Shared serving and read substrates

| Item | Why it can help | Persistent state? |
|---|---|---|
| **G02 — serving wins** | The off-loop request-log writer stops a synchronous metadata insert from holding the ASGI event loop; batched readable resolution turns per-group authorization trips into chunked requests; exact-ID prepare pruning avoids preparing losing candidates. These reduce blocking, network turns and wasted prepare work—not live authorization. | No new schema expected; verify merged behavior/rollout gates. |
| **G03 — tally seam** | A count for `P` displayed targets can currently cause scans/deduplication over `E` engagement rows per page/dial. A complete authorized tally scope changes reads to target lookups and can remove Discover's 500+500 client cap. | **Yes, likely:** write maintenance, schema/backfill, freshness, drift repair and rollback. Research did not ship production maintenance. |
| **G04 — prepare batching** | Feed preparation can issue about `3P` media metadata reads plus `P` face reads. Distinct-ref/owner chunking replaces per-row round trips with bounded chunk requests; unique refs and bytes remain. | No new data projection; generic API/query changes still require parity/security tests. |
| **G05 — windowed preparation** | If G01 finds prepare scanning a broad universe, selecting page identities first means preparing page candidates rather than rows that will be discarded. | Not a storage change by itself; only useful if the baseline confirms that broad scan. Exact ordering/rules must remain. |
| **G06 — shared query forms** | Identical SQL structures can repeat parse/compile work even when only group/principal values differ. Reusing an immutable form can remove repeated compiler CPU while rebinding and rechecking authority per request. | No schema; only if production hit/miss data supports it. No presumed Valkey/Rust win. |

### Discover and board-family riders

| Item | Why it can help | Persistent state? |
|---|---|---|
| **G09(1) — tally-driven ranking** | Ranking can look up counts for candidate post IDs instead of scanning all `E` engagement rows for each dial/page. Depends on G03 exact scopes. | Inherits G03. |
| **G09(2) — bounded candidate window** | Rank `C` selected candidates rather than the whole board. If candidates omit posts that should rank, recall/order changes; candidate coverage must be proven, not hand-waved. | **Possibly:** persisted windows need write/rebuild lifecycle; query-only window still needs coverage rules. |
| **G09(3) — keyset pagination** | OFFSET walks past `O` earlier rows before returning `P`; a cursor can resume after the last returned key, so page cost need not grow with offset if the sort/access path supports the seek. | Keyset alone need not add a table. |
| **G12 — one GlobalSearch board pool** | Video and Posts categories issue the same `readDiscoverFeed(null, 50)` concurrently. Share one in-flight response instead of paying for two identical reads; preserve separate filters/state. | Client-only. |
| **Watch, Shorts, Music, hashtag, mixed Discover** | These are board/feed-family lenses with different filters/rendering. Shared fixes carry through without creating per-lens implementations. | No separate state; preserve each lens's semantics. |

### People, Profile and Groups

| Item | Why it can help | Persistent state? |
|---|---|---|
| **G11 — People counts** | Current follower count can take `P × ceil(F/100)` client calls; one 5,000-follower target is 50. Reuse the node's existing batched aggregate to replace serial page calls with one per-page aggregate plus fallback. Server aggregation still depends on requested groups. | No new schema if existing aggregate works; unify count semantics. |
| **G07 — list enrichment** | One profile-text read per person becomes bounded chunks (`P` → roughly `ceil(P/B)`); reuse counts already loaded for the list. | No new schema. |
| **G08 — bounded mutuals fallback** | Limits simultaneous per-card reads and lets the page paint progressively. | No schema, but total calls/rows remain; this controls concurrency, not total work. |
| **G14 — mutuals intersection** | One page-level set-intersection statement replaces `P` member-list requests and client-side list transfers. Database work still depends on set sizes; scope is limited to groups the reader can read and the reader's own membership. | No dedicated table required initially; any special layout is separately unproven. |
| **G13 — graph counters/windows** | A maintained group count avoids repeat dedup/count windows; a latest-followers window replaces a full scan+sort with a seek. Rare edge writes pay maintenance for frequent reads. | **Yes, likely:** migrate/backfill, update join/leave/tombstones, define freshness, reconcile and rollback. Exact scalable following-total design remains open. |
| **G15 — profile header** | One existing `groups/detail` call can provide follower-group count + `is_member`, replacing follower count page loops and the separate full `getMyGroups()` follow check. | No new schema if existing seams suffice. It does **not** solve exact unbounded following total. |
| **G16 — multi-field face prepare** | The same profile face query runs once for avatar and once for banner; resolve both refs in one canonical face read (2 calls → 1). | No schema; generic query-engine behavior, with URL authority/collision/parity gates. |
| **G17 — dedupe before prepare** | A post attached to followers + Discover can arrive twice for a follower and be prepared twice before client dedupe. After authorization, deduping identical doc IDs can reduce prepare work from ~`2P` rows to `P`. | No schema; only when response semantics are document-centric; prove denied/hidden controls. |
| **G18 — group faces** | Two face queries per group means `2G` calls (40 for 20 cards). Page batching makes that two calls, then potentially one after G16. | No schema; client/query batching. |
| **G19(a) — group media page** | The exact media `count()` scans full group history every turn. Removing it makes turns page-only. | No schema; exact “N photos” total is removed/delayed, and a full final page can cause one extra empty fetch. |
| **G19(b) — maintained media count** | Makes that exact total a lookup instead of a history scan. | **Yes, likely:** create/edit/delete/hide/restore and attachment lifecycle, backfill, drift/freshness and rollback. Separate from G19(a). |

**G10 is not another optimization:** it is the separately admitted sustained
system proof. It must include actual writes, maintenance overhead, read work and
drain behavior. Mechanism-level wins do not prove capacity.

## Complexity boundary

The product stays coherent if canonical truth remains `documents`, `doc_groups`,
`group_contracts`, and `group_members`; surface code uses a small set of generic
query/batch seams; and derived state is added only with one migration/rebuild,
freshness/reconciliation, and rollback story. It gets “Frankenstein” if every
screen grows its own counter, cache, invalidation, and fallback.

The scale queue and contracts are indexed from
[`../strategy/scalability-gains.md`](../strategy/scalability-gains.md). The
current schema, tally status, and separate D113 group-delivery research design
remain the source-of-truth references linked from the individual diagrams.
