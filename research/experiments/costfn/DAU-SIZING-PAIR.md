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

Keep the Rust main tally renderer and generic-only Valkey treatment, current
authorization, independent exact responses, no personalized warm-up, and the
fixed three-second drain criterion. The compact schedule is the first 450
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
