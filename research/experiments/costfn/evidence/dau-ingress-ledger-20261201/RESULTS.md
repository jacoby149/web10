# Atlanta ingress ledger: the longest wait was before server header parsing

The instrumented 8×16 Atlanta calibration finished **490 of 900** peak feeds
in 60 seconds (8.17/s), versus 489 in the previous nonblocking arm. **390
burst feeds** were outstanding at the decision (configured drain bound:
2.562 s). All 900 burst and 348 average offers eventually succeeded; the final
peak response finished 38.14 seconds after the burst offer ended. The average window
finished 346/348 on time. No sustained or writer window ran.

## What the new timestamps show

- Of the 390 unfinished feeds, **286 were waiting exclusively before the
  server parsed HTTP headers**, and another four had a request in that
  interval overlapping another stage. The other 100 had no request in that
  interval at the decision.
- All **576** HTTP calls in that interval had completed both the client header
  and body sends by the decision. That means the client handed off the bytes,
  not that the server acknowledged or consumed them. The calls were spread
  across all eight reader ports (41–83 per port).
- Across all 3,600 burst HTTP calls, client body-send completion to server
  header parsing was **6.69 s median / 15.97 s p95**. The p95s for dispatch to
  the first transport event and newly opened TCP connections were **31.5 ms**
  and **27.2 ms** respectively. Parsed headers to ASGI entry was **983 ms
  p95**; ASGI entry to the existing handler trace was **1.48 ms p95**. These
  percentile samples describe different intervals; they are not additive.

The dominant observed interval is **after the load generator's socket send
and before the API worker parses the headers**. This is not evidence of
ClickHouse client checkout, initial TCP setup, or ASGI handler admission as
the dominant delay. This probe does not split Docker's published-port path,
the kernel accept/receive queues, and Uvicorn's event loop. A follow-up should
hold the workload and worker settings fixed, compare the published loopback
ports against the direct container path, and sample the listener/receive
queues and reader event-loop lag in both arms.

## Gates and provenance

Guest `625223141` ran the workload at `491ca3c9ae8d2a58ef1d3cbbe92a4efd501e42bf`.
Two pretraffic stops at `200bc16ce729824da32cb933ae24df50de162c85` are separate
from the measured arm. The first lacked the guest lease's export hash and
completed create-action ID; the second refused the disposable database's
1,600,006,270 raw events against the sealed 1,600,003,135 after a previous
3,135-event refresh. Both were archived off-host. The rebound reused the
earlier verified disposable database, not the sealed export, then passed
native identity and the frozen 150-reader oracle gate. During calibration
there were zero reader-delivery inserts. All **4,992 HTTP receipts** reconciled
without drops and all **1,248 ordered calibration responses** matched.
The average and burst windows joined 18,543 and 47,952 ClickHouse native
statement terminals respectively, with none missing. In the burst,
ClickHouse connection checkout used **1.06 of 3,804 occupied handler-seconds**.

The off-host pretraffic archive SHA-256 values are
`215606a7fb80aa7c65535f8d09fc2e752298b30d43b427a93cf7470cf91aaffc`
for private state and
`1ff594894ac542a2323a77d53747993a209b3d97ef4799561b14b88365718d3b`
for the stopped native archive.

The measured arm's off-host archive SHA-256 values are
`5febb9cc78b04f6a47d73436c0afaa4fa29e79b8e67fb9b04b8ff86f454da7cb`
for private state and
`889806bc547dfb44bf053dd599b439e3ef01a185e2da7e5c74a2c02bb02858aa`
for the stopped native archive. The sealed Atlanta volume was retained and
verified detached before deleting the guest. Owned provider cleanup verified
at **12:34:44 UTC on 1 December**. Estimated compute was **$1.73 of $25**,
excluding storage, not an invoice.
