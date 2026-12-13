# Scalability Gains V2: shared-path first

**Status: V2 scope, 12 December 2026.** V1's detailed G03–G19 architecture
queue and per-surface contracts are preserved in the
[V1 archive](../scale/archive/v1/README.md). V2 is deliberately smaller: start
with shared request-path changes already present in code, verify them, then make
one source-proven, no-schema surface cleanup at a time.

## What is already supported by research

1. **Request metadata off the ASGI loop.** A bounded background writer moved
   ordinary request-log inserts out of request handling. One 15-feed/s
   calibration completed 884/900 in-window, had zero outstanding at +3s and
   reconciled all 4,992 metadata inserts. It was not a same-guest randomized
   A/B, a distinct-reader capacity pass, or proof of rollout. The writer is
   already merged; verify it, don't rebuild it.
2. **Batched readable-group resolution.** At K=1000, the measured read resolver
   was 7,535.7ms per-group vs 214.0ms batched. It batches membership/grant
   metadata while preserving live per-request authorization; it does not add a
   permission cache or schema. The batched default is local; real-schema and
   rollout gates remain open. At K=1, fixed batch overhead can be slower.

These are genuinely shared node paths, so they can benefit multiple app
surfaces. They are **not** a promise that every screen improves equally: the
writer only helps when request logging blocks the event loop, and readable
batching mainly helps high-K reads. The research workload was feed-shaped; it
did not establish production latency on every screen or whole-system capacity.

## Order of work

- [ ] **G01 — Short real-app baseline.** On a pinned build, capture one
  representative Discover, People, Profile, Groups and Following request,
  plus a short repeatable burst. Record exact responses, end-to-end latency,
  worker CPU, database calls, rows and bytes, and stage ownership. This is a
  baseline, not a capacity test. A rack run needs separate authorization.
- [ ] **G02 — Verify the two shared wins on the target build.** Check request-log
  queue saturation/shutdown drain and the batched-readable B01 rollout gates.
  If the target already has the change, verify it; do not reimplement it.
- [ ] **V2-01 — Choose one contained surface cleanup from G01.** Start with a
  source-proven read fan-out that can reuse existing generic seams: People/Profile
  counts, group-face batching, or a feed prepare batch. One change, one exact
  before/after comparison, one receipt. Do not bundle unrelated surfaces into a
  single PR.
- [ ] **V2-02 — Consider UI-cost tradeoffs separately.** Removing the group
  media-page full-history count is no-schema work, but loses/delays the exact
  “N photos” total. Only take it if the baseline shows the scan matters and the
  product accepts that behavior.

Receipts live under [`../scale/receipts/`](../scale/receipts/); the baseline
format is in [`../scale/baselines/`](../scale/baselines/) and
[`../scale/harness/README.md`](../scale/harness/README.md). Report command
counts/rows/bytes separately from latency. Exact response and permission
semantics remain gates.

## Explicitly outside V2 by default

No production tally tables, maintained membership/media counters, persisted
Discover candidate window, D113 fanout, new cache infrastructure, or Rust port
is part of this pass. Those are stateful or semantics-heavy changes. Reopen one
only if the real baseline proves the cost is material and a separate design
covers schema/backfill, write maintenance, freshness, reconciliation and
rollback. A measured research result is not automatic production approval.

**V2 success is less repeated work with the same canonical data and access
rules—not an architecture rewrite or an unsupported 100k/1M claim.**
