# DAU shared query forms: CPU win, burst drain stop

**All 150 treated oracle responses matched. Warm API CPU fell 61%, but the
8×16 reader tier still failed the peak-burst drain.** The repaired run
completed every submitted feed without errors. No storage probe, sustained
window, writer stream, or measured-window parity result followed.

## Restore and cache treatment

DigitalOcean `c-32` `624721357` in `nyc1` booted sealed snapshot `257042090`
in 3m57s (action `3583718654`). Native counts (88,200,363 documents and
1,600,003,135 events), canonical/indexed parts, the 20,000-reader census,
and original-path oracle spots 0, 74 and 149 matched. No full import,
oracle rebuild, or grant change. Each measured source passed exact ordered
parity for all 150 readers; zero reader-delivery inserts and zero writes by
the scheduled publisher were observed. Both source images remain intact.

The cache is an owner-local SQLite file, not a service: a compact shared
store for checksummed derived SQL and bounded LRU bookkeeping. One worker
supervisor initializes the database. The certified reader binds literal
principal, readable group and target slots to an allowlisted form; derived
resolution keys also bind the complete live inputs and an epoch derived
from canonical policy parts. Canonical app and group authority, history,
visibility and exact-key checks remain at the API → ClickHouse boundary.
There were no live scope writes in this run. The offline version and
contention controls do not claim production revocation assurance.

The first source `7284bcad89b0` passed all 150 oracles but hit a 15-second
SQLite write-lock timeout during the burst, which stopped the cell. Of
1,077 offered, 291 completed and 786 failed (including the subsequent
closed-admission responses). Its warm light probe used 0.8627 CPU-s/feed;
the confirmed segment had reached 4,096 entries on only 11,478,261 payload
bytes. The separately retained
repair boot at `d1ac3933c` exposed a schema initialization lock race before
any treated traffic. Final source `8f2ad9f1ab7f09715fc9d450c2eea2fa9e43c4a6`
initializes once, waits at most 3 ms for opportunistic writes, coalesces LRU
touches within one second, and raises the metadata bound to 24,576 entries
with the same 64 MiB payload budget. Deferred writes never block fresh
compilation or verified hits. Original stops were not relabeled or included
in the repaired calibration.

## Repaired profile and advance prediction

After parity, fresh API processes and a new empty derived store served 12
isolated first-use feeds. Each of the 150 readers then completed **two**
untimed exact-output warm-up feeds on their assigned reader, with unchanged
canonical delivery inputs. The warm profile repeated 12 isolated reads and
offered 60 feeds at 1/s, all completed. CPU below is reader-process CPU;
compile/resolution is a wall timer including native work. Follow-ups are
measured together, not summed as elapsed time.

| Probe | Main CPU/feed | Follow-up CPU/feed | Total CPU/feed | Median main compile/resolution |
|---|---:|---:|---:|---:|
| Fresh processes, 12 isolated | 1.6075s | 0.1992s | 1.8067s | 1,724.5ms |
| Warm processes, 12 isolated | 0.4433s | 0.1350s | 0.5783s | 672.0ms |
| Warm 60-feed light offer | — | — | **0.5132s** | — |
| #1767 light-offer baseline | — | — | **1.3065s** | — |

The 60.7% light-probe CPU reduction does not imply the same reduction at
peak. The CPU-only forecast was sealed at **02:57:07 UTC**, before offering
calibration: `8 / 0.5131667 = 15.59 feeds/s`, requiring **1.49 cores** at 2.9/s
and **7.70 cores** at 15/s. It does not include downstream latency or
handler-slot occupancy. Verified SHA-256:
`1d1e6480e602e022d361b7b04d45c87eaae1c8fe13b8cb336972597bcc04b7c8`.

| Probe | Form hits / misses | Resolution hits / misses |
|---|---:|---:|
| Fresh isolated | 101 / 7 (93.52% hits) | 0 / 755 |
| Warm isolated | 108 / 0 | 755 / 0 |
| Warm light | 540 / 0 | 3,784 / 10 (99.74% hits) |
| Average calibration | 3,132 / 0 | 21,967 / 26 (99.88% hits) |
| Peak calibration burst | 8,100 / 0 | 56,892 / 0 |

Hit denominators count eligible lookups only; 3/3/8/33/84 out-of-form
compilations, respectively, took the unchanged path. A deferred touch is
not a miss; 221 resolution and two form touches were deferred under peak.
The warm cache held 9,455 entries / 25,570,825 payload bytes; the final cache
held 9,489 / 25,630,441. At stop the DB, WAL and shared-memory files used
31,776,768, 4,194,304 and 32,768 bytes respectively.

## Calibration and observed limiting boundary

Nine serving processes verified: eight readers with 16 handler slots and
32 retained connections each, plus one separate publication owner. The
engine ceiling remained 256 queries, one query thread, eight merge threads,
and the verified 65,536 API / 262,144 engine descriptor limits.

| Observation | Average: 2.9/s, 120s | Peak: 15/s, 60s |
|---|---:|---:|
| Offered / eventually succeeded | 348 / 348 | 900 / 900 |
| In-window completions | **342 (2.85/s)** | **168 (2.80/s)** |
| Successful median / p95, including drain | 2.151s / 2.730s | 99.175s / 113.307s |
| Reader CPU cores, ports 6101–6108 | .235 / .234 / .233 / .234 / .238 / .237 / .222 / .218 | .783 / .778 / .784 / .780 / .781 / .785 / .784 / .778 |
| ClickHouse CPU / max sampled active workload queries | 4.85 / 9 | 13.79 / 23 |

Only **541/1,248** had completed by the **5.482-second** drain deadline;
707 remained. Every reader pool filled its 16 slots, with independent peak
waiters of 163, 158, 153, 153, 156, 157, 143 and 132. The observed queue was
at the reader handler boundary, despite cache hits and CPU-model headroom;
the sample does not establish the underlying cause of every occupied slot.
ClickHouse was doing more work, but neither its concurrency ceiling nor a
memory refusal was observed. The repaired burst was slower in-window than
#1767's 3.47/s; this is an isolated CPU win, not a peak-throughput win.

Least-squares slopes on actual times (nine average samples over 116.29s,
five burst samples over 54.96s):

| Quantity | Average slope/s | Burst slope/s |
|---|---:|---:|
| In-flight feeds | +0.027 | +12.27 |
| Engine tracked memory | +2.26 MB | +3.08 MB |
| Host summed process RSS | +1.34 MiB | +5.92 MiB |
| Available disk | −5.43 MB | +7.30 MB |
| Merge debt / pending mutations / sampled part counts | 0 | 0 |

Last burst sample: guest 62.79 GiB total, 57.72 GiB available, 16.21 GiB
page cache and buffers; API/ClickHouse cgroups 1.70/8.09 GiB current. Their
file memory overlaps the host cache, so totals are not additive. No service
reported an OOM kill. These observations do not certify sustained memory.

## Evidence and cleanup

Off-host SHA-256 verification preceded deletion of the droplet, its
firewall and key. Initial stop state:
`e97e82343c6d5cf1ce9c3526f35c7ed5e264d35d2b359eb605891f2c4df4fbd4`;
boot refusal: `e6fc1d04aaf148d77adf2425c25b0a5c867200dd9f376f9987093664525d69f9`;
final state: `6f77a1c33ff67f2bbc18472de22b9f60c9a366f5b332a1fb514fe515b8f86987`;
native logs: `9671e81d8efa1cc6b3b50bc9e40d9cc4f9a52194418b70144f6becebf3b78a3d`.
Owned cleanup verified at **03:12:46 UTC** on 30 November, before the
1 December 01:08:22 UTC backstop. Estimated compute **$2.07/$25**; storage
and invoicing are separate. No host remains, no new lease is implied, and
snapshots `255003176` and `257042090` are retained.
