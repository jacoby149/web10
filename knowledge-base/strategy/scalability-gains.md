# Scale V2 checklist: shared wins, then small measured cleanups

**This is the one active checklist.** V1's G03–G19 architecture queue is
archived at [`knowledge-base/scale/archive/v1/`](../scale/archive/v1/README.md).
V2 prefers existing generic paths and no new persistent state. Each checked
candidate requires its own exact before/after comparison; baseline evidence
chooses which candidates are worth doing. This is not a 100k/1M capacity claim.

## Gate the work

- [ ] **G01 — Simple real-app baseline.** On a pinned build, serially open one
  representative Discover, People, Profile, Groups and Following path under
  ordinary conditions. Record exact responses, end-to-end latency, worker CPU,
  database calls, rows/bytes and stage ownership. No concurrency, burst, ramp
  or stress phase. Receipt under `knowledge-base/scale/baselines/`; this is not
  a capacity test, and a rack run needs separate authorization.
- [ ] **G02 — Verify the two shared wins on the target build.** Check the
  request-log writer's saturation/shutdown drain and batched-readable rollout
  gates. If already present, verify; do not reimplement. Receipt under
  `knowledge-base/scale/receipts/`.
- [ ] **V2-W1 — One bounded write-contention smoke.** On the disposable baseline
  node, submit one small fixed overlap (suggested: four concurrent ordinary post
  creates to the same test group). Record completion times and event-loop lag;
  verify each canonical document and attachment exists exactly once; compare
  `RequestLogWriter.snapshot()` before/after and after drain for pending, dropped,
  failed and written rows. No ramp, repeated offer, saturation hunt or sustained
  phase; this detects obvious serialization/loss, not scale capacity.

## V2 candidate gains — no new tables by default

Only take a candidate if G01 shows its path matters. Keep each as one change,
one comparison and one receipt.

- [ ] **V2-01 — People list counts:** reuse the node's existing batched
  `_get_group_member_counts` result instead of paging each target's followers
  group. Preserve exact counts, private/denied behavior and the fallback for
  keys the aggregate cannot see.
- [ ] **V2-02 — Profile follower count + follow state:** use the existing
  `groups/detail` count and `is_member` seam in place of serial follower pages
  and a full `getMyGroups()` yes/no check. Unify directory/profile count
  semantics. The exact unbounded following total remains unresolved; do not
  call one `by-user` page a total.
- [ ] **V2-03 — Group-card faces:** resolve page group identities in batches
  instead of two D73 calls per card. Keep unreadable/missing faces as local
  fallbacks and retain the shared Social/marketing card behavior.
- [ ] **V2-04 — Group media page:** consider removing the full-history `count()`
  on every page turn and use page-length `hasMore`. Gate on whether the product
  accepts dropping/delaying the exact photo total; a full last page may cause
  one extra empty request. No maintained media counter in V2.
- [ ] **V2-05 — Feed prepare:** batch distinct media/face metadata reads only
  where G01 confirms per-row preparation is material. Keep uploader authority,
  exact media URLs, and ordered response parity.
- [ ] **V2-06 — GlobalSearch board pool:** share the identical in-flight board
  read for Video and Posts categories; preserve independent filtering/state and
  fence by account/credentials.
- [ ] **V2-07 — Deep-page cursor:** consider keyset pagination only if G01 shows
  deep-offset cost is material. Prove stable ordering and exact pages; do not
  persist a candidate window as part of this change.
- [ ] **V2-08 — Query-form measurement:** measure generic-form reuse and compiler
  CPU before proposing caches, Valkey or a Rust rewrite. Measurement first;
  no infrastructure is implied.

## Why the two shared wins are first

- **Off-loop request metadata writer:** ordinary log inserts no longer occupy
  the ASGI event loop. The research calibration reconciled all 4,992 metadata
  writes and improved its 15-feed/s completion result. This affects any API
  surface only when that log insert was blocking. It does **not** move content,
  delivery-impression or view-event writes into the background.
- **Batched readable-group resolution:** the node checks a candidate set in
  byte-bounded chunks while preserving live membership and group-grant rules.
  K=1000 measured 7,535.7 ms per-group vs 214.0 ms batched; at K=1 the batch
  fixed cost can be slower. It is a high-K shared-path win, not “every screen is
  35× faster.”

The experiments were feed-shaped. These mechanisms are shared by other
surfaces, but their exact latency benefit on Discover, People, Profile and
Groups needs the G01 baseline. The source audits do show specific costly
subpaths—not that those entire surfaces are badly designed.

## Deferred from V2

- Production engagement tallies, maintained membership counts/windows, and
  group-media counters: persistent state and write maintenance require a
  measured need plus migration/backfill, freshness, reconciliation and rollback.
- Persisted Discover candidate windows and D113 fanout: separate data-placement,
  ranking/recall and lifecycle decisions; not a quick read cleanup.
- View-count aggregate: research cut rows/bytes, but the measured cell was
  132 ms raw vs 168 ms aggregated with essentially flat HTTP wall time; not an
  easy latency win or production rollout.
- New caches, Valkey and Rust: not justified by the available production
  traffic evidence.

No paid cloud experiments, reopened leases, schema migration, deployment or
capacity claim is authorized here. The historical V1 contracts/diagrams remain
available in the [archive](../scale/archive/v1/README.md).
