# First feed tests on the rack — 31 December 2026

Ordinary web10 on the 16-vCPU / 32 GiB research VM, 4 API workers, ClickHouse
26.10.4.207. [How it was run](../../RACK.md).

## 10,000 accounts

882,300 documents and 16 million view events. Every successful load matched the
independent answers. Bursts lasted 60 seconds and used each reader once.

| Offered | Loads | Correct | Correct within the minute | Open 3 s later | Typical time | p95 |
|---|---|---|---|---|---|---|
| One at a time | 10 | 10 | 10 | 0 | 1.8 s | 1.9 s |
| 0.5/s | 30 | 30 | 30 | 0 | 1.7 s | 1.9 s |
| 1/s | 60 | 60 | 58 | 0 | 2.1 s | 2.2 s |
| 2/s | 120 | 120 | 80 | 33 | 14.5 s | 20.9 s |
| 7.5/s | 450 | 18 | 1 | 43 | not useful | not useful |

At 1/s the two loads outside the minute had started in its last two seconds.
The VM kept up at 1/s and fell behind at 2/s, with 15.4 of 16 CPUs busy.

At 7.5/s, 432 loads failed: 357 with HTTP 400, 73 with 500 and 2 with 403.
ClickHouse reported its 14 GiB memory limit (241) and web10's 10-second query
limit (159). The two 403s went to readers who do have access.

## 1,000,000 accounts

88.2 million documents and 1.6 billion view events. **No feed load completed**,
even one at a time.

| Offered | Loads | Correct | Failures |
|---|---|---|---|
| One at a time | 10 | 0 | 10 × 400 |
| 0.5/s | 30 | 0 | 30 × 400 |
| 7.5/s | 450 | 0 | 420 × 400, 30 × 500 |

One at a time, all ten page queries reached the 10-second limit. Each had read
about 170 million rows (15 GB) and used about 63 CPU-seconds.

`/v3/groups/list` also failed, with HTTP 500 at the memory limit. The feed runs
used the stored group lists instead, so this did not affect them.

## Where the time goes

At 10,000 accounts, one feed costs about 10 CPU-seconds and reads 1.8 GB. Nearly
all of it is ClickHouse; the API uses about 0.35 CPU-seconds.

| Step | Rows read | CPU-seconds |
|---|---|---|
| Page query | 9.0 million | 2.9 |
| Two follow-up count queries and the node-ad lookup | 1.8 million each | 1.3 to 1.9 each |
| Views | 1.7 million | 0.5 |

The whole database has 882,300 documents and 922,600 group links, so the page
query reads the equivalent of both tables about five times. The cost grows with
the size of the node, not with the 20 people a reader follows.

`get_user_groups` has the same shape. It ranks every membership on the node and
filters to one person afterwards.

## Limits

- One run per rate, short bursts, load generator on the same VM.
- Not comparable with the cloud results, which used other hardware, prepared
  tables and research query paths.
- Synthetic data. The 10,000-account set has 88 documents per account.
- 32 vCPU / 64 GiB was not run. More hardware does not address a query that
  fails alone on an idle machine.

## Attempts that did not count

- The first restore stopped because expired view events were deleted on import.
- One 10,000-account run stopped one reader short of its schedule.
- Two million-account runs stopped in setup: the group-list failure above, then
  a check query that was too long. Before stopping, the second one gave the same
  0 of 10 and 0 of 30.

Receipts: [10,000](summary-10k.json), [1,000,000](summary-1m.json), and the two
restores. Per-load records are on the VM in `~/runs`.
