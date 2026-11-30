# Handler slot ledger: admission blocked before provisioning

The operator admitted one exact `c-32` in `nyc1` from sealed snapshot
`257042090`, with a $25 compute cap, unchanged reader authority, and no store
writes outside a separately reached publisher window. At initial preflight,
the provider's size catalogue listed `c-32` elsewhere, but not in `nyc1`.
The region inventory independently omitted that SKU. The sealed snapshot was
available only in `nyc1` and required a 400 GB boot disk. Both SKU/region
checks still refused at the 30 November 20:17 UTC recheck. No substitute was
admitted and no droplet, lease, or other trial resource was created.

At that recheck, the sealed preparation clock was independently past the
existing writer-only replay guard. The archived preparation marker starts
29 November at 16:51:05 UTC; `dau_prepared_replay.deadline_guard` allows less
than 22 hours to begin, so the last admissible start was before 30 November
14:51:05 UTC. Availability returning would not, on its own, restart this
trial. Refreshing delivery state or changing host/storage requires an
explicitly allowed successor; neither follows from this receipt.

**Compute spent: $0.** The snapshots and the detached Atlanta volume were
untouched. Restore, exact parity, warm profile, both diagnostic probes,
stack sampling, remedy selection, and measured windows were **NOT RUN**.
There is no slot-second ledger, dominant-wait verdict, or draft v8 amendment.
The prior throughput-derived estimate is not a measured occupancy result.
