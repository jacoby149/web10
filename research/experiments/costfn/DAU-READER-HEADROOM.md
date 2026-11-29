# DAU reader headroom: one configuration treatment

Fresh admitted c-32, $25 compute and 24-hour failsafe. Retain snapshot
`255003176`, the verified frozen input and fixture, the 150 banked oracles,
and the windowed preparation path. The previous scan/pass and calibration
stop remain separate evidence. No production defaults or grants change.

| Setting | `reader-headroom-v1` |
|---|---|
| Reader tier | 8 independent Uvicorn processes × 16 AnyIO handler slots = 128; private host ports 6101–6108, same reader affinity across all follow-ups |
| Publisher | One separate process, four handler slots, port 6098; single journal owner |
| API → ClickHouse pool | 32 retained connections per host per reader; publisher remains at 16; persistent nonblocking pools, not admission semaphores |
| ClickHouse | 96 concurrent queries, one query thread, merge pool eight, ratio two, free-entry thresholds 4/4/8 |
| Descriptors | API 65,536; ClickHouse 262,144; driver at least 65,536 soft; preserve the existing hard bound |
| Memory | 28/22 GiB ClickHouse container/server; existing 2 GiB API and 512 MiB storage-service container caps |

At 2.9 seconds per feed, the estimated demand is nine in flight at 2.9/s
and 44 at 15/s. The expectation is both probes complete in-window and drain
on time. This is a hypothesis: each feed can occupy several HTTP handlers,
and 96 is a separate native ceiling, not 128 simultaneous native slots.

Before offering calibration traffic, verify the effective engine settings,
all nine process identities and pools, limits, and frozen oracles. The
existing untimed reader oracle setup exercises normal delivery once; the
unchanged 24-hour dedupe must then prevent new read-driven inserts in the
timed traffic, verified from native logs. No telemetry bypass or workload
change. If calibration and its storage gate pass, run the original mixed
windows; otherwise bank the named stop after existing work settles. Verify
archive SHA-256 off-host before deleting owned resources and update draft v8
only with the verified result.
