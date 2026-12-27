# 900 first-use readers: the 15 feeds/s burst missed drain

The capped 32-vCPU Atlanta guest offered **900 complete feeds to 900
distinct readers**, at 15/s for 60 seconds, with no prior average or idle
feed traffic in the timed workers. All 900 completed, but only **83**
finished in the 60-second window and **88** by the common three-second
drain cutoff. The last feed finished **118.40 seconds after the offer
ended**. This is a missed drain, not a transport failure or sustained test.

| Burst accounting | Observed |
| --- | ---: |
| Offered / started / eventually completed | 900 / 900 / 900 |
| In window / outstanding at +3 s | 83 / 812 |
| Offer-to-completion median / p95 | 123.44 s / 139.51 s |
| Guest CPU / working-volume busy (sampled interval) | 37.79% / 8.60% |
| Reader / ClickHouse CPU (sampled cores) | 8.11 / 3.38 |

That resource split points to the eight API reader processes, not to the
whole guest running out of CPU or the disk being saturated. It does not
isolate which first-use operation consumed the CPU. The banked 150-reader
warm run's 875 in-window completions are context, not a same-guest
single-variable comparison.

## Preparation and source

Guest `626237680` classified all **14,194 selected groups**, adding the
11,537 group classifications missing from the sealed serving build without
writing new fanout pointers. All **3,750 new tallies** plus the retained
750 scopes were independently checked. Real API readiness, exact delivery
refresh and 900 ordered HTTP parity checks passed. The first read-only
membership scan was interrupted by a service restart; the same guest and
working store were reused without re-copying the seal.

Source `153ecabf5` wrote the sealed 150-reader index hash into its parity
receipt despite checking the 900 packets. The timed gate refused before
any offers. Receipt-only successor `0ac8e8ded` verified the original
saved receipts against the correct index, kept the original refusal, and
ran the only timed offer on this lease. No preflight or timed traffic
was replayed by the receipt repair.

## Custody qualifier

The post-stop check matched all **900 saved client responses** exactly
against their frozen ordered oracles and views; native calibration observed
zero new delivery inserts. The research read-trace spool nevertheless hit
its 96 MiB per-worker byte bound (**39 of 3,600 traces missing**; the busiest
worker had 100,658,908 bytes queued against the 100,663,296-byte cap). The original full evidence
gate refused, and a separate post-stop native query matched **2,776 of
3,600 API metadata inserts**; 824 had no matching successful insert.
The performance and response observations are retained separately from the
failed receipt acceptance. No second burst was offered on this guest.

Stopped private state, native query-log parts and cold tallies were verified
off-host (SHA-256 `e4e39ec80b08263fac3e40a1b23f89466ac7fd8e8774c9247a89cbfe1b29057d`,
`41902de476ff05fd6291014b8d67cd957e2361035a329d3e29854185ae8c8161`,
`edb9f4646808af73d3d0c750a3361e994cd1991b0491ddcb2a560d9d181f8bd6`).
Owned cleanup verified at 09:34 UTC: guest and temporary volume removed,
sealed source retained detached. Estimated compute $4.85 excluding storage,
not an invoice.
