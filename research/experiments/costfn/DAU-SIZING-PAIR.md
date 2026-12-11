# Half-million and million-account sizing tests — 8 December 2026

The operator requested both deployment sizes. Treat account count as a
workload assumption, not DAU: the [original contract](DAU-SUSTAINED-LOAD.md)
assumes 0.25 feed loads per account-day. Keep the full frozen million-account
store in both arms so the compact result is a half-million **offered-load**
test at the same data size, not a separately generated 500k data claim.

| Arm | Atlanta guest | First-use peak workload | Planning average |
| --- | --- | --- | --- |
| Compact | 16 vCPU / 32 GiB (no boot RAM override) | 450 distinct readers at 7.5 feeds/s for 60 s | ~1.45 feeds/s |
| Full | 32 vCPU / 64 GiB (no boot RAM override) | 900 distinct readers at 15 feeds/s for 60 s | ~2.9 feeds/s |

**Sizing is paused pending live direct-tally parity.** The old
count-to-tally transform is historical, including its Rust timings. It is not
the workload for either sizing arm. In the next workload the research Social
client sends one page query that explicitly joins a proposed logical `tallies`
relation by document and counter name. There is no second client request.
See `dau_direct_tallies.py` for the complete authored query.
`dau_direct_tally_engine.py` binds authorization CTEs for the sources, leaving
the developer's SELECT, joins and page rules intact. It issues no separate
page-selection statement. The opted-in HTTP driver sends this SQL on the existing
main page request, and parity requires the direct-tally serving marker. The
response oracle and three follow-up HTTP calls are retained. In this arm the
old aggregate follow-ups use regular authorized SQL, not the historical tally
transform. Record that difference separately; this is not a matched
microbenchmark of the main rewrite. No production endpoint or native parity
is claimed.

At the research client -> API boundary, the client supplies the complete SQL,
never a storage credential or scope key. At the API -> ClickHouse boundary,
the API binds the ordinary readable document sources and a CTE limited to
the verified tally scopes, counter names and document IDs. The live result
must match the certified target domain before it can be served. Keep
independently verified exact feed values and document order. Require real HTTP
parity and native statement receipts showing no raw-count substitution before
admitting timed offers.

The sizing boot and replay commands accept `--sizing-preflight-only` for a
named arm. The same flag must be bound in that lease. Replay runs restore and
exact-response/native-receipt checks and has no workload stage in this mode;
the lease cannot enter timed traffic by omitting the flag.

Keep generic-only Valkey where applicable, current authorization, no
personalized warm-up and the fixed three-second drain criterion. The compact schedule is the first 450
readers of the same prepared 900-reader pool; the full schedule uses them all.
Record actual provider SKU, usable RAM, per-service memory, worker/slot
layout, native receipts, and exact offer counts. No new driver or SQL batching
in this comparison. A missed offer or incomplete custody is not a pass.

The earlier 16-vCPU experiment is **not** a 500k pass: it used a different
reader treatment and missed the 15/s peak. The latest capped 32-vCPU test is
also **not** a 64-GiB result: it offered all 900 feeds, completed 549 in-window,
had 317 outstanding at +3 seconds, and verified every response and request
receipt. Keep both outcomes. A successful peak is a short-burst result only;
the paper's sustained read/write claim needs its distinct sustained gates.

Run the two fresh owned guests sequentially so they can reuse the original
sealed volume read-only and on separate disposable working copies. Use a
shared compute ceiling of $25 for the new pair, exclusive of storage, with
per-guest poweroff and verified owned cleanup. Never reopen the previous
capped guest for measurement; recovery of its stopped evidence is separate.
No provisioning until the SKU, caps, clock, source, and evidence custody
checks are bound and the two profiles have local controls. No native verdict
is recorded by this directive.
