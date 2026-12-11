# Direct-tally sizing: preparation stopped, no timed burst

The 16-vCPU / 32-GiB Atlanta direct-tally sizing attempt was **preflight only**.
The earlier host stopped at a missing Git ancestry check. The replacement
host (`627846413`, source `8ffc3366ee6a3ea795ccf5b20d9bd008a61fe69d`) passed
the source check. On first boot, ClickHouse merged parts of the frozen
`engagement_documents` table. The failed copy was preserved and that one table
was restored from the verified sealed export. Its original part fingerprint
then matched, and the native restore census passed.

| Stage | Durable result |
| --- | --- |
| Replacement host restore and census | PASS; bound to host `627846413`. The sealed census recorded 20,000 qualifying readers and 150 initially selected readers. |
| New independent reference responses | **569/900** saved, indices 0–568, in `dau-diverse-900-oracles`. These are expected answers, not responses from the proposed tally path. |
| Last reference written | 9 December 2026, **04:58:15.831561 UTC**; scheduled poweroff was **04:58:24 UTC**. |
| New 900-reader shell completion and exact direct-tally HTTP parity | **NOT RUN** after the partial reference preparation. The copied November 29 `PASS` receipt covers the old sealed **150-reader** run only. |
| Timed 7.5 and 15 feeds/sec | **NOT RUN**. No result for either offered rate, drain, or sustained capacity. |

The host was not restarted. A separate recovery guest mounted the retained
volume read-only and did not start ClickHouse or send test traffic. The
off-cloud archive contains 576 recovered files plus its index, 1,817,207
bytes, SHA-256
`a17ea6bcf17164b7792bcdf460f543f8352520723fd8992fc511ec539afe79ca`.
The gzip stream, reader index, and original restore receipt were checked
again after the transfer. Raw receipts stay private and outside Git; the
table above is the checked repository summary, not a full-disk backup.

The previous experiment's mixed Rust/cache/scheduler treatment is separate:
the operator-session transcript records all 900 responses matching, 549
finishes in-window, 317 outstanding at +3 seconds, and 19.3 seconds to the
last finish on a RAM-capped 32-vCPU guest. Those are historical research-path
observations, not results for the direct-tally query, a Rust-only effect, or
proof of a 500k- or 1M-account deployment.

The [operator closeout](../../../../../knowledge-base/strategy/research-closeout-2026-12-11.md)
shelves the paper and paid cloud work. No rerun or storage recreation is
authorized by this receipt.
