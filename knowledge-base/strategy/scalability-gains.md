# Scalability Gains: Absorb the Research, Scale the Surfaces

**Status: planning (11 December 2026).** Operator direction: incorporate the
measured research gains into the web10 architecture as **product work**, and
do future research **directly on the system** — early next year, on the rack.
This document is the queue for that. Every task below is product work: one
change and one comparison each, local tests first, research adapters kept out
of the measured product hot path.

The [closeout](research-closeout-2026-12-11.md) is the last word on the
campaign: no paid cloud runs, no reopened leases, no recovery hosts. The rack
is a future **test environment, not a run authorization**. Numbers below are
transcribed from the banked evidence; each table row names the receipt that
owns the figure and what the figure does **not** prove.

## What the research established (with receipts)

| Gain | Measured (harness, frozen store) | Receipt | Transfers to | Does NOT prove |
|---|---|---|---|---|
| **Tallying** — counts maintained at write, read is a lookup | Comments 247,081,302 rows / 17.06 GB → 1,600 rows / 107,200 B (14 ms); reactions 91.9M / 7.1 GB and reposts 176.4M / 7.8 GB → the same lookup shape; two follow-up count reads 382,967,541 rows → 2,688 | [tally report](../../research/experiments/costfn/evidence/engagement-tally-20261119/RESULTS.md) · [contract](../web10-v3/db/tallies.md) | Any surface that counts engagement by scanning at read | Whole-feed performance; production write maintenance, invalidation or rollout (separate admission, D114) |
| **Skinny pin / attachment reads** — rank on skinny columns, materialize exact survivors | Uniform read 8.85 GB → 123.1 MB at exact parity; generic candidate discovery 82,897,093 rows / 3,385 ms before the skinny path | [pin receipt](../../research/experiments/costfn/evidence/skinny-pin-20261122/RESULTS.md) · [full-store hybrid](../../research/experiments/costfn/evidence/full-store-hybrid-20261126/RESULTS.md) | The data-movement budget (full-store hybrid 92,998,217 B/read vs the 123,119,689 B cited baseline, ratio 0.7553) | Latency: wall time **rose** (app-side generation fence); the layout is not adopted |
| **Windowed preparation** — identities first, canonical rules second | Canonical preparation stage 411.2 ms → 208.6 ms on the capped replay; the closeout handoff cites 22.4 s → 2.9 s (~7.8×) for the full-store single read | [contract](../../research/experiments/costfn/DAU-WINDOWED-PREPARATION.md) · [8×16 receipt](../../research/experiments/costfn/evidence/dau-reader-8x16-20261129/RESULTS.md) | Per-read broad candidate-universe scans in the prepare pass | The production prepare pass (production data shapes are its own) |
| **Shared query forms** — compile the form once, bind per request | Warm API CPU 1.3065 → 0.5132 core-s per feed (−61%) over a 60-feed light offer | [shared-forms receipt](../../research/experiments/costfn/evidence/dau-shared-query-forms-20261130/RESULTS.md) · [contract](../../research/experiments/costfn/DAU-SHARED-QUERY-FORMS.md) | Per-reader compiler work in the serving path | Hit rates on **production** traffic (never measured on real traffic); the distinct-reader control had zero reader-specific hits — not a reason to add Valkey |
| **Off-loop request-log writer** — metadata inserts off the ASGI loop | 884/900 in-window, zero outstanding at +3 s, all 4,992 metadata writes reconciled | [writer receipt](../../research/experiments/costfn/evidence/dau-api-log-writer-20261202/RESULTS.md) | Directly — a serving-path change, not a data-layout change | **Already merged** (6.37.9); rack verification and rollout remain |
| **Batched readable resolution** — one chunked query instead of K round trips | K1000: 7,535.705 ms per-group vs 213.980 ms batched readable | [K1000 results](../../research/experiments/costfn/K1000-RESULTS.md) | High-K authorization paths | **Promoted to the production default locally** (4.16.3); rollout gates OPEN (B01a/b/c) |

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

**Following list.** `fetchMyFollowingCards` (`data/people.ts`): one
`getMyGroups`, then **per person** a `resolveFollowerCount` read and a
`w.read('profile', groups=[…/followers])` read, then the batched face pass.
N people ≈ 2N node reads plus faces.

**Followers list.** `fetchMyFollowersCards`: the same shape —
`listFollowers(me)` plus per-person count read plus per-person profile read.

**Discover.** `readDiscoverFeed`: a generic `w.read('posts', { groups:
[discover], limit, offset })` — no engagement join, so cheaper than the feed
by construction — but `resolvePostAuthors` fans out per author (C07), the
screen's counts fan out per post (C08), and every returned post logs a
delivery impression (D86; `log_content_deliveries`), a write per read.

**Node serving.** Off-loop `RequestLogWriter` merged (6.37.9,
`api/app/services/request_log_writer.py`); batched readable resolution is the
production default (4.16.3, rollout OPEN); Q01 exact-ID prepare pruning
merged (#1448, actual-host acceptance OPEN). The prepare pass
(`api/app/v3/endpoints/query.py` `_prepare_rows` / `_prepare_face`) resolves
face metadata per row (B03) and media metadata per document (B02).

**Write path.** Delivery dedupe on read is already one SELECT + at most one
multi-row INSERT — do not rewrite it. Multi-destination write-authorization
fan-out (B09), the group-creation member loops (B05), and import writes
(B07) remain open in the batching queue.

## The plan

Stages run in order; a stage starts only when the previous stage's gates are
banked. The baseline (G01) sets the altitude — every "if G01 shows X" gate
below is decided by that receipt, not by taste.

### Stage 0 — Baseline (set the altitude)

- [ ] **G01 — Baseline real web10 on the rack.** A pinned production
  revision, a disposable node, ordinary Social requests — not the research
  harness. One Following feed page plus a short repeatable burst, **and one
  page of each of the three never-measured surfaces** (followers list,
  following list, Discover). Record per request: end-to-end wall time, worker
  CPU, database call count, rows and logical bytes per statement, exact
  responses. Deliverable: a baseline receipt with the stage-level cost
  breakdown — which stage owns the wall time on each surface. This receipt
  decides the priority of G03/G05/G09 and the shape of G10. A verified
  short-burst result, never a capacity claim.
- [ ] **G02 — Verify the merged serving wins on the target build.** (a)
  `RequestLogWriter` queue saturation and shutdown drain on the rack — the
  fix is already on the branch (6.37.9); verify it, do not reimplement it.
  (b) The batched-readable rollout gates: B01a real-schema lifecycle, B01b
  approved dev/production verification, B01c ordinary-read verification.
  (c) Q01-VERIFY actual-host acceptance. One verification PR per item, each
  with its receipt.

### Stage 1 — Feed read path (the biggest lever; gated by G01)

- [ ] **G03 — Tally read seam (D114 as product work).** Only if G01 shows
  engagement counting owns meaningful wall time or bytes. The generic
  maintained tally satellite `(doc_id, counter_name, scope_key, value
  UInt64)` in the fanout family, maintained at write time; **the app names
  the counters as recipe data and the node enforces reader access** plus
  scope completeness before serving (I3 — never cached authority). The feed
  query joins the tally instead of the whole-table GROUP BY,
  `readFeedEngagementCounts` becomes a page lookup, and the profile-feed
  counts (C08) use the same seam. Gates **before** any timing: exact values
  against raw counts, denied reads, write→visible freshness. No
  Social-specific table at the node (D60). ≤500 code/test lines per
  API→ClickHouse authorization PR.
- [ ] **G04 — Prepare-path batching (existing bites, promoted).** B02a/B02b
  owner-scoped media-metadata batching; B03a/B03b face-prepare dedupe; C09
  Following-aggregate consolidation. These are source-verified N+1s on every
  feed page; each keeps its own claim, gates and one-comparison rule from
  [batching-performance.md](batching-performance.md).
- [ ] **G05 — Windowed preparation on the node prepare pass.** Only if G01
  shows the prepare pass scanning a broad candidate universe: propose page
  identities first, apply the canonical rules second (the research ordering,
  [contract](../../research/experiments/costfn/DAU-WINDOWED-PREPARATION.md)),
  one change, one comparison, exact ordered parity.
- [ ] **G06 — Shared query forms: measure reuse before infrastructure.**
  Count hits and misses for generic forms **separately** from reader-specific
  values on real first-use and repeat traffic; measure compiler CPU before
  anyone proposes a Rust port. A bounded product implementation only if the
  data justifies it: immutable checksummed SQL shapes, principal/group/UUID
  slots constrained and rebound per request, live policy checks, no cached
  hit authorizing a request. **No Valkey, no Rust, until this measurement
  says so.**

### Stage 2 — Following / followers (the never-measured surfaces)

- [ ] **G07 — C10b: batch the list enrichment.** Latest profile text in
  bounded chunks plus reused list counts for both the followers and following
  lists; missing/denied fallbacks and the human follow state preserved;
  request budgets pinned at 1/10/100.
- [ ] **G08 — C10c: bound the mutuals enumeration.** Bounded/backgrounded
  mutuals; a generic membership batch/intersection seam only after its
  privacy design; exactness across membership pagination and hidden-member
  denial required.
- (Follower counts as maintained tallies: a candidate once G03 is working —
  noted, not admitted.)

### Stage 3 — Discover

- [ ] **G09 — Candidate-window design after the baseline.** G01's numbers
  first. The design intent — a shared bounded candidate window computed once,
  dial settings re-sorting it at read — is constrained by D60: the node stays
  generic, so the window lives either as app-level materialization through
  ordinary primitives or as a genuinely generic query-engine capability.
  IX-DATE (recent-Discover feasibility) remains the first storage
  investigation in the shared-typed-indexes lane. Deliverable: one
  design document plus a local prototype, measured against the G01 baseline
  before any integration.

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
