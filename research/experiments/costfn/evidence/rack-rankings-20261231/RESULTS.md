# Discover on rankings — 31 December 2026

Discover's board read from [lists kept sorted](../../../../../knowledge-base/web10-v3/rankings.md)
for every knob position, on the 16-vCPU / 32 GiB research VM with 1,000,000 accounts.
[Before](../rack-indexed-20261231/RESULTS.md), the node scored every post on each load.
[How it was run](../../RACK.md).

| | Before | After |
|---|---|---|
| Whole load, one at a time | 1.4 s | 0.58 s |
| CPU-seconds per load | 10.7 | 2.6 |
| Of which ranking | 3.9 | 0.1 |
| Rate it holds | 1/s | 4/s |

| 60-second burst | Loads | Correct | Within the minute | Open 3 s later | Typical | p95 |
|---|---|---|---|---|---|---|
| 1/s | 60 | 60 | 60 | 0 | 0.53 s | 0.61 s |
| 4/s | 240 | 240 | 238 | 0 | 0.69 s | 1.2 s |
| 7.5/s | 450 | 446 | 247 | 196 | not useful | not useful |

Every correct load matched an order worked out from the original tables with real ages.
Four loads at 7.5/s failed with a dropped connection. The CPU figure is from the 1/s burst.

The new board also shows different posts, so not all of the saving is the lists. Views
fell from 4.1 to 0.6 CPU-seconds because newer posts have fewer view events to count.

## What it costs

127 lists of 4,000,000 posts: 508 million rows, 12.9 GiB, built in 10 minutes.

| | Time |
|---|---|
| Added to a like, for the person waiting | 97 to 117 ms, as before rankings |
| Ranking 1 changed post again, in the background | 0.4 s |
| Ranking 200 changed posts again | 1.1 s |
| A pass with nothing changed, every few seconds | 0.2 to 0.35 s |

At 10,000 accounts with 704 lists, from the largest mixer allowed (1,024 settings, 577
different) and Social's, ranking 200 posts again took 2.3 s.

Right after the build ClickHouse was still merging the lists. Loads then took 0.73 s and
4.8 CPU-seconds ([receipt](summary-1m-while-merging.json)).

## Old and new Balanced are different pages

The formula changed, so the page does. On this data the two top 50s share 22 posts.

| Top 50 | Typical likes | Typical comments | Age range |
|---|---|---|---|
| Old | 12,144 | 3,746 | over 300 days |
| New | 4,114 | 1,252 | under 3 hours |

The old formula stops counting age after 3 days, so large old posts stay. The new one keeps
counting, at the same speed as the old one's first 3 days. A lower Freshness step keeps
older posts longer. This is made-up data where new posts get thousands of likes at once.

## What is left in a load

Views 0.6, fetching the 50 posts 0.45, node ads 0.1 to 0.15, like and comment totals 0.2.

## Limits

- One run per rate, short bursts, load generator on the same VM. Not sustained capacity.
- Nobody was writing during the read bursts.
- 1,024 settings were not tried at a million accounts.

Receipts: [reads](summary-1m-discover.json), writes [1,000,000](writes-1m.json),
[10,000 with 704 lists](writes-10k-704-lists.json).
