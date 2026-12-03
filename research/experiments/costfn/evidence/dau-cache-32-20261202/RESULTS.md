# 32 vCPUs with capped RAM pass when warm; cache-off stalls at average load

On a single Atlanta guest with **32 vCPUs and a `mem=32G` boot ceiling**
(Linux reported **30.35 GiB usable**), the cache-on arm cleared the **15
feeds/s** burst and matched every response and log. Turning off the DAU
application caches consumed much more API CPU; the second arm stopped in its
average window after an HTTP read error, before any peak burst was offered.

| Observation | Application caches on | Application caches off |
|---|---:|---:|
| Warm light probe, API CPU-seconds/feed (60 complete feeds at 1/s) | **0.248** | **2.431** |
| Average calibration offer | 348 offered, 348 complete | 302 of 348 offered, 301 complete, one failed |
| Average successful feeds complete by 120 s | 346 | 172 (partial offer) |
| Average successful feed latency p95 | 1.00 s | 65.02 s (partial cohort) |
| Peak in-window / offered | **875/900** | **NOT RUN** |
| Peak remaining at +3 s | **0** | **NOT RUN** |

Cache-on's last peak feed finished **1.377 s** after the offer ended, within
the 2.745 s bound. All **1,248** responses matched ordered oracles, all
**4,992** HTTP and deferred research observations reconciled, all **4,992**
timed metadata inserts matched actual ClickHouse terminals, and no writer
reported drops, failures or pending rows. Retained statement joins covered
18,543 average and 47,952 peak statements, with none missing. During 50.29
seconds of sampled peak, whole-host CPU averaged **65.09%**, including roughly
13.89 cores for ClickHouse and 6.22 for the readers. The volume was 16.17%
busy at 22.48 MB/s writes and negligible reads; available RAM stayed above
24.63 GiB in those samples.

Cache-off passed all **150 exact preflight oracles**, retained the same
candidate batch, and neither created a shared SQLite file nor reported cache
hits. The light probe consumed **9.8×** the cache-on API CPU per feed. During
105.97 seconds of sampled partial average load, all eight API reader
processes averaged **0.98–1.00 cores each** while the whole guest averaged
**30.50% CPU** and ClickHouse about **1.60 cores**. This points to CPU cost
at the API reader-process boundary; it is not evidence of whole-host CPU or
storage exhaustion. It does not identify every hot function or prove the
cause of the transport failure.

The one failed main HTTP call returned an `httpx.ReadError`. After
`SYSTEM FLUSH LOGS`, there was no native statement with that request ID, and
the API container had not been OOM-killed. The failed average gate prevented
timed receipt acceptance and all peak offers. The partial arm had zero
new reader delivery inserts. Do not treat the partial timed responses as a
whole-window parity or metadata acceptance, or infer a peak result by
projecting the light profile. No automatic retry followed.

## Boundaries and custody

Guest `625731343` ran source `36e6b6243` for both arms, using the same sealed
data on one verified writable copy, identical delivered-reader dedupe state,
the same new API writer image, direct bridge, eight 16-slot readers, and
4/22–16 GiB API/engine caps plus 512 MiB MinIO. Only the DAU application SQL
template and local memoization layer switched off. Linux page cache and
observer-only parsing caches stayed on. Arm order was fixed (on then off),
so this is not an order-randomized comparison. No unfamiliar-reader or
sustained window ran.

Cache-on private evidence verified off-host before cache-off began:
`e6d625e1058de957b8f69015d19cba71da9a4161e1fff768b9fd9cb31a3bcf0f`.
Final stopped evidence verified off-host: private state
`04ec9146da7cbfbfa5f7b0706d219539c4091117e686c88092f6f305122ebe15`, native parts
`7ab915510837bad1e570041956e66f7c0b5359c2dc4b27106e9b960d0ae837dd`.
Owned provider cleanup verified at **21:25:18 UTC on 2 December**. The
temporary working volume was removed and the sealed source retained detached.
Estimated compute was **$1.51 of $25**, excluding storage, not an invoice.
