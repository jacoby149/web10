# Scale V2: shared-path wins first

**V2 aim:** make Social cheaper to serve without starting with a new storage
architecture. The first focus is two shared request paths already in the code;
then, only if a real-system baseline justifies it, take one contained
surface-read cleanup at a time.

## The two cross-cutting wins

| Change | What it changes | Where it helps | Status / limit |
|---|---|---|---|
| **Off-loop request metadata writer** | Enqueues ordinary request-log metadata for a bounded background writer instead of inserting it on the ASGI request loop. | All API surfaces sharing that request path, **when the logging insert is blocking the loop**. | Already merged (6.37.9); verify queue saturation, shutdown drain and target-build rollout. It does not defer content writes, delivery writes, or user-facing view-count writes. |
| **Batched readable-group resolution** | Checks a candidate set of groups in byte-bounded batches rather than doing membership/contract point reads per group. Membership and `anyone`/`authenticated` service grants still decide access on each request. | Multi-group/high-K reads: Following, People lists, and any query assembling many readable groups. | Batched is the local default; real-schema/deployment gates remain open. It is not uniformly faster at K=1: the measured Discover K=1 case had higher resolver/handler medians. Keep `per-group` rollback. |

These mechanisms can help **across surfaces because the node paths are shared**;
that does not mean every screen gets the same speedup. The logging result was a
feed-shaped burst, and the resolver's largest gain was a K=1000 membership
workload. Neither is a blanket production-capacity result.

Receipts: [request-log writer](../../research/experiments/costfn/evidence/dau-api-log-writer-20261202/RESULTS.md),
[K1000 readable resolution](../../research/experiments/costfn/K1000-RESULTS.md),
[resolver rollout and limits](../security/scans/2026-11/readable-resolution-default.md).

## One active checklist

The only detailed task checklist is
[`strategy/scalability-gains.md`](../strategy/scalability-gains.md). This
folder is its evidence home (baselines, receipts and harness), not a second
surface-by-surface queue. The source audit found some costly People/Profile/
Groups/Feed subpaths; it did not establish that every whole surface needs
redesign.

## V2 order and fences

1. **Baseline the real app** with a pinned build, representative Discover,
   People, Profile, Groups and Following requests, exact responses, DB calls,
   rows/bytes and worker CPU. A rack run requires separate authorization; this
   is a short baseline, not the closed paid research campaign.
2. **Verify the two shared wins** on the target build; do not reimplement them
   if already present.
3. **Run one bounded write-contention smoke** on a disposable node to check
   ordinary inserts and request metadata logging overlap without loss. No ramp,
   sustained phase or capacity claim.
4. **Choose one no-schema surface cleanup from the checklist**, compare
   before/after, retain exact behavior and record the receipt. Repeat only where
   measured data justifies.

**Not V2 by default:** production tally tables, maintained graph/media counters,
persisted Discover candidate windows, D113 fanout, new caches or a Rust rewrite.
Those ideas remain in the [V1 archive](archive/v1/README.md); reopening one needs
a demonstrated bottleneck and a separate design covering migration/backfill,
write maintenance, freshness, repair and rollback. No paid experiment, schema
migration, rollout or 100k/1M capacity claim is authorized by this V2 plan.

## Records

- The active queue and gates: [`../strategy/scalability-gains.md`](../strategy/scalability-gains.md).
- Baselines: [`baselines/`](baselines/).
- Receipts: [`receipts/`](receipts/).
- Measurement harness contract: [`harness/README.md`](harness/README.md).
- V1 detailed proposals/contracts/diagrams: [`archive/v1/`](archive/v1/README.md).
