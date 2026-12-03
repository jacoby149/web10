# Direct container ingress did not clear the Atlanta drain

The direct-to-container arm completed **485/900** peak offers in 60 seconds
(8.08/s), compared with **490/900** (8.17/s) in the [banked published-port
arm](../dau-ingress-ledger-20261201/RESULTS.md). Both had **390 burst feeds
outstanding** at their configured drain decisions (2.480 and 2.562 seconds).
Both finished 346/348 average offers in-window. The final burst response
finished 38.16 seconds after the end of the direct offer, versus 38.14 seconds
in the published-port arm. All 1,248 direct-arm feeds eventually completed;
the sustained and writer windows did not run.

## The queue formed before Uvicorn accepted the connections

| Burst observation | Published loopback ports | Direct container bridge |
|---|---:|---:|
| Client body-send completion to server header parse, median / p95 | 6.69 s / 15.97 s | 6.37 s / 16.02 s |
| New TCP connect, p95 | 27.2 ms | 27.7 ms |
| TCP connect completion to Uvicorn's `connection_made`, median / p95 | Not collected | 8.94 s / 16.28 s |
| Calls waiting before header parsing at the decision | 576 | 456 |

On the direct path, all **456** calls waiting before header parsing had
completed the client body send, but none had reached Uvicorn's
`connection_made` callback. This callback is a user-space observation, not a
kernel packet timestamp. Across six socket samples, the highest listener queue
on any reader was **78 of 2,048**; all four observed TCP listen/backlog drop
counters were zero at the first and last samples. Extending the accept backlog
is not supported by these observations. A 250 ms timer inside the eight reader
loops was late by **1.60–3.12 s p95** across workers, with a **3.53 s** worst
observed delay during the burst. The sampling does not identify what blocked
those loops or account for every second of accept delay.

Removing Docker's published-port forwarding was not sufficient to remove the
delay. The strongest next diagnostic is to attribute reader event-loop stalls
to specific synchronous callbacks and correlate them with accept progress on
the unchanged direct route before changing worker counts or socket limits.
One candidate to test is the synchronous `COSTFN_REQUEST` stdout flush in
[`research_api.py`](../../research_api.py#L226): it appears in the sampled
ASGI stacks and is separate from the deferred read receipt spool. Those stacks
are not a measurement of flush time or proof that stdout caused the stalls.

## Controls and custody

Guest `625242667`, executing source `2fd319c3891bf0199a1c7630ba8f859be34f7f79`,
used the same Atlanta SKU, verified sealed store and eight 16-slot reader
workers as the earlier guest. The reader dial path used the private Compose
bridge; publication routing and ClickHouse settings were unchanged. This is
a fresh-guest diagnostic compared with the banked control, not a randomized
same-guest A/B. The first startup stopped before traffic because cloud-init
had not armed the timer; the same guest ran after readiness and timer checks.
Native restore and 150-reader oracles passed. All **1,248** calibration
responses matched exactly and all **4,992 HTTP receipts** reconciled. Exact
joins recovered **18,543 average / 47,952 peak** native query terminals with
none missing.

Off-host archive SHA-256: private state
`8e977b67b40bb982b43cd87aa23901b0df3b6fc7fdf92ad383ffb3ce5c338836`,
stopped native archive
`553b6dd88bf11ac0f0ad812e4d7325f1d1d24b543859731797527520ddbcea42`.
The sealed volume was detached and retained before owned provider cleanup,
verified at **13:42:53 UTC on 1 December**. Estimated compute was **$1.62 of
$25**, excluding storage, not an invoice.
