# DAU portable 64-vCPU replay: faster burst, drain still fails

The Atlanta test restored the prepared store without rebuilding it and matched
all 150 reader oracles. The same 8×16 reader configuration finished 398 of 900
feeds within the 60-second peak offer, up from 205 on the c-32. All offered
feeds finished eventually, but 454 were outstanding at the drain decision.
The sustained windows, writer stream and storage headroom probe did not run.

## Portable restore and matched query control

The c-32 source exported the stopped ClickHouse and MinIO data, request state,
oracles and pinned source from snapshot `257042090`. The roughly 69 GiB sealed
export matched the off-host manifest SHA-256
`7d718beeb2daead0bc24a8c09ed43a2db88f9b420c0bc7a2fee643d1abe33c67` on the
Atlanta volume. A separate verified copy was made writable; services never ran
against the sealed export. The native restore matched canonical and indexed
parts, **88,200,363 documents**, **1,600,003,135 events**, the **20,000-reader
census** and original HTTP spots 0, 74 and 149. The treated all-reader check
matched **150/150 exact ordered responses**. The writer-only calibration audit
observed zero reader-delivery inserts.

The first Atlanta machine (`624782049`) failed SSH bootstrap and served no
traffic. The measured guest (`624785188`) was the same Atlanta SKU, with 64
guest-visible logical CPUs and a 400 GiB network block volume. No physical-core
count is inferred. The replacement launched the expected engine and API image,
then stopped before starting the runner because the launcher misstated the API
image ID. The verified tar and loaded ID matched the source inventory; the
continuation used the same image, source `58bde6f90cdc79efc4b6babd334b016cba384148`
and writable store. A lost controller SSH connection did not restart or cancel
the native driver. The terminal calibration gate and all submitted read receipts
were recovered without reoffering traffic.

| One matched, warmed feed on Atlanta | Serial | Batched |
|---|---:|---:|
| ClickHouse calls, complete feed | 73 | 53 |
| Candidate calls | 22 | 2 |
| Native rows / logical bytes, candidates | 13,120 / 889,154 | 13,120 / 889,154 |
| Candidate driver wall time, summed | 112.13 ms | 76.25 ms |
| Peak individual candidate statement memory | 4.88 MB | 12.26 MB |
| Complete HTTP wall time | 794.51 ms | 735.17 ms |

The page digests match and all 126 request-scoped native finishes were traced.
These are single matched responses, not throughput measurements. After warming
all 150 readers twice, the 60-feed light probe sealed **0.2285 API core-seconds
per feed**, versus **0.4342** on the previous c-32. The CPU-only forecast on
eight reader processes was 35.01 feeds/s (3.43 reader cores required at 15/s).
The actual drain result overrides that forecast as a capacity test.

## Calibration

Both runs used eight readers with 16 handler slots each; the Atlanta test kept
the 256-query ceiling, one query thread, merge pool eight and existing memory
limits. It contrasts two host/storage packages, not the isolated effect of
doubling cores. The [c-32 receipt](../dau-candidate-batch-20261130/RESULTS.md)
supplies the earlier numbers.

| Calibration result | c-32, local disk | 64 vCPU, network volume |
|---|---:|---:|
| Average in-window, 348 offered at 2.9/s | 344 (2.87/s) | **346 (2.88/s)** |
| Peak in-window, 900 offered at 15/s | 205 (3.42/s) | **398 (6.63/s)** |
| Peak median / p95 latency, including later completions | 84.52 / 95.62 s | **35.71 / 52.21 s** |
| Outstanding at run-specific drain decision | 680 | **454** |
| Last burst response, since start of the 60 s offer | 156.85 s | **111.81 s** |
| Eventual successes / total offers (both windows) | 1,248 / 1,248 | 1,248 / 1,248 |

On Atlanta, 794 feeds had finished when the runner assessed its 2.916-second
drain bound; all 348 average offers had settled. The last burst response came
51.81 seconds after the offer ended. In-flight feed debt rose about 7.71/s over
the sampled burst. All eight reader pools hit 16/16 with up to 82 waiters on a
worker. The ClickHouse workload peaked at 31 active queries against the 256
ceiling. The API cgroup used 1.87 GiB of its 2 GiB cap in the last sample; no
container suffered an OOM.

Across six samples spanning 59.15 seconds of the burst, guest CPU was **19.3%
busy** (about 12.3 of 64 vCPUs): readers averaged 3.67 cores combined and
ClickHouse 8.30. The volume was 67.3% busy, host CPU I/O wait was 1.4%, and it
averaged about 0.0004 MB/s reads and 37.8 MB/s writes. The warm test was not
reading substantial physical data from disk. These counters neither identify
the cost of storage writes nor show that the volume would meet the 1.85 GB/s
headroom gate. The observed queue boundary was the API handler pool, not
whole-host CPU or the ClickHouse query ceiling. No higher reader count, mixed
read/write capacity, production sizing or million-account claim follows.

## Custody and cleanup

Verified off-host SHA-256 before cleanup:

- Private state: `fa9118a04872a3e918dbf2a08e5838d24655b0878556c353ebef0cf09ac75776`.
- Stopped native query log: `854dbf7bcc594a3858c107cf4f16429a7ca3679ecc8cb10debeb095170b41613`.

Provider cleanup verified for the bootstrap refusal, transfer source and
measured guest. The last closed at **07:09:28 UTC**, before its 12:02:21 UTC
backstop. Estimated compute for all three guests was **$3.80 of $25**, using
lease admission to verified cleanup, excluding storage and not an invoice.
Both snapshots (`255003176`, `257042090`) and the detached 400 GiB Atlanta
volume `bbd0d48e-ec81-11f1-a890-cef675e63d49` were retained. The volume has the
sealed package and separate working copy and can be reattached in Atlanta.
The temporary New York transfer volume was removed. No trial droplets remain.
