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
