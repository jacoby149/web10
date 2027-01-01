# Discover on rankings — 31 December 2026

Discover's board read from [lists kept sorted](../../../../../knowledge-base/web10-v3/rankings.md)
for every knob position, with view counts read from kept totals. 16-vCPU / 32 GiB research
VM, 1,000,000 accounts. [Before](../rack-indexed-20261231/RESULTS.md), the node scored every
post and counted every view event on each load. [How it was run](../../RACK.md).

**The board shows the same order as before.** Every correct load matched an order worked
out from the original tables with real ages.

| | Before | After |
|---|---|---|
| Whole load, one at a time | 1.4 s | 0.73 to 0.77 s |
| CPU-seconds per load, at 1/s | 10.7 | 2.1 to 2.5 |
| Rate it holds | 1/s | 6/s, not 8/s |

| 60-second burst | Loads | Correct | Within the minute | Open 3 s later | Typical | p95 |
|---|---|---|---|---|---|---|
| 1/s | 60 | 60 | 60 | 0 | 0.70 to 0.74 s | 0.84 to 1.1 s |
| 4/s | 240 | 240 | 237 | 0 | 0.82 to 0.87 s | 1.2 to 1.6 s |
| 6/s | 360 | 360 | 353 | 0 | 1.3 to 1.4 s | 2.2 s |
| 8/s | 480 | 476 | 252 | 224 | not useful | not useful |

Ranges cover repeat runs: three at 4/s, two at 1/s and 6/s, one at 8/s, where four loads
failed with a dropped connection. Feeds held 7.5/s (450 of 450 correct, 0.43 s typical).

## Reading while people like and post

All through the real API at once. Every page was checked, and every write was deleted after.

| Each second | Feed | Discover | Like | Post |
|---|---|---|---|---|
| 2 feeds, 0.6 Discover, 2 likes, 0.2 posts | 0.37 s | 0.83 s | 0.29 s | 0.24 s |
| 3, 0.9, 3, 0.3 | 0.38 s | 0.79 s | 0.29 s | 0.25 s |
| 4, 1.2, 4, 0.4 | 0.44 s | 0.89 s | 0.34 s | 0.29 s |
| 5, 1.5, 5, 0.5 | 0.47 s | 0.95 s | 0.57 s | 0.37 s |

Times are typical. All 2,016 requests were correct and none was open 3 seconds later.
No higher mix was tried. Likes alone took 0.26 s at 5/s and 0.73 s at 40/s, where one of
2,400 lost its connection.

An earlier run of this test was refused every write: the data set's people only let the
app read. The test's writers now approve writing first.

## Why views needed totals

The same order brings back large old posts, which have many more view events. With lists
but no view totals, a load took 1.1 s and 6.8 CPU-seconds, 4.4 of them counting views. At
4/s ClickHouse ran out of memory and 25 of 240 loads were correct. No answer was wrong; the
rest failed or timed out ([receipt](summary-1m-discover-same-order.json)).

Totals keep the number of deliveries and a summary of distinct readers for each document.
Reach is exact for small documents and within about 1% for large ones.

## What it costs

| | Disk | First build |
|---|---|---|
| 164 lists of 4,000,000 posts, 656 million rows | 16.6 GiB | 16 minutes |
| View totals over 1.6 billion events | 1.3 GiB | 200 seconds |

Measured on the first version, with 127 lists and another formula:

| | Time |
|---|---|
| Added to a like, for the person waiting | 97 to 117 ms, as before rankings |
| Ranking 1 changed post again, in the background | 0.4 s |
| Ranking 200 changed posts again | 1.1 s |
| A pass with nothing changed, every few seconds | 0.2 to 0.35 s |

At 10,000 accounts with 704 lists, ranking 200 posts again took 2.3 s.

Right after a build ClickHouse is still merging the lists, and loads are slower
([receipt](summary-1m-while-merging.json)).

## The first version, not kept

It used one list and never stopped counting age. A load took 0.58 s and it held 4/s, but
the page changed: old and new top 50s shared 22 posts
([receipt](summary-1m-discover.json)). The operator chose the old order.

## Limits

- Short bursts, with the load generator on the same VM. Not sustained capacity.
- Only the Balanced knobs were load tested. Eight settings were checked for order.
- 1,024 settings were not tried at a million accounts.

Receipts: [reads](summary-1m-discover-view-totals.json), repeats
[a](summary-1m-discover-view-totals-repeat-a.json) and
[b](summary-1m-discover-view-totals-repeat-b.json),
[feeds](summary-1m-feed-view-totals.json), [reads with writes](mixed-1m.json),
[likes](likes-1m.json), index writes [1,000,000](writes-1m.json) and
[10,000 with 704 lists](writes-10k-704-lists.json).
