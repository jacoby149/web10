# Scalability Gains: Absorb the Research, Scale the Surfaces

**Status: planning (11 December 2026).** Operator direction: incorporate the
measured research gains into the web10 architecture as **product work**, and
do future research **directly on the system** — early next year, on the rack.
This document is the queue for that. Every task below is product work: one
change and one comparison each, local tests first, research adapters kept out
of the measured product hot path. The program's **execution home is the
knowledge-base [`scale/`](README-v1.md) directory** — baselines,
receipts, the harness spec, and per-surface contracts live there; this doc
is the plan, `knowledge-base/scale/` is where the work gets proved.

The [closeout](../../../strategy/research-closeout-2026-12-11.md) is the last word on the
campaign: no paid cloud runs, no reopened leases, no recovery hosts. The rack
is a future **test environment, not a run authorization**. Numbers below are
transcribed from the banked evidence; each table row names the receipt that
owns the figure and what the figure does **not** prove.

## What the research established (with receipts)

| Gain | Measured (harness, frozen store) | Receipt | Transfers to | Does NOT prove |
|---|---|---|---|---|
| **Tallying** — counts maintained at write, read is a lookup | Comments 247,081,302 rows / 17.06 GB → 1,600 rows / 107,200 B (14 ms); reactions 91.9M / 7.1 GB and reposts 176.4M / 7.8 GB → the same lookup shape; two follow-up count reads 382,967,541 rows → 2,688 | [tally report](../../../../research/experiments/costfn/evidence/engagement-tally-20261119/RESULTS.md) · [contract](../../../web10-v3/db/tallies.md) | Any surface that counts engagement by scanning at read | Whole-feed performance; production write maintenance, invalidation or rollout (separate admission, D114) |
| **Skinny pin / attachment reads** — rank on skinny columns, materialize exact survivors | Uniform read 8.85 GB → 123.1 MB at exact parity; generic candidate discovery 82,897,093 rows / 3,385 ms before the skinny path | [pin receipt](../../../../research/experiments/costfn/evidence/skinny-pin-20261122/RESULTS.md) · [full-store hybrid](../../../../research/experiments/costfn/evidence/full-store-hybrid-20261126/RESULTS.md) | The data-movement budget (full-store hybrid 92,998,217 B/read vs the 123,119,689 B cited baseline, ratio 0.7553) | Latency: wall time **rose** (app-side generation fence); the layout is not adopted |
| **Windowed preparation** — identities first, canonical rules second | Canonical preparation stage 411.2 ms → 208.6 ms on the capped replay; the closeout handoff cites 22.4 s → 2.9 s (~7.8×) for the full-store single read | [contract](../../../../research/experiments/costfn/DAU-WINDOWED-PREPARATION.md) · [8×16 receipt](../../../../research/experiments/costfn/evidence/dau-reader-8x16-20261129/RESULTS.md) | Per-read broad candidate-universe scans in the prepare pass | The production prepare pass (production data shapes are its own) |
| **Shared query forms** — compile the form once, bind per request | Warm API CPU 1.3065 → 0.5132 core-s per feed (−61%) over a 60-feed light offer | [shared-forms receipt](../../../../research/experiments/costfn/evidence/dau-shared-query-forms-20261130/RESULTS.md) · [contract](../../../../research/experiments/costfn/DAU-SHARED-QUERY-FORMS.md) | Per-reader compiler work in the serving path | Hit rates on **production** traffic (never measured on real traffic); the distinct-reader control had zero reader-specific hits — not a reason to add Valkey |
| **Off-loop request-log writer** — metadata inserts off the ASGI loop | 884/900 in-window, zero outstanding at +3 s, all 4,992 metadata writes reconciled | [writer receipt](../../../../research/experiments/costfn/evidence/dau-api-log-writer-20261202/RESULTS.md) | Directly — a serving-path change, not a data-layout change | **Already merged** (6.37.9); rack verification and rollout remain |
| **Batched readable resolution** — one chunked query instead of K round trips | K1000: 7,535.705 ms per-group vs 213.980 ms batched readable | [K1000 results](../../../../research/experiments/costfn/K1000-RESULTS.md) | High-K authorization paths | **Promoted to the production default locally** (4.16.3); rollout gates OPEN (B01a/b/c) |

The one thing the campaign did **not** buy: a sustained-load pass. The DAU
peak never cleared its drain gate in any configuration, and no
1M-account capacity claim was ever banked. That measurement is owed to the
product, not to the harness — and it happens on the system that absorbed
these gains (Stage 4).

## What the research never touched

- **Followers and following as surfaces**, profiles, search, notifications.
  Nobody ever measured loading a follower or following list, gave it a
  budget, or ran a parity oracle on it.
- **Discover** — designed (one shared bounded candidate window computed once
  per node, dial settings re-sorting it at read) but **never measured**: no
  budget, no oracle, no load test.
- **The system under sustained load** — every calibration stop ran
  Following-shaped feed reads.

## The surfaces today (source-verified, this workspace)

**Feed (Following).** `readFeedPage` (`marketing/web10-social/src/data/feed.ts`)
issues one `w.query(buildFeedQuery(...))` per page. That SQL `LEFT JOIN`s
**whole-table aggregations** — `FROM reactions … GROUP BY ref_value`,
`FROM comments … GROUP BY post_id`, `FROM posts … GROUP BY repost_of` — into
every page, and `readFeedEngagementCounts` then **re-aggregates** the page's
post IDs in a second exact read (the in-query joins are scoped to the feed
groups while reaction/comment data is written to the discover group — the
reason the second read exists). The feed pays engagement aggregation
**twice per page**, and both passes grow with the node's total engagement,
not with the page. This is exactly the read pathology the tallying finding
collapses.

**People tab (operator, 11 December 2026: "just sluggish") — the cost is
source-proven.** The directory ("all") is the well-built one:
`listPeopleDirectory` is one server-side composition returning
`follower_count` from a **single batched** member-count query
(`_get_group_member_counts`, `api/app/v3/services/clickhouse.py:1866`), faces
are two batched queries, follow state is one `getMyGroups`. But **mutuals
cost a full `getGroupMembers` read per card — on every directory page, even
the plain "all" tab** (`fetchPeoplePage`, people.ts:269). The **following and
followers filters** (`fetchMyFollowingCards` / `fetchMyFollowersCards`) are
worse: per person, `getFollowersCount` (follows.ts:64) **pages through that
person's entire followers group in 100-row chunks** — a person with 5,000
followers costs 50 round trips for a single number, and it throws
"Membership changed while counting" on active accounts, degrading the count
to 0 — plus a per-person `w.read('profile')` for the face text. A 50-person
page over moderately popular people is hundreds of node reads, for numbers
the node already computes in one batched query for the directory.

**Discover — the biggest product surface.** The board read
(`readDiscoverFeed`) is a generic `w.read('posts', { groups: [discover],
limit, offset })`. Chronological (the default preset) is a plain board read,
but **ranked dial reads are the expensive path**: the node's board query
(`clickhouse.py:2989`) joins **two whole-collection GROUP BY scans** of
`reactions` and `comments` — each with a whole-collection `QUALIFY` dedup
window — ranks the entire board, then applies `LIMIT/OFFSET`. Its docstring
records the explicit choice: "no per-row subquery, **no maintained counter
table** (option B)" — exactly the read pathology the tallying finding (D114)
replaces. On top of the board read, `enrichBoard` (DiscoverScreen.tsx:616)
pulls, **per page**, `w.read('reactions', { limit: 500 })` and
`w.read('comments', { limit: 500 })` — 1,000 full engagement documents
transferred and counted **client-side**, capped (counts approximate beyond
500) — plus repost counts, own-repost fill, view counts (D86), the batched
face query, and a delivery-impression write per returned post. GlobalSearch
reads the same board pool twice (C05).

**Profile (owner + visitor).** The visitor's header pays the People tab's
count pathology *again, per load*: `countFollowers` → `getFollowersCount`
(`marketing/web10-social/src/data/follows.ts:64`) pages the target's **entire
followers group in 100-row chunks** (50,000 followers ≈ 500 round trips for
one header number, and it throws on mid-count membership change, degrading the
count), and `countUserFollowingReal` (`follows.ts:159`) does the same over
`byUserGroups`; `readFollow` answers a yes/no with a full `getMyGroups()`.
The owner's own profile traverses their own followers group the same way — a
creator's profile costs round trips proportional to their popularity. The face
is the same `faceSql` run **twice** over the one profile row (the face-prepare
resolves one media field per query, `query.py:106`), and a follower — the most
common creator-profile viewer — gets every public post **twice** from the
boundary CTE (followers + discover attachments) and pays prepare work for both
copies before the client dedupes. The feed lens (`ProfileFeed.tsx`) reads
reactions and comment counts **per post** (C08). The count semantics are split:
the directory's `follower_count` is the raw member aggregate (owner + `anyone`
rows included) while the profile's client count excludes them — the same
person shows different numbers on two surfaces. Source-verified contract:
[`knowledge-base/scale/surfaces/profiles.md`](surfaces/profiles.md).

**Groups (detail, media tab, lists).** The detail composition is the
well-built half: `GET /v3/groups/detail` returns the batched member count,
I3-scoped posts and server-side media resolution in one call — do not churn
it. The laggards: the **media tab re-runs a full-scan `count()` over the
group's entire posts collection on every page turn** (`readGroupMediaPage`,
`data/groups.ts:679`) alongside its `LIMIT/OFFSET` page — the same
OFFSET-and-recount anti-pattern G09 fences on the Discover board; and **both
group card lists (My Groups + the Discover directory) resolve faces per card**
— `resolveGroupFace` is one group per call, each call running two batched
face-prepare reads, `Promise.all`'d across the page (40 D73 queries for a
20-card page), where the People path already batches a whole page into two
queries. Source-verified contract:
[`knowledge-base/scale/surfaces/groups.md`](surfaces/groups.md).

**Node serving.** Off-loop `RequestLogWriter` merged (6.37.9,
`api/app/services/request_log_writer.py`); batched readable resolution is the
production default (4.16.3, rollout OPEN); Q01 exact-ID prepare pruning
merged (#1448, actual-host acceptance OPEN). The prepare pass
(`api/app/v3/endpoints/query.py` `_prepare_rows` / `_prepare_face`) resolves
face metadata per row (B03) and media metadata per document (B02).

`log_content_deliveries`), a write per read.

**Write path.** Delivery dedupe on read is already one SELECT + at most one
multi-row INSERT — do not rewrite it. Multi-destination write-authorization
fan-out (B09), the group-creation member loops (B05), and import writes
(B07) remain open in the batching queue.

## Why this is the whole app (the cross-surface theorem)

Operator, 11 December 2026: "the videos, music, discover, all are actually
discover and feed queries under the hood — if we address the inefficiencies
in discover, feed, people and groups tab, then we are golden." Verified: the
app's surfaces are **lenses over two shared read families + the people
graph** — the D73 feed query (following, the mixed feed's home read,
Discover's home read, the tuned surface, hashtag boards) and the node board
read (Discover chronological/ranked, Watch, Shorts, Music, global search,
group feeds, profile base posts) — and every family rides the same prepare
pass, readable resolution, compiler and delivery logging. The full verified
map (rider-by-rider, with source anchors) and the task → paying-surface
theorem live in [`scale/cross-surface.md`](diagrams/cross-surface.md). The
current table/write/read paths and proposed storage deltas are drawn in the
[`scale/dataflow-map.md`](diagrams/dataflow-map.md).
Consequences for the program: the baseline samples the **families**, not the
lenses (G01's request set already covers every rider); receipts score per
family, not per screen; and lens semantics (shorts' render gate, music's tag
model) stay the lens's problem — the program optimizes the shared paths only.

## The plan

Stages run in order; a stage starts only when the previous stage's gates are
banked. The baseline (G01) sets the altitude — every "if G01 shows X" gate
below is decided by that receipt, not by taste.

**Ordering (operator, 11 December 2026):** the receipts were feed-shaped, but
**Discover is the biggest product surface and People is known-sluggish**, so
the queue leads with those. The tally seam (G03) is Stage 1 because both the
Discover ranked join and the feed's counts collapse onto it — it is shared
substrate, not a feed task. The feed's remaining read-path work (G04–G06)
runs after the two surfaces it was benchmarked against. People gets the deep
cut, not just the fan-out fix: the write path already knows every edge
change, so the graph's maintained values (G13) and intersections (G14) are
the same digging the campaign did on the feed — writer fanout, seek-not-scan,
forms shared across people. The surface contract owns the mapping:
[`knowledge-base/scale/surfaces/people.md`](surfaces/people.md).
Profile and Groups join the same stage: their costs are source-proven (the
per-load count fan-out, the per-card face fan-out, the per-turn full-scan
count) and their shallow fixes ride seams that already exist —
[`knowledge-base/scale/surfaces/profiles.md`](surfaces/profiles.md)
and [`knowledge-base/scale/surfaces/groups.md`](surfaces/groups.md).

### Stage 0 — Baseline (set the altitude)

- [ ] **G01 — Baseline real web10 on the rack.** A pinned production
  revision, a disposable node, ordinary Social requests — not the research
  harness. Primary subjects, in order: **the Discover board** (one
  chronological page and one ranked dial read at deep offsets), **the People
  tab** (the directory page with mutuals, plus the following and followers
  filters), **a popular creator's profile** (the visitor path — its count
  fan-out is proportional to the target's popularity, so pick the node's
  largest-following creator — and the owner's own profile), **a group detail
  page** (the feed read plus a second media-tab page turn, to expose the
  full-scan count), then one Following feed page, plus a short repeatable
  burst.
  Record per request: end-to-end wall time, worker CPU, database call count,
  rows and logical bytes per statement, exact responses. Deliverable: a
  baseline receipt with the stage-level cost breakdown — which stage owns the
  wall time on each surface. This receipt decides the priority of G03/G09/G11/G15/G18/G19
  and the shape of G10. A verified short-burst result, never a capacity claim.
- [ ] **G02 — Verify the merged serving wins on the target build.** (a)
  `RequestLogWriter` queue saturation and shutdown drain on the rack — the
  fix is already on the branch (6.37.9); verify it, do not reimplement it.
  (b) The batched-readable rollout gates: B01a real-schema lifecycle, B01b
  approved dev/production verification, B01c ordinary-read verification.
  (c) Q01-VERIFY actual-host acceptance. One verification PR per item, each
  with its receipt.

### Stage 1 — The two substrates (parallel tracks, gated by G01)

- [ ] **G11 — People: stop re-counting followers per person.** Source-proven
  without the baseline: `getFollowersCount`
  (`marketing/web10-social/src/data/follows.ts`) pages through a person's
  **entire followers group** in 100-row chunks (and throws
  "Membership changed while counting" on active accounts, degrading to 0);
  the following/followers lists call it **per person**; the directory's
  mutuals do a full `getGroupMembers` read **per card**. The node already
  computes the same number batched — `_get_group_member_counts`
  (`api/app/v3/services/clickhouse.py:1866`, one deduplicated query; the D0
  directory returns `follower_count` from it at :4277). Fix: the lists and
  directory fetch per-page follower counts through one batched aggregate
  (reusing the D0 directory's server-side count where the list is a subset of
  it), with the per-person loop only as a fallback for keys the aggregate
  can't see. Gates: counts exact vs the per-person read at 1/10/100, including
  private/denied/changed-mid-count cases; request budgets pinned; no new node
  surface (the aggregate already exists — if a new seam is genuinely needed
  for cross-node or foreign providers, that is a separate design with D60
  review).
- [ ] **G03 — Tally read seam (D114 as product work; shared substrate).**
  Only if G01 shows engagement counting owns meaningful wall time or bytes —
  the ranked Discover query's two whole-collection GROUP BY scans and the
  feed's are the same pathology. The generic maintained tally satellite
  `(doc_id, counter_name, scope_key, value UInt64)` in the fanout family,
  maintained at write time; **the app names the counters as recipe data and
  the node enforces reader access** plus scope completeness before serving
  (I3 — never cached authority). Consumers: the Discover ranked board's
  engagement join, **the Discover screen's per-page `enrichBoard` reads**
   (the capped 500-reaction + 500-comment document reads counted client-side,
   repost counts, own-repost fill, and view counts all become exact
   I3-scoped lookups), `readFeedEngagementCounts`, and the profile-feed counts
   (C08) all become lookups. Gates **before** any timing: exact values against
  raw counts, denied reads, write→visible freshness. No Social-specific table
  at the node (D60). ≤500 code/test lines per API→ClickHouse authorization
  PR.

### Stage 2 — The four surfaces

- [ ] **G15 — Profile: header as one composition (existing generic seams).**
  Source-proven without the baseline: the visitor's header runs
  `countFollowers` → `getFollowersCount` (pages the target's **entire
  followers group** in 100-row chunks — a 50,000-follower creator costs ~500
  round trips for one header number, and it throws "Membership changed while
  counting" on active accounts, degrading the count) and
  `countUserFollowingReal` (the same traversal over `byUserGroups`);
  `readFollow` answers a yes/no with a full `getMyGroups()`; and the owner's
  own profile traverses their own followers group the same way — a creator's
  profile costs round trips proportional to their popularity. The count
  semantics are split: the directory's `follower_count` is the raw member
  aggregate (owner + `anyone` grant rows included) while the profile's client
  count excludes them — the same person shows different numbers on two
  surfaces. Fix: **one `GET /v3/groups/detail` on the followers group**
  answers the follower count (`member_count`, from the batched aggregate)
  **and the follow state (`is_member`)** and join policy in a single round
  trip; the following count remains a paginated by-user read until its exact scalable
  replacement is designed. Do not claim a single bounded page is an exact
  count for an arbitrarily large following list; G13 must explicitly cover a
  generic per-principal membership tally if G01 shows this count is material.
  The owner path drops its follower-count traversal in the same change.
  **Unify the count semantics**: define the follower count once (the server
  aggregate, with the reserved-principal exclusion) and have the directory,
  the profile and the group detail serve the same number. Gates: the header's
  both counts + follow state land in a bounded number of round trips — pinned,
  independent of the target's popularity — at 1/10/100 and at a 50,000-
  follower synthetic creator; counts exact vs the current per-person read
  incl. private/denied/changed-mid-count and zero-follower (a real 0 renders,
  never hidden); no new node surface (the seams exist — a Social-specific
  profile endpoint is a D60 rejection). Contract:
  [`knowledge-base/scale/surfaces/profiles.md`](surfaces/profiles.md).
- [ ] **G09 — Discover: a better way to read the board.** The ranked board
  query (`api/app/v3/services/clickhouse.py:2989`) re-aggregates the **entire
  reactions and comments collections** (with a whole-collection dedup window)
  on every dial change, ranks the whole board, then applies `LIMIT/OFFSET` —
  its docstring records the explicit choice of "no maintained counter table"
  (option B), which G03 replaces. Three bounded changes, one at a time, each
  measured against the G01 baseline: (1) rank from the tally (G03) instead of
  the two whole-collection scans; (2) a **bounded candidate window** — the
  shared window computed once, dial settings re-sorting the window at read
  instead of re-ranking the whole board; D60-constrained: app-level
  materialization through ordinary primitives or a genuinely generic
  query-engine capability, IX-DATE (recent-Discover feasibility) the first
  storage investigation in the shared-typed-indexes lane; (3) **keyset
  pagination** instead of `OFFSET` on the board read, so page cost stops
  growing with offset. One design document + local prototype measured against
  G01 before any integration; exact ordered parity per change.
- [ ] **G12 — Discover: one board pool, not two.** GlobalSearch (Video and
  Posts) issues two identical `readDiscoverFeed(null, 50)` reads
  (batching C05): share the one in-flight board pool, keep independent
  category state/filtering/errors; one pool read instead of two, fenced on
  credential/account change.
- [ ] **G07 — C10b: batch the list enrichment.** Latest profile text in
  bounded chunks plus reused list counts for both the followers and following
  lists; missing/denied fallbacks and the human follow state preserved;
  request budgets pinned at 1/10/100.
- [ ] **G13 — Maintained membership counters (the deep G11).** The graph is
  write-mostly, read-forever: `group_members` carries the edge sequence
  (`joined_at`) but every read pays a `QUALIFY` dedup window until the
  background merge. Platform-maintained active-member values per group,
  updated by the write path on follow/unfollow (the D113/D114 fanout family —
  the platform maintaining its own structures, D60-clean), served only while
  they match the raw deduplicated count, with drift reconciliation and a
  freshness gate **before** G11's batched scan becomes a lookup. Second
  satellite value: the **latest-followers window** — the creator's "latest
  followers" hot case turns from a read-time scan+sort into a seek. Same
  maintenance machinery as G03; the surface contract owns the gates
  (`knowledge-base/scale/surfaces/people.md`).
- [ ] **G14 — Mutuals as an intersection, not an enumeration (the deep G08).**
  The Facebook/Twitter "N mutual friends" primitive in generic form: *shared
  membership of groups I can read, against a principal I control*. One
  statement per page of readable groups computes `count(DISTINCT members ∩
  my own memberships)` — I3-clean by construction (my memberships are my
  scope; no other reader's state is revealed; a card's group is readable
  because the card is on the page). Replaces the per-card `getGroupMembers`
  fan-out; whether a dedicated intersection layout is ever warranted (vs the
  join) is the shared-typed-indexes lane's next investigation after IX-DATE.
  Gate: equal to the per-card enumeration at 1/10/100 people, one statement,
  hidden/denied/edge cases included.
- [ ] **G08 — Bound the mutuals enumeration (fallback track).** Bounded/
  backgrounded per-card reads while G14's gates pass; exactness across
  membership pagination and hidden-member denial required. G14 supersedes it
  when it lands.
- (Follower counts as maintained tallies: a candidate once G03 is working —
  noted, not admitted.)
- [ ] **G18 — Groups: faces in one batch, not one per card.** Source-proven:
  `resolveGroupFace` resolves **one group per call** — two batched
  face-prepare reads per group (avatar field, banner field) — and both the
  My Groups list and the Discover directory `Promise.all` it across the page:
  40 D73 queries for a 20-card page, where the People path already batches a
  whole page of cards into two queries. Fix: batch the page's group ids into
  one `resolveFaceMedia` call (the identity SQL selects the latest doc per
  `group_id` in scope; two face reads for the whole page, independent of G16.
  If G16 later lands, this falls to one read per page as a separate measured
  gain). Keep the per-group degradation (a face the
  reader cannot read leaves that card the gradient, the rest paint), the
  in-flight sharing for overlapping pages, and the shared card's contract
  with the marketing Discover. Gates: request budget pinned per page,
  independent of card count, at 1/10/100 groups; faces exact vs the per-group
  path incl. private/draft/unreadable identities. Contract:
  [`knowledge-base/scale/surfaces/groups.md`](surfaces/groups.md).
- [ ] **G19 — Groups: the media grid without the full-scan count.**
  Source-proven: `readGroupMediaPage` runs a full-scan `count()` over the
  group's **entire posts collection on every media-tab page turn**, alongside
  its `LIMIT/OFFSET` page — the same OFFSET-and-recount anti-pattern G09
  fences on the Discover board, and the scan grows with the group's total
  history, not the page. Two steps, one comparison each: (a) **now,
  client-side** — drop the per-turn count; `hasMore = posts.length ===
  limit`; the "N photos" label becomes first-page-only (computed once, or
  hidden until it lands in the background) — the endless-grid pattern the big
  platforms use for media walls; (b) **after G13's machinery, node,
  generic** — a maintained media count per group (the group-scoped counter
  updated at write time when a post with media enters/leaves the group; the
  same satellite family and drift-reconciliation gate; the node maintains its
  own structure — D60-clean, no app concept named). Gates (a): grid content +
  order exact vs the current read, `hasMore` correct on the final partial
  page, zero `count()` queries after the first page turn. Gates (b): exact vs
  raw at 1/10/100 groups, denied/hidden posts never counted, drift detected
  and reconciled before serving. Keyset on the media tab stays a fence (the
  G09(3) treatment) until the G01 baseline shows the offset cost is real.
  Contract: [`knowledge-base/scale/surfaces/groups.md`](surfaces/groups.md).

### Stage 3 — Feed read path (the research receipts' home turf; after the surfaces)

- [ ] **G04 — Prepare-path batching (existing bites, promoted).** B02a/B02b
  owner-scoped media-metadata batching; B03a/B03b face-prepare dedupe; C09
  Following-aggregate consolidation. These are source-verified N+1s on every
  feed page; each keeps its own claim, gates and one-comparison rule from
  [batching-performance.md](../../../strategy/batching-performance.md).
- [ ] **G05 — Windowed preparation on the node prepare pass.** Only if G01
  shows the prepare pass scanning a broad candidate universe: propose page
  identities first, apply the canonical rules second (the research ordering,
  [contract](../../../../research/experiments/costfn/DAU-WINDOWED-PREPARATION.md)),
  one change, one comparison, exact ordered parity.
- [ ] **G06 — Shared query forms: measure reuse before infrastructure.**
  Count hits and misses for generic forms **separately** from reader-specific
  values on real first-use and repeat traffic; measure compiler CPU before
  anyone proposes a Rust port. **Run the graph surfaces first** — the
  following/followers list reads are form-identical across people ("paged
  deduped members of `X/followers`", X bound per person), so the graph has
  the program's highest expected hit rate (the distinct-reader feed control
  had zero). A bounded product implementation only if the data justifies it:
  immutable checksummed SQL shapes, principal/group/UUID slots constrained
  and rebound per request, live policy checks, no cached hit authorizing a
  request. **No Valkey, no Rust, until this measurement says so.**
- [ ] **G16 — Multi-field face-prepare (node, generic engine capability).**
  The face-prepare resolves one media field per query
  (`api/app/v3/endpoints/query.py` `_prepare_face`), so the profile face
  costs **two full D73 calls** (auth + canonical face read) over a single
  profile row, and every face list (people, groups) pays two batched reads
  per page. Capability: resolve two named media fields in one face-prepare —
  one canonical read, two `urlField`s. D60-clean (an engine feature, no app
  concept). Gates: minted URLs exact vs the two-query path at 1/10/100
  incl. missing/ambiguous authority (a face with no authority mints nothing,
  as today); the urlField-collision refusal unchanged; ≤500 code/test lines.
  Contract: [`knowledge-base/scale/surfaces/profiles.md`](surfaces/profiles.md).
- [ ] **G17 — Pre-prepare row dedupe (node, generic engine capability).**
  Source-proven: the query engine's boundary CTE returns one row per
  (doc, group); a public post attached to both the followers group and
  discover reaches a signed-in **follower** — the most common creator-profile
  viewer — twice, and the prepare pass mints media for **both copies** before
  the client dedupes by `doc_id`. Fix: dedupe by `doc_id` across the scope
  groups **before** the prepare pass. Post-authorization (the boundary CTE
  has already run its I3 checks) — no authority change: the same docs are
  allowed and the same docs denied. Gates: exact ordered parity vs current
  responses; the two-group fixture (a follower reading a creator's profile)
  shows the prepared row count halved with identical URLs; negative controls
  on the I3 anti-joins (moderated/blocked/hidden posts still excluded).
  Contract: [`knowledge-base/scale/surfaces/profiles.md`](surfaces/profiles.md).

### Stage 4 — Scalability on the system (early next year, separately admitted)

- [ ] **G10 — Research on the system itself.** After the gains are absorbed,
  measure the absorbing system on the rack (2× Xeon E5-2698 v3: 64 threads /
  128 GiB / 1.09 GB/s guaranteed disk — more compute and memory than the
  c-32 droplet the campaign ran on, disk is the one weaker resource and the
  campaign's own budgets were computed against that array): the
  realism-contract rates (a 1M-account day needs 2.9 average / 15 peak reads
  per second; the disk line allows 73 MB per read at the guaranteed
  bandwidth), sustained windows with the drain gate. The machine being
  measured is the machine web10 lives on. The rack is a test environment, not
  an authorization: a separate operator directive when it starts, no
  automatic continuation.

## Fences

- No paid cloud runs; no reopened leases; every receipt and failed attempt
  preserved. Nothing here authorizes the campaign's harness machinery to
  run again.
- **D60:** no app-specific surface in `api/`. The tally is a generic
  satellite; the app supplies the counter's meaning as data. The discover
  window, if it ships, lives where D60 allows.
- **I3:** no cached authority, ever. Every write retains its live node
  check; a cached hit never authorizes a request.
- One change and one comparison per task. Local tests first. Keep research
  adapters out of the measured product hot path.
- A verified short-burst result is not a sustained-capacity claim. Never
  turn a stopped run into a capacity number.
- **Do not adopt the hybrid skinny-attachment write layout.** Wall time rose
  with it (the generation fence sits app-side, about a second), and the disk
  line is not currently binding — the full-store profile at 93 MB/read lands
  inside the 73 MB/read allowance after the measured reduction. Revisit only
  if the G01 baseline shows disk binding.
- Permission-touching optimizations carry the security-method review and
  negative controls; API→ClickHouse authorization changes stay ≤500
  code/test lines per PR.
- Existing batched paths stay as they are (`log_content_deliveries`, the
  group-list member counts, `resolve_pinned_ads` target fetching) — the plan
  names what to change, not what to churn.

## Claim discipline

Every task reports: before/after database command counts, HTTP request
counts, payload sizes, and result correctness at 1/10/100 items, with
denied/missing/deleted/duplicate inputs asserted, not averaged away.
Connected p50/p95 and first-paint/settled latency are measured separately
from command counts — a test proving lower call counts is not evidence of
lower production latency; both measurements are kept when claiming the
result. G03–G06 additionally require exact ordered response parity against
the pre-change behavior before any timing is reported, and a fresh diverse
review for any change touching readable-set semantics.
