# December research closeout: stop cloud spend, keep the findings

**Operator direction, 11 December 2026: shelve the paper and stop paid
DigitalOcean research.** No submission, fallback submission, paid retry,
new recovery guest, or automatic continuation. The rack is a future test
environment, not a new run authorization. Preserve actual results and failed
attempts; do not turn a stopped run into a capacity claim.

**DigitalOcean shutdown verified, 11 December 2026 at 12:46:53 UTC.** After the
operator confirmed permanent deletion, both detached 400 GiB research volumes
(`web10-dau64-dest-20261130`, `web10-realism-work-3ef3634d8983`) and both
prepared snapshots (`255003176`, `257042090`) were deleted. Provider readback
returned zero droplets, volumes, or snapshots in the verified account. This
ends those resources' recurring charges, not already accrued invoice items.

## What is worth keeping

| Finding | Evidence | What it does not prove |
| --- | --- | --- |
| Ordinary API request-log writes can stall feed handling. Moving them off the serving loop cleared one calibration burst with all 4,992 metadata writes reconciled. | [API log writer result](../../research/experiments/costfn/evidence/dau-api-log-writer-20261202/RESULTS.md) | Not a same-guest A/B, a distinct-reader capacity pass, or proof of a production rollout. |
| Derived tallies and daily/all-time analytics states can return exact results on the tested scopes. Moving work out of the raw read improved specific stages, but complete composition still missed its budget. | [Composition and receipts](../../research/experiments/costfn/evidence/all-fixes-reconciled-20261122/RESULTS.md) and [tally contract](../web10-v3/db/tallies.md) | No production write maintenance, invalidation or whole-feed performance pass. |
| Reusing query forms is different from caching reader-specific SQL. The latter had no hits in the banked distinct-reader control; replacing SQLite with Valkey did not solve the backlog. | [900-reader contract](../../research/experiments/costfn/DAU-DIVERSE-900.md) | Not a reason to add Valkey to production or to assume repeat readers never benefit. |
| The prototype Rust tally rewrite did less intermediate work. It went from 135.39 ms to 2.88 ms on one local 21-post rewrite, including the Python call. | [Local Rust spike](../../research/experiments/costfn/rust-ast-spike/README.md) | Not a language-only comparison, whole-feed speedup, or reason to rewrite the production compiler. |

The [final direct-tally sizing attempts](../../research/experiments/costfn/evidence/dau-direct-tally-closeout-20261211/RESULTS.md)
never sent timed offers. On the
replacement 16-vCPU host, the restored copy matched after fixing startup
merging of one frozen table. Recovery found **569 of 900** independent
reference summaries; the last was written at **04:58:15 UTC on 9 December**,
nine seconds before scheduled poweroff. New 900-reader HTTP parity and both
7.5/s and 15/s bursts were **not run**. The 150-reader PASS in the copied state
was historical. The recovered private archive SHA-256 is
`a17ea6bcf17164b7792bcdf460f543f8352520723fd8992fc511ec539afe79ca`.
Source and reproducible local controls remain on
[PR #1781](https://github.com/jacoby149/web10/pull/1781), not a production
deployment. Keep private receipts outside Git.

The synthetic source dataset can be regenerated from the [seeded generator,
parameters, and pinned dependencies](../../research/experiments/costfn/REALISM-DATASET.md)
and independently validated before restoring it to a node. This is a new
build, not a backup of the cloud disks. Prepared ClickHouse parts, tally
tables, partial progress, and unsaved on-disk logs would have to be rebuilt
or would be lost. Rebuilds must carry new receipts; do not claim byte identity
with a deleted snapshot.

## Small product tasks to consider next

**Rack node ready, 30 December 2026.** VM 104 (`web10-research`, 16 vCPU /
32 GiB / 1 TiB) exists for these tasks; see the [ops log](../../ubuntu-deployment/OPS-LOG.md).
The first baseline ran on 31 December 2026:
[feed](../../research/experiments/costfn/evidence/rack-baseline-20261231/RESULTS.md),
[Discover](../../research/experiments/costfn/evidence/rack-discover-20261231/RESULTS.md).
The paper stays shelved.

1. **Baseline real web10 on the rack first.** Use a pinned production revision,
   a disposable node, and ordinary Social requests. Record end-to-end time,
   worker CPU, database calls and rows/bytes, and exact responses. Start with
   one feed and a short repeatable burst, not the entire research harness.
2. **Verify the existing API metadata writer.** Check whether it is on the
   target build. Exercise queue saturation and shutdown on the rack; preserve
   content delivery semantics and verify request metadata receipts. Do not
   reimplement a fix already on the branch.
3. **Measure cache reuse before adding infrastructure.** Count hits and misses
   for generic forms separately from reader-specific values on real first-use
   and repeat traffic. Measure compiler CPU before proposing a Rust port.
4. **Prototype explicit tally reads only if needed.** The app names its
   counters; the node enforces reader access. Use the ordinary API and real
   app query, not a matcher that replaces `COUNT` or a Social-specific table
   at the node. Check exact values, denied reads, and data freshness before
   timing. No rollout or write-maintenance task is admitted here.

Keep one change and one comparison per task. Prefer local tests first. Keep
research adapters out of the measured product hot path, and separate a verified
short-burst result from any capacity or sustained-load claim.
