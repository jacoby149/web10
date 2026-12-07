# DAU candidate batching: 20 fewer calls, peak drain still fails

**The batch passed exact parity and removed 20 ClickHouse calls per matched
feed without increasing candidate scans.** The 8×16 average probe kept up,
but the peak probe still missed its drain deadline. All 1,248 submitted feeds
eventually completed without errors. No storage calibration, sustained
window, writer stream, or 4×16 run followed.

## Matched statement profile

Restored private snapshot `257042090` on one DigitalOcean `c-32`,
`624761681` in `nyc1`, without importing data or rebuilding the oracles.
Native counts, canonical/indexed parts and the 20,000-reader census
matched. Original HTTP spots 0, 74 and 149 passed. Both arms ran commit
`ad4e1f5698622ba73c04ee0a48b3a27871e70903` on that droplet, and the treated
cell passed **all 150 exact ordered oracles**. No grants changed and the
native audit found zero reader-delivery inserts.

| Matched warmed reader (index 0) | Serial seeks | Batched initial seeks |
|---|---:|---:|
| ClickHouse calls, complete feed | 73 | **53** |
| ClickHouse calls, main request | 47 | **27** |
| Candidate statements | 22 | **2** |
| Candidate native rows / logical bytes | 13,120 / 889,154 | **13,120 / 889,154** |
| Candidate statement time, summed native | 197 ms | 180 ms |
| Candidate driver-call wall time, summed | 238.918 ms | 182.302 ms |
| Candidate peak statement memory | 4.88 MB | **12.26 MB** |
| Main-handler wall time | 872.771 ms | 788.060 ms |
| Complete HTTP wall time | 1,344.454 ms | 1,258.301 ms |

Twenty-one initial per-group seeks fit in one 8,621-byte statement. That
statement yielded 219 pointers with the existing cap of 43 per group.
The separate receiver-cache lookup stayed. The single batch took 175 ms
native and 175.688 ms driver wall. [Per-candidate-statement metrics](candidate-statements.csv)
retain the measured native time, API driver time, rows, bytes and memory.
All 126 request-scoped native finishes matched; receipt custody was verified
off-host. Driver wall
includes transport and decoding, not just waiting on ClickHouse. The peak
memory increase is per statement; this one warmed pair is not a load or
statistical latency verdict. The ordinary production engine was not timed.

In the treated trace, the largest remaining summed driver times by stage
were views (281 ms over two statements) and bounded preparation (210 ms
over four). There were also 24 generation/envelope statements (107 ms).
These sums can overlap across HTTP requests; they are not end-to-end waiting
or evidence that removing a generation check would be correct.

## Calibration and 4×16 decision

At 04:52:18 UTC, the 60-feed warm light probe sealed **0.4342 API
core-seconds/feed** (the earlier shared-cache run had 0.5132). CPU-only
ceilings: **18.43/s on eight** readers and **9.21/s on four**. The 15/s
offer would need **6.51 reader cores** under that model. Four readers were
not tested because the model did not support the peak target, even before
handler and downstream waits. The exact prediction SHA-256 is
`2e20101385c7628399bfc659ef6116ad3186d11fd1934d113591d2ab7098ff75`.

| 8×16 calibration | Average: 2.9/s for 120s | Peak: 15/s for 60s |
|---|---:|---:|
| Offered / eventually successful | 348 / 348 | 900 / 900 |
| In-window successes | **344 (2.87/s)** | **205 (3.42/s)** |
| Median / p95 success latency, including drain | 2.065 / 2.550s | 84.518 / 95.624s |
| Reader CPU cores per worker | 0.186–0.204 | 0.791–0.810 |
| ClickHouse CPU / peak sampled active workload queries | 4.52 / 8 | 15.78 / 31 |
| In-flight feed slope/s | +0.024 | +11.12 |

At the unchanged 4.707-second drain deadline **568/1,248** had completed;
**680** were outstanding. The previous shared-cache trial completed 168/900
in the burst; this run completed 205/900, a cross-run observation, not a
matched throughput effect estimate. All eight handler pools reached 16/16,
with up to **145** waiters on a worker. The burst had no eligible form or
resolution cache misses. The last sampled API cgroup used 1.83 GiB against
2 GiB, ClickHouse 7.84 GiB against 28 GiB, and the guest still reported
57.59 GiB available. No OOM occurred. Handler occupancy remains the visible
queue boundary; these samples do not identify the cause of all slot time.

## Custody

Verified SHA-256 off-host before owned cleanup: private state
`9bc1bf7638585874b8b588ee3ded1cb79b7050a937329ef3be95e42e1edd48f3`;
stopped native logs
`3b9fb7362c04c7a01bb1f54a495cdef24ffc74733e2ebe713f7b1e49fcf653d0`.
The droplet and its lease firewall/key were removed by **05:06:39 UTC** on
30 November, before 1 December 04:07:15 UTC. **Estimated compute $0.99/$25**;
not an invoice. Snapshots `255003176` and `257042090` were retained.
