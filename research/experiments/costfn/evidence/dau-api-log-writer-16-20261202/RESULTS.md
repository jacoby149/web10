# The portable 16-vCPU Atlanta replay hit CPU before the drain gate

The sealed million-account workload restored on a **16-vCPU / 32-GB** Atlanta
guest, with the same direct route, 8×16 reader shape and API metadata writer as
the [64-vCPU replay](../dau-api-log-writer-20261202/RESULTS.md). The smaller
host passed the average offer but **missed the 15 feeds/s burst drain**. This
is a portability and correctness result, not a 16-vCPU capacity pass.

| Calibration | 64 vCPU | 16 vCPU |
|---|---:|---:|
| Average in-window completions (348 in 120 s) | 346 | 346 |
| Peak in-window completions (900 in 60 s) | 884 | **455** |
| Peak remaining at the common +3 s cutoff | 0 | **428** |
| Last peak completion after the offer ended | 1.09 s | **29.31 s** |
| Peak offer-to-completion p95 | 1.68 s | **40.60 s** |

At the compact guest's own **2.688 s** drain deadline, 429 feeds were
outstanding. Of those, 428 had active server handler traces and one was at
TCP connect. All 1,248 offered feeds eventually completed; no sustained,
publisher or higher-rate window ran. Exact 150-reader preflight and all
1,248 ordered responses passed; 4,992 HTTP receipts, deferred research
observations and native API metadata inserts reconciled separately.
At the deadline, 317 unfinished feeds were only waiting for reader slots;
another four had an active slot and a queued sibling. At request level,
128 held slots and 610 were queued. This is a slot queue on a busy machine,
not evidence that increasing slots would add compute capacity. All eight
log writers closed with zero failures, drops or pending rows; the peak writer
high-water mark was 163. Native statement terminal joins had zero missing
in the 18,543 average and 47,952 burst cohorts.

## Binding resource: guest CPU in the sampled burst

Across 49.79 sampled burst seconds, host CPU averaged **98.09%**, or about
15.69 of 16 vCPUs, with 0.04% I/O wait and negligible steal. ClickHouse used
about **9.58 vCPUs** and the eight API reader processes **5.26 vCPUs**; these
are process CPU-rate estimates for the sampled interval, not latency shares.
ClickHouse reached 58 sampled active queries against its 256 ceiling.

The attached working volume was **9.16% busy** at 17.15 MB/s writes and
negligible reads. Minimum sampled available host memory was **26.06 GiB**;
API and engine cgroup peak samples were **1.94/4 GiB** and **10.47/22 GiB**.
Neither recorded new major faults, reclaim or memory-limit events in the
sampled interval. These observations point to CPU rather than RAM, disk, or
the previous multi-second pre-accept bottleneck. Connect completion to Uvicorn
acceptance was **184 ms p95** over 2,939 fresh connections, not zero, but it
was not where the outstanding feeds were at the drain decision.

Guest `625625746` used source `a7e29b8d30030b2b0f74e0c07d9733a25e75727b`.
The retained export stayed read-only; the verified disposable copy used a
temporary Atlanta block volume. Usable RAM was 31.34 GiB; declared API,
ClickHouse container/server, and MinIO caps were 4, 22/16, and 0.5 GiB,
leaving 4.84 GiB unassigned. Different host and memory envelope mean this is
a measured configuration comparison, not a CPU-count-only treatment.

Off-host SHA-256: private state
`448e67574169c4d94acd7c01bd70ce00da155eeb37847c28283d34432df3679c`,
stopped native evidence
`a4186f69bce3dcfdd8c9a46775e6b099fbf6db2d02bb6920c9adad81935b0baf`.
The temporary 80 GiB working volume was removed after verification; the
sealed source volume was detached and retained. Owned provider cleanup
verified at **14:34:20 UTC on 2 December**. Estimated compute **$0.40 of $25**,
excluding storage, not an invoice.
