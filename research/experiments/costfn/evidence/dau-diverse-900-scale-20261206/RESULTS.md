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

The guest powered off at the scheduled hard stop. On 7 December it was
powered back on only to recover evidence. The verified off-host archives
have SHA-256 `575d23ba0be4335f82638b83d08dc59c3f187eaad8349d70d3369f9afbf3ec6a`
(private state), `fbcc4bf57f916a441c4424b466c55bc9c91fae62a1c53e9ac3068c8c331debb2`
(native receipts), and `c2ed46bcc22737dc80cbd3b6cd71b124f4ea1bf1f9f98167c3644c5755415352`
(cold tallies). Owned guest and temporary-volume deletion verified at
21:13:57 UTC; sealed source retained detached. Estimated compute through
deletion was **$35.71**, excluding storage and including powered-off time:
the $25 cap was exceeded because deletion was delayed. This is not an invoice.
