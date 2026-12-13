# V1 scale summary from strategy/plan.md

Archived when Scale V2 became active. The full V1 queue is preserved in `scalability-gains-v1.md`.

## Scalability Gains — absorb the research, scale the surfaces (rack-first)

The measured gains become **product work** (one change, one comparison each,
local first); future research runs **directly on the system**, early next
year, on the rack — separately admitted. [Plan](scalability-gains-v1.md) ·
[queue](research-gains-lane-v1.md#lane-research-gains-coordination-queue) ·
**program home: [`knowledge-base/scale/`](README-v1.md)** (baselines,
receipts, harness spec, per-surface contracts). **The cross-surface
theorem:** the app's surfaces are lenses over two shared read families + the
people graph — video/music/shorts/watch/search/groups/profile all ride the
discover board read or the D73 feed query, so fixing the shared paths scores
on every screen; the verified map is
[`knowledge-base/scale/cross-surface.md`](diagrams/cross-surface.md).

**Ordering (operator, 11 December 2026):** the receipts were feed-shaped, but
**Discover is the biggest product surface and People is known-sluggish** —
the queue leads with those, on two Stage-1 substrates: batched follower
counts (G11) and the tally seam (G03), which the Discover ranked join and the
feed's counts both collapse onto. Feed read-path work runs after. People gets
the deep cut too: maintained graph values (G13) and intersections, not
enumerations (G14) — the write path already knows every edge change.

- [ ] **G01 — Baseline real web10 on the rack** — pinned production revision, disposable node, ordinary Social requests. Primary subjects in order: the Discover board (chronological + one ranked dial read at deep offsets), the People tab (directory with mutuals + following/followers filters), one Following feed, plus a short repeatable burst. Wall time, worker CPU, db calls, rows/bytes per statement, exact responses, stage-level breakdown. Decides G03/G09/G11 priority; not a capacity claim.
- [ ] **G02 — Verify the merged serving wins on the target build** — `RequestLogWriter` saturation/shutdown on the rack (verify 6.37.9, don't reimplement); batched-readable rollout gates B01a/b/c; Q01-VERIFY actual-host acceptance.
- [ ] **G11 — People: stop re-counting followers per person** — source-proven: `getFollowersCount` pages a person's entire followers group in 100-row chunks (throws on mid-count change, degrades to 0); the lists call it per person; directory mutuals do a full `getGroupMembers` read per card. Fix: per-page counts through the node's existing single-query `_get_group_member_counts` aggregate; per-person loop only as fallback.
- [ ] **G13 — Maintained membership counters (the deep G11)** — `group_members` carries the edge sequence (`joined_at`) but every read pays a `QUALIFY` dedup window until background merge; the write path already knows every edge change. Platform-maintained per-group counts + a latest-followers window (D113/D114 fanout family, D60-clean); served only while exactly matching the raw deduplicated count; drift reconciliation + freshness gate, then G11's batched scan becomes a lookup and the creator's "latest followers" hot case goes scan+sort → seek.
- [ ] **G03 — Tally read seam (D114 as product; shared substrate)** — gated by G01. Generic `(doc_id, counter_name, scope_key, value)` satellite maintained at write; app names the counters, node enforces reader access. Consumers: the Discover ranked board's two whole-collection GROUP BY scans, the Discover screen's capped 500+500 `enrichBoard` document reads, `readFeedEngagementCounts`, profile-feed counts (C08). Exact values, denied reads, freshness before timing; no Social-specific node table (D60).
- [ ] **G09 — Discover: a better way to read the board** — one at a time, each vs the G01 baseline: (1) rank from the tally (G03); (2) bounded candidate window — dial settings re-sort the window at read instead of re-ranking the whole board (D60-constrained; IX-DATE the first storage investigation); (3) keyset pagination instead of `LIMIT/OFFSET`. Design doc + local prototype before integration.
- [ ] **G12 — Discover: one board pool, not two** — promote batching C05: GlobalSearch's two identical board reads share the one in-flight pool, fenced on credential/account change.
- [ ] **G07 — C10b: batch the followers/following list enrichment** — bounded-chunk latest profile text + reused list counts.
- [ ] **G14 — Mutuals as an intersection primitive (the deep G08)** — the "N mutual friends" primitive in generic form: *shared membership of groups I can read, against a principal I control*; one statement per page (`count(DISTINCT members ∩ my own memberships)`), I3-clean by construction; replaces the per-card `getGroupMembers` fan-out; a dedicated intersection layout (vs the join) is the shared-typed-indexes lane's next investigation after IX-DATE.
- [ ] **G08 — Bound the mutuals enumeration (fallback track)** — bounded/backgrounded per-card reads while G14's gates pass; exactness across membership pagination and hidden-member denial.
- [ ] **G04 — Prepare-path batching** — B02a/b + B03a/b + C09 from the batching queue; source-verified N+1s on every feed page.
- [ ] **G05 — Windowed preparation on the node prepare pass** — gated by G01; identities first, rules second; exact ordered parity.
- [ ] **G06 — Shared query forms: measure reuse before infrastructure** — generic-form vs reader-specific hits/misses on real first-use and repeat traffic; compiler CPU; no Valkey/Rust until measured.
- [ ] **G10 — Research on the system itself (early next year, separately admitted)** — sustained windows at the realism-contract rates on the rack after the gains are absorbed; drain gate; the machine measured is the machine web10 lives on.
