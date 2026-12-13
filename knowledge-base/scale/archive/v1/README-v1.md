# `scale/` — the web10 speed program

**One line:** make the web10 platform fast at social-media scale — absorb the
measured research gains into the product, and rework the read surfaces the
research never touched (Discover, People, Profile, Groups,
Feed) until the platform holds up as the network grows. And because the app's
surfaces are lenses over two shared read families + the people graph
([cross-surface map](diagrams/cross-surface.md)), fixing the shared paths scores on
every screen at once.

**The plan lives next door:** [`strategy/scalability-gains.md`](scalability-gains-v1.md)
owns the *why* and the task queue (G01–G19) and the fences. **This directory
owns the execution:** the baselines, the receipts, the harness, and the
per-surface contracts. If a number or a decision is in doubt, the strategy
doc and its linked receipts are the root of trust; this folder is where the
work is proved.

For a picture of **what happens today versus what the proposed optimizations
would change**, see the [Social dataflow map](diagrams/dataflow-map.md). It separates
canonical writes/reads from proposed derived state and identifies which ideas
would likely need a database migration. Each Mermaid chart now has a focused
file per scenario; the index explains the cost driver each planned surface
treatment removes, its scaling variable, and the tradeoff.

## Why a dedicated home

The December research campaign ran in `research/experiments/costfn/` because it
was *research*: a frozen synthetic store, a harness, a paper, paid droplets.
That campaign is closed ([closeout](../../../strategy/research-closeout-2026-12-11.md))
and its machinery does not run again. What remains is **product work on the
real platform**: the gains go in as ordinary changes with ordinary reviews,
measured against the real system on the operator's rack. Product work does not
belong in `research/` — and it belongs in the knowledge base, not at the top
level: next to the other written systems (see `../security/`, the same
discipline), where the root of trust can check the claims.

## The surfaces in scope

| Surface | Why it is here | Program tasks |
|---|---|---|
| **Discover** | The biggest product surface; the ranked board re-aggregates the entire engagement collections on every dial change; the screen re-reads 1,000 engagement docs per page, capped | G03 (tally seam), G09 (better board read), G12 (one board pool) |
| **People** | Known-sluggish: per-person whole-group follower-count fan-out, per-person profile reads, per-card mutuals reads — for numbers the node already computes in one batched query; and the graph's deep structure (edge sequence, write-time knowledge of every change) is unused | G11 (batched counts), G13 (maintained membership counters + latest-followers window), G14 (mutuals as an intersection primitive), G07/G08 (list enrichment, bounded mutuals) |
| **Profile (owner + visitor)** | The visitor's header pages the target's entire followers group for two numbers (~500 round trips for a 50,000-follower creator); the face is the same query run twice; a follower gets every public post twice from the boundary CTE and pays prepare work for both copies; the feed lens reads reactions + comment counts per post | G15 (header as one composition, existing generic seams + the count-semantics split), G16 (multi-field face-prepare), G17 (pre-prepare row dedupe), G03 (the feed lens's counts) |
| **Groups (detail, media tab, lists)** | The detail composition is well-built (batched count, one call) — don't churn it; the media tab re-runs a full-scan `count()` on every page turn; both group card lists resolve faces per card (40 D73 queries for a 20-card page) where the People path batches a page into two | G18 (batched group faces), G19 (the media grid without the full-scan count; maintained count after G13) |
| **Feed (Following)** | Pays engagement aggregation twice per page; prepare-path N+1s; the research receipts' home turf | G03, G04, G05, G06 |
| **Serving (cross-cutting)** | Wins already merged but unverified on the target build: off-loop metadata writer, batched readable resolution, exact-ID prepare pruning | G02 |
| **The system itself** | The one claim the campaign never banked: sustained load. Measured early next year, on the rack, against the absorbing system | G10 (separately admitted) |
| **Every other lens** (Watch, Shorts, Music, global search, group feeds, profile base posts, hashtag boards, the mixed feed) | Not separate work: they are the two shared read families above with a tag/group/sort parameter — the verified map and the task→paying-surface theorem are in [`cross-surface.md`](diagrams/cross-surface.md) | — (covered by G02–G09) |

Full source-verified cost audit: the strategy doc, "The surfaces today".

Adjacent effort: the gauntlets (`strategy/gauntlets/`) prove truth under
races and cross-user conditions — the count work here (G03, G13) carries that
doctrine (UI == backend truth at every step) into its acceptance bars; the
two programs don't share fixtures or receipts.

## Program layout

```
knowledge-base/scale/
  README.md        — this charter
  cross-surface.md — why this program is the whole app: the verified
                     surface → read-family map and the "one task, many
                     receipts" theorem
  surfaces/        — per-surface contracts: what the surface reads today
                     (source anchors), its cost structure, its treatments,
                     its acceptance bar. One file per surface.
  harness/         — the baseline/burst tool spec (and later, the tool).
                     Speaks ordinary Social requests against a disposable
                     node. NOT a research harness: no oracle, no native
                     receipt plumbing, no fixture store, no research flags
                     in the measured build.
  baselines/       — G01 receipts. `baselines/<YYYYMMDD>-<shortsha>/` with
                     RECEIPT.md + the raw measurements.
  receipts/        — one directory per completed task:
                     `receipts/<task-id>-<YYYYMMDD>/` with RECEIPT.md.
                     A task is not done without its receipt.
```

## Program rules (the fences, as operating rules)

1. **One change, one comparison.** Every task lands as its own PR with its
   own receipt comparing exactly the one thing that changed, against the
   pinned baseline.
2. **The baseline sets the altitude.** No task claims a speedup until G01's
   receipt exists for that surface; "if G01 shows X" gates in the strategy
   doc are decided by that receipt, not by taste.
3. **A short burst is not a capacity claim.** Every receipt states what it
   does NOT prove. Sustained-load conclusions come only from G10, and G10
   starts on a separate operator directive.
4. **No paid cloud, ever, in this program.** The rack is the test
   environment; the disposable node for baselines is the operator's
   infrastructure. Local compose is for pre-receipt sanity, not for
   numbers that will be claimed.
5. **D60 and I3 hold.** No app-specific surface in `api/`; no cached
   authority anywhere in this program. The tally is a generic satellite;
   the app names the counters as data.
6. **API→ClickHouse authorization PRs stay ≤500 code/test lines** and carry
   the security-method review with negative controls.
7. **The harness stays out of the product hot path.** Anything in `harness/`
   is a client of the node, never code the node ships.
8. **Receipts are append-only.** A re-baseline or re-measurement gets a new
   directory; old receipts are preserved, never rewritten.

## The stages (from the strategy doc)

- **Stage 0** — G01 baseline (Discover + People first, then feed + burst) ·
  G02 verify the merged serving wins on the target build.
- **Stage 1** — the two substrates, parallel: G11 batched follower counts ·
  G03 the tally read seam.
- **Stage 2** — the two surfaces: G09 better Discover board read · G12 one
  board pool · G13 maintained membership counters · G14 mutuals as an
  intersection · G07/G08 People list enrichment and bounded mutuals.
- **Stage 3** — the feed read path: G04 prepare batching · G05 windowed
  preparation · G06 shared forms (measure before infrastructure).
- **Stage 4** — G10: research on the system itself, early next year,
  separately admitted.

Stage N+1 starts only when Stage N's gates are banked, except G11 and G03,
which run in parallel in Stage 1 (independent files, independent receipts).

## What this program is NOT

- Not a revival of the costfn campaign. No frozen store, no DAU contract, no
  paper, no droplets, no reopened leases. The campaign's receipts stay in
  `research/experiments/costfn/evidence/`, cited, not rerun.
- Not a general "performance" bucket. Batching sub-bites (B/C items) keep
  their home in the `batching-performance` lane; this program *sequences*
  the ones the surfaces need and takes their receipts here.
- Not a reason to skip the usual review. Every PR here is a normal PR:
  base `dev`, all checks green, changelog line, lane tick.
