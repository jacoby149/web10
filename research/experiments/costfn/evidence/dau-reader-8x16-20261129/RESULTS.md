# DAU reader CPU profile and 8×16 replay

**Average calibration held; the peak burst missed the drain gate.** Eight
readers with 16 handler slots each finished 344/348 inside the 120-second
average offer and 208/900 inside the 60-second peak offer. Only 584/1,248
had finished at the drain deadline. All submitted feeds settled without
errors. Storage calibration, warm-up, mixed sustained windows, publication
stream and measured-window parity did not run.

## Restore and source

One fresh `c-32` in `nyc1`, droplet `624665500`, booted directly from
private snapshot `257042090` (provider create action `3583247355`: 5m30s).
Counts matched the seal at 88,200,363 documents and 1,600,003,135 events;
the full 20,000-reader census, 150 selections and canonical/indexed part
identities matched. HTTP oracle spots 0, 74 and 149 passed before each
stage. There was no data import, oracle rebuild, new grant or reader-driven
delivery insert. No publication was scheduled in calibration.

The initial restore proof passed, but the direct observer correctly refused
the inherited Docker project label before any HTTP probe. The repair binds
that exact project to the verified successor restore while retaining the
single private bridge and live service checks. The original refusal was
kept. Both executed stages ran at `9551d408dac11fcfad307099c4a2fdbb0590db5e`.

## Stage 1 — per-read API CPU and the morning discrepancy

On the restored 4×64 shape, 12 isolated complete feeds averaged **1.1742**
reader-process core-seconds in the main request and **0.1850** for the three
overlapping follow-ups together (1.3592 total). A 60-second light offer at
1/s completed all 60 feeds. The four reader processes used **78.39 CPU-s**
through drain (62.00s elapsed), or **1.3065 API core-seconds per complete
feed**. These are reader-process user-plus-system ticks, not native CPU or
HTTP elapsed time.

The morning [windowed calibration receipt](https://github.com/jacoby149/web10/pull/1763)
recorded 2.575 reader cores over the sampled average interval and 339/348
in-window completions (2.825/s). Their ratio implies **about 0.912** API
core-seconds/feed. The CPU sampling interval and completion window differ,
so this is a proxy, not a matched per-feed CPU measurement. The restored
light probe is about 43% higher than that proxy.

The morning run already used #1762 and performed a 150-reader oracle sweep
in the same live workers before calibration. #1762's independent canonical
views check runs in the driver, after each response and before the next
preflight reader, not in the timed server handler. The restore path added
three pre-calibration HTTP spots in fresh processes; it did not restore
their process-local exact-input SQL caches. The spot-primed reader's isolated
main used 0.13 CPU-s; the other 11 averaged 1.269 CPU-s. On those 11 same
readers, repeating the request in the light offer shifted median main
handler elapsed as follows:

| Main-handler wall bucket | First | Repeat |
|---|---:|---:|
| Compile/resolution, including native work | 1,389.6 ms | 442.5 ms |
| Canonical preparation | 411.2 ms | 208.6 ms |
| Instrumented serialization | 0.184 ms | 0.178 ms |
| Total handler | 2,010.5 ms | 782.0 ms |

The handler's response-assembly residual is not isolated CPU, and the views
follow-up has no separate handler-phase timer. No additional timed semantic
verification, serialization or query stage was introduced after #1761;
#1764/#1765 changed the worker/pool/engine settings and snapshot lifecycle.
Different warm state, especially in the main request, is the evidenced
explanation for higher demand. The paired observations do not isolate SQL
cache hits from other warm state or quantify the separate effect of changing
handler slots from five to 64. No measurement apparatus or genuine serving
work was removed.

## Stage 2 — prediction and calibration

At **20:26:48 UTC**, before calibration, the SHA-verified prediction recorded
`8 / 1.3065 = 6.12 feeds/s` as a **CPU-only** ceiling. It predicted CPU demand
of 3.79 cores at 2.9/s (fits) and 19.60 cores at 15/s (does not fit). It does
not predict achieved throughput or guarantee drain. Guest readback verified
eight reader processes × 16 handler slots and 32 retained connections per
reader, one separate publisher, 256 concurrent ClickHouse queries, one
query thread, merge pool eight, and unchanged descriptor limits.

| Calibration observation | Average (2.9/s, 120s) | Peak burst (15/s, 60s) |
|---|---:|---:|
| Offered / settled successfully | 348 / 348 | 900 / 900 |
| Within the offer window | 344 (2.867/s) | 208 (3.467/s) |
| Successful latency median / p95, including drain | 2.218 / 4.076s | 79.612 / 96.893s |
| Reader CPU cores, ports 6101–6108 | .421 / .424 / .418 / .427 / .427 / .421 / .401 / .404 | .767 / .769 / .767 / .765 / .764 / .717 / .712 / .759 |
| ClickHouse CPU / sampled active workload queries max | 3.65 / 8 | 10.59 / 16 |

At the 7.311-second drain deadline after the burst, 664 feeds were still
outstanding. All eight reader pools reached 16 slots; independent peak
waiters per reader were 119, 45, 131, 47, 143, 95, 69 and 105. The reader
handler boundary was the observed queue, with the stage-one CPU model also
excluding the peak rate; queries, merge debt and memory did not show an
engine ceiling hit. This does not prove that adding slots alone would help,
or that the cloud guest was CPU-saturated. The stop is not a sustained
mixed-workload result.

### Resource slopes and memory

Least-squares slopes over actual sample timestamps (nine average samples
over 108.09s and four burst samples over 43.21s):

| Metric | Average slope/s | Burst slope/s |
|---|---:|---:|
| Outstanding feeds | −0.003 | +12.21 |
| ClickHouse tracked memory | +1.02 MB | −0.36 MB |
| Host summed process RSS | +3.11 MiB | +6.70 MiB |
| Available disk | −6.57 MB | −13.51 MB |
| Active merge debt / pending mutations / target part counts | 0 | 0 |

At the final sampled burst point the host had 62.79 GiB total, 57.76 GiB
available, and 12.07 GiB page cache and buffers. API and ClickHouse cgroup
current were 1.65 and 7.42 GiB; their file memory overlaps host cache, so
those figures are not additive. No service reported an OOM kill. The
burst sample is not a whole-node sustained memory pass.

## Custody and cleanup

Prediction SHA-256: `de71cac89300af5ee4572a1865fa2df8552cd4ed6a79534de4bcd93c32d75c38`.
Stopped private state and native query-log parts were SHA-256 verified
off-host before removing the temporary droplet, lease firewall and key:
`ae9df03139c14ef3a92265c34e0b58331db07265fcaa780159a3e17d4dee05be` (state),
`f1bf46ee1ba70e47b3ceb32433a2414a4d8a03720a100a996e0fd2b7d8aeb3ed` (native).
Cleanup verified at 20:40:30 UTC, before the 30 November 20:14:41 UTC
backstop. Estimated compute **$0.43 of $25**, not an invoice. Both
snapshots (`255003176`, `257042090`) remain intact; no lease is open.
