# Atlanta 900-reader run: setup stopped before load

The disposable 32-vCPU guest booted with `mem=32G` (30.35 GiB usable).
The restored census matched and all **900 independent response packets** were
built and indexed. These are reference outputs, not live API parity results.
No average or peak traffic was offered, so there is no throughput, latency,
drain, or 4,992-request metadata verdict.

## What stopped it

The original source `c5e19579b` tried to create `dau_oracle_targets`, which
was already present in the sealed restore. ClickHouse refused it with code
57 before that scratch table was created. The same-guest continuation at
`7d5c52298` reused the completed response packets and built independent scratch
tables under `dau_900_oracle_*`, with separate native receipt labels. The
sealed 150-reader tables were not dropped or overwritten.

At 12:25 UTC the continuation had 533 new tally finalization receipts, up
from 311 five minutes earlier; these are writes, not a completed independent
scope proof. At that pace the remaining setup would not fit before the
12:49 UTC serving-stage entry cutoff. The temporary working volume also
had only 1.3 GiB available. The agent stopped the setup before either later
gate, with the 13:44 UTC guest hard stop unchanged. The stopped archive has
542 successful finalization receipts and no serving-stage markers. This was a setup-time
and space-headroom stop, not observed disk exhaustion or serving saturation.

## What a successor needs

Preflight the extended scope build's actual work and disk reserve before
opening the load lease. Reuse exact source-bound response packets only after
checking the matching sealed inputs and canonical generation. Keep sealed
scratch tables separate. Use a disjoint average cohort or separate its
personalized cache state from the burst: the current schedule overlaps 348
readers, even though each reader appears only once within the burst. Retain
the generic query forms and all exact parity, delivery and metadata gates.
No fresh paid lease follows from this record.

## Custody

The separate off-host oracle archive contains 900 packets and their index:
SHA-256 `e11a6fba4352303dfe1887f6a0781858b6c79dfa824e48d852721e8e41637457`.
The stopped private state and native query-log parts were SHA-256 verified
off-host (`fd77412677b01b3dc4e2dc2c9fe8d67796ec7d5cedd086dc582a8aa36b9e7efd`
and `4c1040bf0dea59440df37fbbbff01afceaf67f4bba95c1fa7e81bb888ac1a3ea`).
Owned cleanup was verified before 12:29 UTC: guest and temporary volume
removed, sealed source volume retained detached. Estimated compute **$12.51**,
excluding storage; not an invoice.
