# DAU reader 4×64: prepared snapshot verified, calibration stopped

**Calibration stopped; sustained windows did not run.** Four reader workers
with 64 concurrent handler slots each did not clear the average-rate probe.
This is not a maximum-throughput, production latency, or hardware-capacity
result. The prepared build and all 150 reader oracles are recoverable from
private DigitalOcean snapshot `257042090`.

## Preparation and restore

- One DigitalOcean `c-32`, droplet `624558088` in `nyc1`, originally booted
  from `255003176`. The paused driver had completed indexed composition at
  `e77c8d52c` without opening calibration. Its log and receipts were kept.
  The clean, merged `534d579320de8bef626a949991072de973653d37` (PR #1765)
  ran the 4×64 preflight and calibration; admission bytes were unchanged.
- Certified indexed setup, 750 reader-route uses (745 newly built scopes),
  and 150/150 exact ordered HTTP oracle checks passed before the seal.
  ClickHouse was stopped cleanly before the powered-off snapshot. Snapshot
  action `3583026285` completed in 22m17s; the private image is 144.7 GiB
  (about $8.68/month at published snapshot pricing; not an invoice).
- Same-droplet provider restore `3583060357` completed in 3m50s. The original
  shutdown deadline survived reboot. Native counts before and after matched:
  88,200,363 documents and 1,600,003,135 events. The full 20,000-reader census
  and 150 frozen selections matched, with exact HTTP spots at indices 0, 74
  and 149. No full import or oracle rebuild was repeated after restore.

## Average-rate calibration

| Meter | Result |
|---|---:|
| Schedule | 348 reads at 2.9/s over 120s |
| Actually offered and started before abort | 207 |
| Successful by final offer | 65 |
| At the drain decision | 67 successful, 2 failed, 138 outstanding |
| After all submitted work settled | 195 successful, 12 failed |
| Required drain bound | 8.869s, missed |
| Peak probe, storage probe, warm-up, measured reads and publications | Not run |

Idle complete-feed times were 1.278s, 3.054s and 2.956s. In the captured
1.278s trace the main query took 872ms; the three overlapping follow-up HTTP
requests took 164ms, 233ms and 405ms. Among the 195 successful calibration
reads, median and p95 were 59.06s and 75.64s (including completions after the
abort; not sustained or product latency). The last terminal record occurred
123.89s after probe start. HTTP diagnostics recorded 13 disconnects before a
response, corresponding to 12 failed complete feeds. The disconnect root cause
is not established. The native calibration audit found zero reader-driven
delivery insert statements and rows.

Across six resource samples (68.42s from first to last), outstanding feeds
grew from 1 to 130. The four reader processes each consumed about 0.94–0.95 CPU
cores over that interval; ClickHouse averaged 2.66. Sampled reader handler use
peaked at 57/64, with no sampled handler waiters; sampled native active
queries peaked at four against a 256-query ceiling. The observed pressure was
in per-read API work, not evidence that either configured concurrency ceiling
bound. These samples cannot establish the sole bottleneck or rule out short
unobserved waits. No service reported an OOM kill.

## Custody and closeout

The stopped private state and native query-log parts were SHA-256 verified
off-host before owned cleanup. Raw evidence is private; the archive digests
are `c5287b7259813f63539e559a91d5abf477a6cf60555141fe6c81b7c4bd934826`
(state) and `21dad6f773c33d1cf1d44830efdff1ec9db3dcf209d9e8165b150412b37d779c`
(native logs). Cleanup verified at 18:27:00 UTC on 29 November against the
30 November 11:11:42 UTC deadline, at about $7.26 estimated compute against
the $25 cap. Both snapshots remain available. No automatic repeat, new lease,
paper capacity claim, or production change follows from this stop.
