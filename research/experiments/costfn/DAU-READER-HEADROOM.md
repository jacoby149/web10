# DAU reader headroom: one configuration treatment

Fresh admitted c-32, $25 compute and 24-hour failsafe. Retain snapshot
`255003176`, the verified frozen input and fixture, the 150 banked oracles,
and the windowed preparation path. The previous scan/pass and calibration
stop remain separate evidence. No production defaults or grants change.

The historical 8×16 proposal was never activated. The suggested 4×40 layout
was superseded before any reader restart in either shape. The current lease
keeps its original admission bytes; the effective profile is `reader-4x64-v2`.

| Setting | `reader-4x64-v2` |
|---|---|
| Reader tier | 4 independent Uvicorn processes × 64 AnyIO handler slots = 256; host loopback ports 6101–6104, same reader affinity across follow-ups |
| Publisher | One separate process, four handler slots, port 6098; single journal owner |
| API → ClickHouse pool | 128 retained connections per host per reader; publisher remains at 16; persistent nonblocking pools, not admission semaphores |
| ClickHouse | 256 concurrent queries, one query thread, merge pool eight, ratio two, free-entry thresholds 4/4/8 |
| Descriptors | API 65,536; ClickHouse 262,144; driver at least 65,536 soft; preserve the existing hard bound |
| Memory | 28/22 GiB ClickHouse container/server; existing 2 GiB API and 512 MiB storage-service container caps |

At 2.9 seconds per feed, the estimated demand is nine in flight at 2.9/s
and 44 at 15/s. The expectation is both probes complete in-window and drain
on time. This is a hypothesis: each feed can occupy several HTTP handlers,
and native concurrency remains a separate ceiling.

Before offering calibration traffic, verify the effective engine settings,
all five process identities and pools, limits, and frozen oracles. The
existing untimed reader oracle setup exercises normal delivery once; the
unchanged 24-hour dedupe must then prevent new read-driven inserts in the
timed traffic, verified from native logs. No telemetry bypass or workload
change. If calibration and its storage gate pass, run the original mixed
windows; otherwise bank the named stop after existing work settles. Seal
setup and reader oracles before any calibration offer, then retain a private
prepared machine snapshot. A restore must match native counts and the census
and pass independent HTTP oracle spots for readers 0, 74 and 149. No full
import or full oracle rebuild on same-store restore. Record image ID, size,
monthly storage estimate, timings and identity receipts. Verify
archive SHA-256 off-host before deleting owned resources and update draft v8
only with the verified result.

## Fresh 8×16 CPU-profile successor

Admitted on 29 November: one fresh `c-32`, $25 compute, same 24-hour
failsafe, using the sealed prepared snapshot `257042090`. Keep both images.
Rebind host-scoped receipts only after matching the sealed native counts,
population, canonical generation and indexed part identities; do not import,
rewrite store rows, rebuild oracles or add grants. Verify HTTP spots at 0, 74
and 149 before the probe and again before calibration. Audit reader-driven
delivery writes as zero; only the existing scheduled publisher may write
application data during the measured workload.

First profile the inherited 4×64 shape: 12 isolated complete feeds and a
60-second light offer at 1/s, measuring `/proc` reader-process CPU through
drain. Attribute isolated CPU to the main request and overlapping follow-ups;
retain HTTP/handler wall phases without treating those as CPU. Bank the
8-process CPU ceiling and required cores at both contract rates before any
calibration offer. Then use `reader-8x16-v3`: eight readers × 16 handler slots,
32 retained ClickHouse connections each, and the original separate publisher.
Keep 256 engine queries, one thread per query, merge pool eight, and the
recorded descriptor and memory limits. Read back all nine process settings.
The original calibration and sustained gates and workload are unchanged.
