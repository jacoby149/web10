# Fast indexes on the rack — 31 December 2026

web10 with [fast indexes](../../../../../knowledge-base/web10-v3/indexes.md) on the
same 16-vCPU / 32 GiB research VM, data and answer checks as the
[feed](../rack-baseline-20261231/RESULTS.md) and
[Discover](../rack-discover-20261231/RESULTS.md) runs without them.
[How it was run](../../RACK.md).

## Before and after, one load at a time

| Screen | Accounts | Before | After | CPU-seconds before | After |
|---|---|---|---|---|---|
| Feed | 10,000 | 1.8 s | 0.33 s | 9.9 | 0.8 |
| Feed | 1,000,000 | never loaded | 0.36 s | – | 1.5 |
| Discover board | 10,000 | 2.0 s | 0.51 s | 19.8 | 2.0 |
| Discover board | 1,000,000 | never loaded | 1.4 s | – | 10.7 |

## Under load, 60-second bursts

| Screen | Accounts | Offered | Loads | Correct | Within the minute | Open 3 s later | Typical | p95 |
|---|---|---|---|---|---|---|---|---|
| Feed | 10,000 | 2/s | 120 | 120 | 120 | 0 | 0.29 s | 0.35 s |
| Feed | 10,000 | 7.5/s | 450 | 450 | 445 | 0 | 0.59 s | 0.79 s |
| Feed | 1,000,000 | 4/s | 240 | 240 | 239 | 0 | 0.44 s | 0.58 s |
| Feed | 1,000,000 | 7.5/s | 450 | 449 | 445 | 0 | 0.60 s | 1.5 s |
| Discover | 10,000 | 4/s | 240 | 240 | 237 | 0 | 0.64 s | 0.87 s |
| Discover | 1,000,000 | 1/s | 60 | 60 | 59 | 0 | 1.8 s | 2.2 s |
| Discover | 1,000,000 | 2/s | 120 | 60 | 44 | 34 | not useful | not useful |

The feed holds 7.5/s at both sizes. One feed failed with a dropped connection; the
cause was not found. Discover at a million accounts keeps up at 1/s and not at 2/s.

Like and comment counts on the Discover board were right on every correct load.
Before, all 50 posts were wrong.

## What a write costs

One million accounts. 50 writes per case, with the total checked after writing and
again after deleting. Every total was exact.

| Write | At once | Saving it | Added by indexes | Added, p95 |
|---|---|---|---|---|
| Post | 1 | 125 ms | 127 ms | 172 ms |
| Like, post with 14 likes | 1 | 124 ms | 98 ms | 180 ms |
| Like, post with 23,514 likes | 1 | 123 ms | 105 ms | 168 ms |
| Like, post with 14 likes | 8 | 389 ms | 174 ms | 363 ms |
| Like, post with 23,514 likes | 8 | 368 ms | 207 ms | 391 ms |

At 10,000 accounts the same cases added 100 to 181 ms, also with exact totals.

A person waits for both parts, so a write takes about twice as long as before.

## What it costs to have

At a million accounts the first build took 86 minutes. The index tables use 13.5 GiB,
against 6.5 GiB for the documents and group links they describe.

## Found while measuring

The first million-account run answered correctly but cost 4.7 CPU-seconds per feed
and 15.7 per board ([receipt](summary-1m-first-build.json)). Two causes were fixed
before the runs above:

- The node-ad list was rebuilt from the original tables on every load. It is now
  held until the index shows that one of those ads changed, for 30 seconds at most.
- `prepare.documents` looked for posts among reactions and comments too, and matched
  every author with every document. It now stops when all are found and sends pairs.

## What still grows

At a million accounts, two steps make up about 8 of a board's 10.7 CPU-seconds:

- **Views (4.1):** every delivery event of the 50 posts is counted, 13.6 million rows.
- **Ranking (3.9):** the formula scores every post on the board.

## Limits

- One run per rate, short bursts, load generator on the same VM. Not sustained capacity.
- Nothing was written during the read bursts, and the write test ran on its own.
- People and Groups were not run again.
- In this data every like and comment is in one group. One attached to several groups
  the reader can see is counted once per group, with indexes and without.
- Node ads: the data has 300, many more than a real node.

Receipts: feed [1,000,000](summary-1m-feed.json), [10,000](summary-10k-feed.json);
Discover [1,000,000](summary-1m-discover.json), [10,000](summary-10k-discover.json);
writes [1,000,000](writes-1m.json), [10,000](writes-10k.json).
