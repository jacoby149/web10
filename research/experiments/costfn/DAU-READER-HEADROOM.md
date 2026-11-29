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
