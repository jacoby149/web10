# Deferring the research stdout observation did not clear the Atlanta drain

The direct reader arm deferred both JSON serialization and the synchronous
stdout flush for timed `COSTFN_REQUEST` observations. Against the [banked
direct control](../dau-direct-ingress-20261201/RESULTS.md), in-window completions
changed from **485/900 to 490/900** (8.08 to 8.17 feeds/s). At the common cutoff
three seconds after the burst offer stopped, **386 control / 388 treated**
feeds were still outstanding. The actual drain decisions had 390 and 388
outstanding, respectively, but used different idle-derived bounds (2.480 and
2.993 s). Both missed drain; no sustained or publisher window ran.

| Peak diagnostic | Direct control | Deferred observation |
|---|---:|---:|
| Last response after offer ended | 38.16 s | 38.23 s |
| TCP connect complete to Uvicorn callback, median / p95 | 8.94 / 16.28 s | 9.74 / 16.92 s |
| Body-send complete to server header parse, median / p95 | 6.37 / 16.02 s | 7.08 / 16.71 s |
| Reader event-loop lag p95, range across eight workers | 1.60–3.12 s | 1.78–3.19 s |
| Maximum sampled listener queue | 78 of 2,048 | 77 of 2,048 |

All **534** treated HTTP calls still waiting before header parsing at the
decision had completed the client body send but had not reached Uvicorn's
`connection_made` callback. The four sampled TCP drop/overflow counters stayed
zero. These data rule out this particular research flush as a sufficient
explanation, not all synchronous work or logging. Profile on-CPU and off-CPU
time in the reader event-loop threads and correlate it with accept progress
before changing worker counts, socket limits or ClickHouse.

## Controls and custody

The fresh Atlanta guest `625380910` kept the direct bridge route, eight
16-slot readers and engine settings. The exact 3,135-delivery append on the
control's disposable database was reverified in native queries without
renewing its clock or writing new deliveries. The first source `5e40c19be`
stopped before traffic at the serving restore count check; the same guest
continued at `0e50f77cae33eb355dc43100dab81bc52bcb1ae1` with only the verified
append accepted by that gate. This is a comparison with a prior guest, not a
randomized same-host A/B.

All **1,248** feeds eventually completed with exact ordered parity. **4,992**
deferred observations and **4,992** HTTP receipts reconciled by exact request
ID. The 18,543 average and 47,952 burst native terminals had none missing.
None of the 4,992 timed IDs appeared as `COSTFN_REQUEST` in the verified Docker
log; 1,751 other observations remained. Preflight and publication logging
were not part of the treatment. Native audit found zero reader-delivery
inserts during calibration.

The off-host pretraffic archive SHA-256 values are
`adb3735d56ecfb583f2fbd88455f2be4e26cd1a653770daf0c448c3b7a37095f` for
private state and
`00bd1f54525ef1d857792a2dd9a65bcbef57c70ca45cda384bb0eda2617e8c41` for native
state.

The measured arm's off-host SHA-256 values are
`818c73025f7d7e39021ccf4855c2c11b5cb73f9a265aeb265e88affc348c9212` for private
state and
`ac5258f7f913273360677225d483b4675673c3727a19f41e621e4c50049d6cb8` for stopped
native evidence. The sealed volume was verified detached and retained. Owned
provider cleanup verified at **21:32:49 UTC on 1 December**. Estimated compute:
**$1.77 of $25**, excluding storage, not an invoice.
