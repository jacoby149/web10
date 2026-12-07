# Atlanta handler ledger: the research receipt writer occupied worker stacks

The strongest named wait signal at peak was the **benchmark's own receipt
writer**, not connection checkout. Batching read receipts removed it from
active handler stacks and freed occupied slot time, but peak completions only
rose from **438 to 457 of 900**. Both exact 8×16 arms missed the drain gate.

## Matched setup

DigitalOcean `625037518` was the operator-approved 64-vCPU Atlanta fallback,
not a c-32 replica. Both arms used the same 4 GiB API / 28 GiB ClickHouse
container / 22 GiB server, eight 16-slot readers, 32 retained connections per
reader, single query thread, 256-query ceiling and merge pool eight. The sealed
export and frozen oracles were untouched. The previously stopped disposable
control DB matched native counts, certified parts and the 20,000-reader census.
HTTP spots 0, 74 and 149 matched. The untimed refresh appended exactly **3,135**
expected delivery tuples on that disposable copy, through normal authorized HTTP
reads. No other delivery tuples or mutations were admitted. Both timed arms
passed **150/150 exact ordered oracles** with timing live and had zero timed
reader-delivery inserts. Warm light-load API CPU was 0.2415 and 0.2370
core-seconds/feed respectively; those are not peak wall-time estimates.

## In-window slot-second ledger

Each active slot is clipped at the offer-window boundaries. Queue time before
acquisition is recorded separately; it is not part of occupied slot time.
Intervals are non-overlapping after priority clipping. Cache access includes
its lookup/housekeeping; JSON outside a worker slot is not counted as held
serialization. Unclassified time is not automatically wait or CPU.

| Seconds | Average, per statement | Burst, per statement | Average, batched | Burst, batched |
|---|---:|---:|---:|---:|
| Queued before acquisition (not occupied) | 0.043 | 2,448.028 | 0.040 | 2,073.112 |
| **Occupied slots** | **356.932** | **4,021.220** | **302.744** | **3,569.377** |
| Connection checkout | 0.291 | 0.846 | 0.257 | 0.982 |
| Wire send/response reads | 186.037 | 564.687 | 184.929 | 667.145 |
| Remaining driver round trip | 11.312 | 37.384 | 11.388 | 61.153 |
| Cache access | 4.411 | 37.477 | 4.968 | 182.427 |
| Serialization | 0.054 | 0.142 | 0.053 | 0.128 |
| Response assembly | 29.356 | 200.769 | 22.934 | 120.167 |
| Unclassified | 125.472 | 3,179.915 | 78.214 | 2,537.377 |

In the original burst, wire time was **14.0% of occupied slot-seconds**,
checkout was **0.02%**, and **79.1% was unclassified**. At the average offer,
wire time was **52.1%** and unclassified time **35.2%**. The independent
eight-worker stack sampler located the largest burst stack group in the
research receipt writer: **7,869 of 13,833 active worker samples (56.9%)**,
including 6,736 at its shared lock line. Socket/urllib3 appeared in 4,297
samples. Stack sample shares are not exact shares of the interval ledger;
there is no directly timed lock category in the original arm.

## One bounded, same-host repair

Buffer only read statement receipts by exact request identity, write them in
order with one fsync per receipt file, and preserve durability before the HTTP
response. The flush no longer occupies an AnyIO reader slot. Response bytes,
grants, queries, exact receipt identities, and publication auditing stay fixed.
Two untimed parity attempts stopped at 137 and 55 verified readers when the
CLI receipt observer timed out; the original native IDs later reconciled to
successful finishes. These attempts are archived separately. The repaired
parity observer uses the existing private transport with the same raw query
and exact native receipt checks. It does not change serving or timed traffic.

| Calibration / diagnostic | Per statement | Batched |
|---|---:|---:|
| Avg. in 120s, 348 offered | 346 (2.883/s) | 345 (2.875/s) |
| Burst in 60s, 900 offered | 438 (7.300/s) | 457 (7.617/s) |
| Outstanding at drain decision | 442 | 420 |
| Last burst response after offer end | 48.28s | 42.37s |
| Burst-cohort occupied slot-seconds, including drain | 6,970.55 | 5,338.53 |
| Active worker samples in receipt writer | 7,869 / 13,833 | 0 / 11,378 |
| ClickHouse active queries, sampled peak / ceiling | 16 / 256 | 18 / 256 |
| Guest CPU busy, sampled burst | 18.77% | 19.43% |
| Volume busy; mean outstanding device requests | 65.59%; 1.81 | 22.90%; 0.78 |
| Device writes; mean write/flush latency | 39.17 MB/s; 0.565/0.739 ms | 23.93 MB/s; 0.777/1.000 ms |
| Native burst statement count; summed wall | 47,952; 580.65s | 47,952; 569.69s |

All 1,248 feeds eventually returned successfully in each arm. Each banked
18,543 average and 47,952 burst native query IDs, without missing finishes.
Server wall, server OS wait counters and driver intervals use separate
boundaries. Native wall is not CPU, and the residual is not pure transport.
The recorded `OSIOWaitMicroseconds` sum was zero in both burst cohorts; that
does not account for background logging or prove an idle disk. Device figures
use 55.60s and 56.80s of same-clock burst samples.

The repair cut occupied slot time for the full burst cohort **23.4%** and
largely removed that writer from worker occupancy. It did not remove the
durability dependency: the batched HTTP response still awaited receipt flush
for **5,185.73 cumulative request-seconds** across the 3,600 burst handlers,
outside occupied slots. Those waits overlap and are not wall runtime. Neither
pool enlargement nor a query-engine redesign is justified by this experiment.
The remaining read-side logging contention is now the next diagnostic target;
no second remedy was applied. Both arms missed drain; storage headroom,
sustained windows and the concurrent publisher were **NOT RUN**.

## Custody and cleanup

Original source `41f05f294eeeaf40a689301edb370aece8bd0afb`; repaired source
`b2765b4f49d0659da2edba8442d16bf298425370`. Private state and stopped native log
SHA-256 were verified off-host before deleting the guest:

| Arm | Private state SHA-256 | Stopped native SHA-256 |
|---|---|---|
| Original | `73d581b3a1c4c732a560734536d9713740525bfe1059d8b82068e673ec1173ca` | `576dc9aa8fab192161dac2d902b0ad7ba6fe376096e72f62d12c38163334cc1a` |
| Batched | `45d146747a83b3f063c6306a47600437f3f775aa0b0c51bcf39dc18a14312a2c` | `76b0275a0c35ef9b3b7169539742c30e841eca2aea8f9500e2663f15d4bcec37` |

Owned cleanup verified **1 December at 00:52:25 UTC**. Estimated compute
**$5.08 of $25**, not an invoice; storage separate. The Atlanta volume was
detached and retained. The separate SFO3 snapshot transfer `3585696658`
eventually completed at 22:42:47 UTC on 30 November; the snapshot is retained
in both regions. No SFO3 or NYC1 guest ran this diagnostic.
