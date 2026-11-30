# DAU: share compiled forms, not authority

The 30 November successor is one fresh `c-32`, $25 compute and the existing
24-hour backstop. It boots only sealed snapshot `257042090`, retains both
snapshots, and validates native identity and three original-path oracle spots.
No import, oracle rebuild, new grants or alternate workload follows.

At the API → ClickHouse boundary, the API still resolves the request's live
app grant and per-service groups and checks the canonical policy generation.
Only byte-matched captured feed/engagement forms and internal exact-key
profile/document binders get shared skeletons; principal, group and UUID
slots are constrained and rebound per request. Unknown shapes use the
original compiler. Canonical history, visibility, exact target/route checks
and native data reads remain. A second native certification still checks
the main read before returning it. No cached hit authorizes a request.

The owner-local SQLite file is shared across the eight workers: immutable
checksummed SQL and derived rendering inputs, no rows or authority grants.
Keys bind form, compiler-affecting structure and observed policy version;
derived resolution also binds the reader and complete live inputs. The
publication owner and read guards observe changes to canonical membership,
app/group contracts and policy parts; a change advances the version rather
than messaging invalidations. No scope writes are exposed by this cell, and
an unexpected scope change also refuses the existing certified read path.
Neither posting nor a read-delivery count increments the scope version.

Two LRU segments cap payload at 8 MiB probationary and 56 MiB confirmed,
with at most 24,576 entries and 128 KiB per entry. First-use sweep traffic
cannot evict the confirmed segment. Report payload and file sizes separately.
SQLite transactions serialize bookkeeping for local processes; there is no
network service, distributed cache, or credential store. Bank the original
8,192-entry run's write-lock refusal. In the repair, hit touches are coalesced
within one second and allocation accounting is incremental. An admission or
touch waits at most 3 ms for a writer; on contention, use a verified hit or
the freshly derived result and count the deferred store, never stale authority.

Check exact ordered parity for all 150 first. Reboot just the reader/API
processes into a new derived-cache namespace, profile 12 isolated reads,
then warm each certified reader twice on their assigned worker. Compare
each warm output against the accepted banked response and canonical view
proof under the no-delivery-write/no-mutation fence. Re-profile isolated
and 60 light feeds, seal the 8-process CPU prediction with SHA-256, and
only then open unchanged 8×16 calibration. If it passes, proceed into
the unchanged storage and mixed-window gates. Publish no performance
figures from a parity divergence. Bank stops and verify off-host archives
before any owned cleanup; no production change or automatic extra lease.
