# 16-reader-process replay: API memory stop before the burst

The 32-vCPU RAM-capped Atlanta guest prepared all 14,194 group
classifications and all 900 reader scopes, then booted the 16×8
reader tier at the unchanged **4 GiB API container cap**. The live worker
receipt showed 16 processes and eight slots per process, preserving 128
total slots. The publisher and ClickHouse ceilings were unchanged.

During untimed delivery refresh, **783 exact response checks** were
checkpointed. At **17:31:43 UTC on 6 December**, the kernel OOM-killed a
Python process in the API container's memory cgroup, where usage and limit
both read 4,194,304 KiB. The controller's
subsequent HTTP connect error was the symptom, not an independent
transport result. This was a service memory cap, not evidence that the
whole guest ran out of RAM. About 32 GiB of disk remained at recovery.

**No timed offers.** There is no 16-process throughput, three-second drain,
or timed log-custody verdict. The source repair (`3768c1ced`) verifies all
16 trace shards and waits independently for native metadata even if
research trace collection refuses, but those timed paths were not reached.

Before another full peak, measure the per-worker memory and preflight growth
at a smaller worker increment or under a separately approved memory split.
Prove a complete delivery refresh and the unchanged metadata and trace
gates rather than treating readiness alone as enough. No renewed paid
admission follows from this stop.
