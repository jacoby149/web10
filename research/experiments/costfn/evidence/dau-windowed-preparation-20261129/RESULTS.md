# DAU windowed preparation: scan and parity pass, calibration resource stop

**Exact old/new response and all 150 reader oracles passed. Calibration failed
at the burst drain gate.** The four broad preparation scans disappeared, but
the reader workers still queued requests under the burst on the fixed bundle.
Warm-up, measured peak and average, the live publication stream, storage
headroom calibration, and the contracted final drain were **NOT RUN**. This
is not a sustained capacity result.

## Same store, two serving paths

One DigitalOcean c-32, droplet `624419199` in `nyc1`, with 32 logical CPUs,
62.79 GiB usable RAM, and the same [four-reader/one-publisher bundle](../../DAU-SERVING-CONFIGURATION.md).
The recorded 28/22 GiB ClickHouse container/server caps and 24-hour failsafe
were verified. The SHA-verified fixture was transferred, not recreated; all
319 day slices, 489 all-time batches, four composition gates, and 750
reader-route comparisons passed. The fresh census matched 20,000 eligible and
150 selected. No grant, frozen input, or publication-path change followed.

[PR #1761](https://github.com/jacoby149/web10/pull/1761), `49a9ce979498`, keeps
the frozen chronological order. It over-fetches candidate identities, checks
live canonical histories and visibility for that window, then prepares the
surviving page. The banked contract did not rank by engagement; tallies retain
their existing role as returned values. The original safe boundary and all
versions of retained keys remain in each canonical lookup.

| Preparation lookup | Old rows | New rows | Old logical bytes | New logical bytes | Old → new native elapsed |
|---|---:|---:|---:|---:|---:|
| Posts | 86,538,651 | 271,274 | 2,485,959,641 | 25,582,553 | 3,460 → 69 ms |
| Reactions | 86,538,651 | 271,274 | 4,319,343,274 | 17,882,966 | 6,600 → 52 ms |
| Comments | 86,538,651 | 271,274 | 4,305,841,850 | 17,879,067 | 5,935 → 67 ms |
| Profile | 86,538,651 | 271,274 | 1,819,912,212 | 14,316,763 | 2,671 → 45 ms |
| Four statements | **346,154,604** | **1,085,096** | **12,931,056,977** | **75,661,349** | **18,666 → 233 ms** |

These are the matched native actuals on the fresh comparison store, not the
prior lease's 86,718,875 rows per scan. Four three-row generation checks add
832 bytes to each path's preparation total. The new canonical window check
is separate: 525,552 rows, 31,114,704 logical bytes, 86 ms. Across all captured
statements for the complete feed (72 old and 73 new), logical rows and bytes
fell from 349,095,611 and 13,081,132,675 to 2,910,962 and 185,619,776.
One complete HTTP sequence took **22.435 → 2.873 s**, with exact ordered
response parity. Main-handler preparation was **18.924 → 0.588 s**. The
handler's compile/resolution bucket (2.369 → 1.614 s) includes native candidate
and resolution work; it is not a parser-only timer or a cache hit-rate metric.

## Oracle verdict

The first 150-reader sweep stopped on views for reader index 1; every main
response and both engagement follow-ups had already matched. Its late raw
oracle counted deliveries added by other test reads to shared posts. A
separate historical reconstruction matched all 21 canonical values in each
of three original same-scope view responses at its request cutoff; the
later counts included 252, 252 and 231 additional deliveries respectively.
The original refusal is left intact. [PR #1762](https://github.com/jacoby149/web10/pull/1762),
`3ce288a0b562`, retained the old/new comparison and reused prepared state on
the same guest; it checked each HTTP response against independent raw views
before offering the next reader. **150/150 exact ordered complete responses
passed** under that successor. Normal read-driven delivery accounting stayed
on. This verification is distinct from measured-window parity.

## Calibration and binding resource

| Observation | Average offer: 2.9/s for 120 s | Burst offer: 15/s for 60 s |
|---|---:|---:|
| Scheduled / offered / started | 348 / 348 / 348 | 900 / 900 / 900 |
| Complete feeds inside the offer window | 339 (2.825/s) | 67 (1.117/s) |
| Complete feeds after all work settled | 348 | 900 |
| Samples / first-to-last CPU span | 9 / 108.4 s | 4 / 50.4 s |
| Guest busy CPU / busiest logical CPU over that span | 24.38% / 29.57% | 31.26% / 35.90% |
| ClickHouse CPU, core equivalents | 4.91 | 5.95 |
| Reader CPU, ports 6101–6104, core equivalents | .656 / .650 / .638 / .631 | .899 / .902 / .898 / .898 |
| Peak active workload engine queries, ceiling 40 | 11 | 14 |
| Peak borrowed slots, five per reader | 5 / 4 / 4 / 4 | 5 / 5 / 5 / 5 |
| Max AnyIO waiters per reader, independent maxima | 0 / 0 / 0 / 0 | 271 / 276 / 262 / 263 |
| Sampled in-flight reads, first → last | 1 → 10 | 10 → 698 |
| Guest device read / write, MB/s | &lt;0.001 / 18.36 | 0 / 18.56 |
| End sample: ClickHouse cgroup / API cgroup / host page cache and buffers | 6.34 / 0.93 / 46.87 GiB | 6.70 / 1.00 / 47.21 GiB |
| Merge debt / pending mutations at sampled endpoints | 0 B / 0 | 0 B / 0 |

Idle feeds after the oracle sweep took 1.935, 2.053 and 1.791 s. At three times
the median (**5.806 s** after the offer window), **421 of 1,248** were
complete. The remaining calls were allowed to finish with no supervisor
cancellation. The burst filled the reader handler pools, and each reader
process used about 0.9 CPU core while the guest and engine query ceiling had
headroom. That identifies reader-worker service and queueing as the observed
binding boundary; it does not isolate Python parsing, the GIL, or the effect
of changing worker counts. The engine cap, disk supply, descriptor ceilings,
and connection retention were not shown to bind in these samples. Cgroup and
cache figures overlap and are not added. Calibration-only completion rates
are not sustained mixed-load observations.

## Custody and cleanup

- Original parity-clock refusal archive (182,940,446 bytes), SHA-256
  `1c6b87acc69a9d875d84c732a543854031116f446052b256364b92b299e160c2`.
- Final state and receipts (201,775,683 bytes), SHA-256
  `f861e7edea181925dc358f56f5277f342727ae9a372db75322b4805c0cd75d56`.
- Separate native archive: 104,128 distinct tagged finishes, zero exceptions,
  `max_threads=1` in every captured setting. Archived after the API stopped
  and native active-work count reached zero. SHA-256
  `37d57df98cabf9ed3748d1cde142b86815ec5d14cbb16e4b036b8fb238cc0b89`.

Archives verified off-host before deletion. Owned cleanup verified
**29 November 2026, 07:18:47 UTC**. Snapshot `255003176` remains in `nyc3` and
`nyc1`. Estimated compute **$7.6156 of $25**, not an invoice; snapshot storage
is separate. No new lease is open.
