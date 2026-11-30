# Atlanta DAU reader-slot comparison

Test whether more reader slots let the same 64-vCPU guest complete more feed
requests on time. Reattach the retained Atlanta volume to one new guest of the
same SKU. Use two independently verified writable copies of the same sealed
store; leave the original package and earlier working copy unchanged. Keep the
existing $25 compute ceiling, six-hour guest backstop and sealed delivery-age
guard. Do not import data or extend the delivery window.

- **Control:** eight readers, 16 handler slots each, calibration only.
- **Treatment:** eight readers, 32 handler slots each. Storage headroom and
  mixed windows advance only through the existing drain and storage gates.
- Both use a **4 GiB API cgroup cap**, verified on the live container, the same
  32 retained connections per worker, candidate batch, shared derived cache,
  separate publisher, ClickHouse 28/22 GiB envelope, 256-query ceiling, one
  query thread and merge pool eight. No 8×64 run is admitted.

Restore native parts, counts, census and three HTTP spots per arm. Require 150
exact ordered oracles, the matched candidate statement gate and the existing
300-feed warm-up. Compare the unchanged average and peak calibration offers,
their completion and drain, handler waiters, process and whole-guest CPU,
memory, and native activity. At the guest → block volume boundary record
device write/flush timings and queue counters; also record API and ClickHouse
cgroup I/O on that device. Counters describe guest-observed I/O, not provider
capacity or per-file attribution. A control drain stop is evidence, not a reason
to change the offer or abandon a clean treatment. A correctness divergence
stops the comparison without publishing performance costs.

## After the 4 GiB comparison: expanded memory at the same 256 slots

Bank and SHA-verify both first-arm archives off-host before changing any cap.
On that same guest, make a third writable copy from the sealed export. Repeat
only 8×32 with **32 GiB API / 80 GiB ClickHouse container / 74 GiB ClickHouse
server**. A 125.77 GiB guest has about 13.77 GiB left after the two container
caps; compute this reserve in bytes from `/proc/meminfo` and refuse a guest
below the 13.75 GiB reserve floor. The server cap is inside its container,
not an additional allocation. MinIO is unchanged and uses part of the reserve.
ClickHouse's default 0.9 RAM-ratio ceiling would clip the explicit server cap
to 72 GiB inside the 80 GiB cgroup. Use 0.9375 (75 GiB ceiling) in the expanded
copy so the server enforces the explicit 74 GiB limit; verify it live before
reader traffic.
Query shape, per-query serving limits, profiles, rates, proofs and advancement
gates stay fixed; only the envelope changes.

Compare sampled residency and cumulative cgroup memory counters, including
major faults, reclaim and `memory.events` (`high`, `max`, OOM), from both
8×32 arms. Reconstruct the burst and drain slopes from the read completions.
Attribute a gain to the combined envelope only when the measured boundary
evidence supports it; the test does not isolate the API cap from the engine
caps. Little or no change does not justify claiming that the volume bound the
run; compare its queue and flush latency to the reader backlog.

**Closed:** the [native receipt](evidence/dau-reader-slots-memory-20261130/RESULTS.md)
banks both exact 8×32 calibrations, the 8×16 transport stop and the expanded
startup refusal. More memory did not clear the drain. The expanded envelope
remains the research configuration for future separately admitted Atlanta runs.
