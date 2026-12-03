# Moving API metadata inserts off the event loop cleared the Atlanta burst

The API log writer arm met the 15 feeds/s calibration drain. It finished
**884/900** feeds in the 60-second offer (14.73/s), and the final burst response
arrived **1.093 s** after the offer ended, inside the **2.355 s** configured
bound. The comparison is with the [banked direct-route control](../dau-deferred-stdout-20261201/RESULTS.md),
which already deferred research stdout but still inserted ordinary request
logs on the reader event loop.

| Peak observation | Banked control | API log writer |
|---|---:|---:|
| Feeds finished during the offer | 490 / 900 | **884 / 900** |
| Feeds still outstanding at the common +3 s cutoff | 388 | **0** |
| Last finish after offer ended | 38.235 s | **1.093 s** |
| TCP connect complete → Uvicorn acceptance, p95 (new connections) | 16.92 s (2,890) | **63.43 ms (46)** |
| Client body send complete → parsed headers, p95 | 16.71 s | **16.51 ms** |
| Reader loop timer lag p95 across eight workers | 1.78–3.19 s | **149–220 ms** |

**Correctness:** the fresh restore and delivery refresh passed the 150-reader
oracle. All 1,248 calibration feeds matched ordered responses exactly. All
4,992 HTTP receipts, 4,992 deferred research stdout observations, and 4,992
ordinary metadata insert IDs reconciled. The latter join used actual successful
ClickHouse insert terminals into `logs`, with one written row per timed ID.
The treatment did not change or defer content delivery writes.
All eight writer shutdown receipts recorded zero failures, drops and pending
rows; the largest high-water mark was 178 pending items (includes a possible
in-flight insert) against 1,024 waiting slots per worker. Native query receipt
joins for 18,543 average and 47,952 burst statements had zero missing terminals.

**Resource readback:** over 57.50 sampled burst seconds, host CPU averaged
28.37% busy (the busiest vCPU averaged 36.49%). Minimum available host RAM
was 118.52 GiB; peak sampled API and ClickHouse cgroup usage was 1.83/4 GiB
and 10.10/28 GiB, respectively. The working volume averaged 15.98% busy at
23.35 MB/s writes and near-zero reads. ClickHouse peaked at 24 active queries
in the samples against its 256 ceiling. These are sampled observations, not
hardware saturation or full disk-bandwidth measurements.

The B-only diagnostic on guest `625601882` used a fresh disposable copy of the
same seal on a temporary Atlanta volume. The retained export was mounted read
only. Executing source `f5654468d243f3cda413fd49730d5f605ea4026c` layered three
API logger files onto the verified base API image. The direct bridge path,
8×16 read workers, ClickHouse settings and offered workload were unchanged.
This is not a same-guest randomized A/B; guest and volume identities differ.
It is a calibration result, not a sustained-load or production deployment
claim. The runner's `CALIBRATION_ONLY_CONTROL` terminal label is its existing
calibration-only exit; the executing admission identifies this as B, not a
replay of A. No higher-rate sweep ran.

The off-host SHA-256-verified private state archive is
`af1391d23b485aad83a86028703bf61f850a0c3435bd2618a4dfdd16e6b0f642`; the stopped
native archive is
`46310cd33206c04e282916678852a5fbd9275ef4adfd8f2ebe51e2f0969562a8`.
The temporary 80 GiB working volume was removed after verification; the
original sealed volume was verified detached and retained. Owned guest and
auxiliary cleanup verified at **13:02:23 UTC on 2 December**. Estimated compute
was **$1.57 of $25**, excluding storage, not an invoice.
