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

## Approved SFO3 successor: provider blocked

The operator approved a regional copy to `sfo3` and an exact, untimed refresh
of delivery deduplication on the disposable clone. DigitalOcean accepted
image transfer `3585696658` at 20:37:07 UTC while its catalogue still listed
the exact `c-32` in `sfo3`. At 22:37:39 UTC the transfer was still `in-progress`,
and the snapshot still listed only `nyc1`. The exact `c-32` was no longer
listed in either approved region. This is not a terminal transfer failure:
the original transfer was left in flight, not cancelled or duplicated.

Research source `bf96d4a722a64bac9716ff3c8b6ad88205cf6016` implements the
actual AnyIO slot ledger, diagnostic transport/cache timing and scoped
delivery-identity check. Seventy-three offline controls and Ruff passed;
no native or oracle acceptance follows. No droplet, alternate SKU, input
refresh, load, or draft amendment was started. Compute remained $0 and the
Atlanta volume stayed detached and untouched. Resume only after confirmed
regional image availability and exact host capacity.

The operator chose Atlanta instead. The [completed Atlanta diagnostic](../dau-slot-ledger-atlanta-20261130/RESULTS.md)
is separate, not a c-32 result. Transfer `3585696658` later completed at
22:42:47 UTC with both regions listed; no SFO3 droplet followed.
