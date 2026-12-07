# Nonblocking read receipts improve the burst, not the drain verdict

The server-side read receipt spool wrote nothing until after the timed feed
drain. A fresh Atlanta 64-vCPU guest with the same 8×16 serving shape completed
**489/900** feeds in-window versus **457/900** in the prior flush-before-reply
arm. **393 feeds were still outstanding** at the drain decision. All 1,248
feeds eventually completed, the deferred receipts reconciled exactly, and no
sustained windows were admitted.

## Serving and evidence boundaries

Guest `625114403` used the retained Atlanta volume and a native-validated
disposable DB under the unchanged 4 GiB API, 28 GiB ClickHouse container and
22 GiB server caps. The sealed input and oracles remained unchanged. Exactly
3,135 authorized preflight delivery tuples were refreshed on the disposable
working DB, and no reader-delivery writes occurred during calibration. The
candidate batching and shared derived caches remained enabled. This is a
fresh-guest comparison against the same SKU and serving profile, not a
simultaneous or randomized matched-host result.

Each worker put its timed statement receipts, SQL evidence, request
observations and slot traces in a bounded in-memory queue. A controller
barrier released all eight independent shard writers after the measured feed
drain. No HTTP response awaited those writes. The spool recovered **4,992/4,992
unique HTTP receipt IDs**, with no drops, duplicates or writer errors. Every one
of the **1,248 timed feeds** matched its frozen ordered response with the
verified current view counts. Exact native query-log joins recovered **18,543
average** and **47,952 peak** statements with zero missing terminals. All 150
preflight oracles passed as well. Publication durability, load-driver response
custody and ordinary application cache work were not moved.

## Probe results

| Result | Synchronous per statement | Batched flush before reply | Nonblocking |
|---|---:|---:|---:|
| Avg. in 120s (348 offered) | 346 | 345 | 345 |
| Peak in 60s (900 offered) | 438 (7.30/s) | 457 (7.62/s) | **489 (8.15/s)** |
| Outstanding at drain decision | 442 | 420 | **393** |
| Last response after offer ended | 48.28s | 42.37s | **38.65s** |
| Sampled burst device busy | 65.59% | 22.90% | **11.58%** |

The new arm's read-only calibration offers all settled with zero HTTP errors.
The configured drain bound was 2.538s. Guest CPU averaged 19.73% busy across
the sampled burst; the
sampled ClickHouse peak was 20 active queries against the 256 ceiling. The
volume stats span 56.88 seconds: 19.43 MB/s of writes, near-zero reads,
0.49 mean outstanding I/O requests and 0.76/1.35 ms mean write/flush time.
The warm light profile (still using ordinary preflight evidence handling)
was 0.2483 API core-seconds/feed. This is not the burst CPU time.

## Where the 393 feeds were at the decision

The controller timestamp and the per-handler on-guest monotonic clocks
reconstruct **393/393** outstanding feeds from the completed receipts. The
dominant location was **before the instrumented server handler**: in **246
feeds (62.6%)**, the HTTP client had started an outstanding call but no
handler trace was active. This is a boundary, not proof of an HTTP client pool,
network, socket backlog, or server event-loop cause. The server trace begins
inside its ASGI wrapper, after the utilization probe. Pinpoint which segment
between client dispatch and this first server timestamp absorbs the delay.

| At the captured drain decision | Count |
|---|---:|
| Outstanding feeds, main request not yet complete | 215 |
| Outstanding feeds, main request complete | 178 |
| Outstanding feeds with only active handlers queued for a slot | 37 |
| Outstanding feeds with only an active wire interval | 8 |
| Active handler traces inside the server but outside a held slot | 118 |
| Of those handler traces, after the last slot / before the first slot queue | 70 / 48 |

Feed-level and handler-level counts are not additive: up to three follow-ups
can overlap. Of 3,662.77 in-window burst occupied slot-seconds, wire was
676.93, pool checkout 0.99, cache access 167.13, driver remainder 62.83,
serialization 0.13, assembly 118.30 and unclassified 2,636.45. Pre-slot queue
time was a separate 1,810.18 seconds. Receipt writes no longer block replies;
removing them improved peak output by 32 feeds versus the prior batched arm,
but more than half the outstanding feeds were already waiting outside the
measured handler boundary. No further remedy, storage probe or sustained
publisher run followed.

## Custody

Source `8a7b083405e3983274dac942cc19f05aaca14997`. Verified SHA-256 off-host:
state `0e23a67c897c2bb6099f41d5cdb9d3e789a9e8e50dd6bde3e6dfc035de7c7177`,
stopped native `37b42739075eada5d195821f42f3eaaa601c6bf632fafdde21fa951efcff0bc1`.
Owned cleanup verified at **04:53:43 UTC on 1 December**; detached Atlanta
volume and snapshots retained. **Estimated compute $1.86 of $25**, not an
invoice, excluding storage. No production change or additional lease.
