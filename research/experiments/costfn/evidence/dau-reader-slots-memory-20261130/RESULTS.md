# Atlanta 8×32: expanded memory did not clear peak drain

Both 8×32 arms passed all 150 exact ordered reader oracles and settled all
1,248 calibration feeds without errors. Expanded memory did not improve
in-window burst throughput or clear the drain gate. The storage headroom probe,
sustained windows and concurrent publisher were not reached in either arm.

## Same guest, same workload

One fresh Atlanta 64-vCPU guest (`624860780`) reattached the retained volume and
used three separately verified writable copies of snapshot `257042090`. The
sealed package remained untouched. Each arm matched the native parts and
counts, 20,000 qualifying readers, three original HTTP spots and all 150 exact
ordered oracles. The same candidate batch, shared cache, warm-up, 32 retained
connections per reader, one native query thread and 256-query ceiling held.
The native calibration audit found no reader-delivery inserts.

The 8×16 control at 4 GiB API / 28 GiB ClickHouse finished all 348 average
offers. One `RemoteProtocolError` stopped the peak offer early after 331 of
900 were sent; 330 succeeded. No memory-limit events or OOM were recorded.
Keep that as an early transport stop, not a full-burst concurrency comparison.

The first expanded startup refused the live cap before reader traffic. The
80 GiB cgroup applied, but ClickHouse's default 0.9 ratio clipped the server to
72 GiB. A same-guest setup repair set the ratio to 0.9375; the explicit 74 GiB
cap then matched live. Guest usable RAM was 135,049,510,912 bytes (125.77 GiB),
leaving 14,790,426,624 bytes (13.77 GiB) outside the two container caps. The
server cap is inside the 80 GiB cgroup. MinIO remained at 512 MiB.

## Results at 256 slots

| Metric | 4 GiB API / 28–22 GiB engine | 32 GiB API / 80–74 GiB engine |
|---|---:|---:|
| Average completed in 120s (348 offered) | 346 / 2.88 per second | 345 / 2.88 per second |
| Burst completed in 60s (900 offered) | **358 / 5.97 per second** | **345 / 5.75 per second** |
| Burst outstanding at drain decision | 526 | 517 |
| Burst eventual successes | 900 | 900 |
| Burst backlog slope, sampled | +8.51 feeds/s | +8.65 feeds/s |
| Drain backlog slope, reconstructed in 5s bins | −9.62 feeds/s | −9.58 feeds/s |
| Last burst response after offer ended | 61.04s | 58.65s |
| Reader pools reaching 32 slots / max waiters on one worker | 7 of 8 / 93 | 7 of 8 / 111 |
| Whole-host CPU busy during the sampled burst | 20.32% | 19.42% |
| Device busy (writes dominated) | 67.30% | 67.88% |
| Device writes / estimated write queue depth | 45.66 MB/s / 1.21 | 48.80 MB/s / 1.29 |
| Mean guest write / flush latency | 0.584 / 0.756 ms | 0.607 / 0.751 ms |
| ClickHouse active at the post-offer sample / ceiling | 8 / 256 | 9 / 256 |
| API container peak / cap | 2.15 / 4 GiB | 2.12 / 32 GiB |
| ClickHouse container peak / cap | 9.60 / 28 GiB | 10.07 / 80 GiB |
| ClickHouse tracked-memory max sampled in burst / server cap | 2.62 / 22 GiB | 2.67 / 74 GiB |

The arm-specific drain bounds were 2.566 and 2.561 seconds; the outstanding
counts are from the actual drain decisions. Calibration memory counters span
the average, burst and full drain. At the smaller caps, both cgroups recorded
zero major faults and zero `pgscan`/`pgsteal`. Expanded recorded 0 API and
63 ClickHouse major faults, and 384 API / 12,800 ClickHouse pages scanned and
reclaimed; direct reclaim was zero. No cap, `high`, or OOM events fired in
either arm. The small numerical changes and ample residency headroom are not
evidence that the smaller envelope bound throughput. Keep the expanded
envelope for subsequently admitted Atlanta 8×32 tests.

Both runs used the same observer implementation. A sampling-loop indentation
defect suppressed periodic detailed utilization samples and made the basic
resource samples more frequent. Device and whole-host figures above come from
the raw resource records over 57.25s and 56.89s of the respective bursts;
ClickHouse active-query counts are single post-offer samples, **not burst
peaks**. The cadence is corrected in source only, not retroactively applied to
these readings. At the available cgroup observations bracketing the burst,
API/ClickHouse writes were approximately 0.70/0.82 GB and 0.70/1.04 GB;
the remaining device writes are not attributed. Nearly all guest device I/O
bytes were writes, but busy time and sub-ms mean latency do not show that
volume writes held the reader slots. Preserve that distinction; measure
handler wait and storage latency together before changing hardware again.

## Evidence and cleanup

Executing source: `57d47dead28419ee01d7a0518c365b5e4437d32a` for the original
arms; `67d7189b8` for the expanded setup-only ratio repair with unchanged
measured-path source. The startup refusal and each arm's private state and
stopped native log were SHA-256 verified off-host. The repaired expanded
archives are `8ceae31835cba52c4ea94077804cce00d0a139ad51d67e1d499c22d0cb9c8dd7`
(state) and `aa392a926205944ed851d61f6e121a3141acdaad9ef37ed8b8986f83e5b87a8c`
(native). The 4 GiB 8×32 archives are
`2551668d250f7a28bcc9556c4e784fbff58626f0d350e192761524b5aeb14f51` (state) and
`23447fc2a1610fb3ce9be56d62f93e70cfb59883e4d03f61726049370186ae33` (native).

The guest, firewall and SSH key were verified removed at **13:37:39 UTC**.
Estimated compute: **$4.97** of $25, excluding storage and not an invoice.
Both source snapshots and the detached Atlanta volume were retained. No
production change or additional lease follows.
