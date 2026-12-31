# First Discover tests on the rack — 31 December 2026

Ordinary web10 on the 16-vCPU / 32 GiB research VM, 4 API workers, ClickHouse
26.10.4.207, signed-in readers. [How it was run](../../RACK.md).
[Feed results](../rack-baseline-20261231/RESULTS.md) use the same two data sets.

## 10,000 accounts

"First paint" is the request that fills the screen. "Whole load" adds the
follow-ups the app sends next. Every page that loaded had the right items in the
right order.

| Screen, one at a time | First paint | Whole load | CPU-seconds per load |
|---|---|---|---|
| Posts, Balanced (the default) | 0.67 s | 2.0 s | 19.8 |
| Posts, Newest | 0.55 s | 1.9 s | 19.5 |
| People, Popular | 1.5 s | 1.7 s | 4.7 |
| People, Newest | 1.4 s | 1.8 s | 4.6 |
| Groups, Popular | 0.18 s | 0.18 s | 1.1 |
| Groups, Newest | 0.05 s | 0.05 s | 0.1 |

One feed costs about 9.9 CPU-seconds on the same node.

| 60-second burst | Loads | Correct | Correct within the minute | Open 3 s later | Typical whole load |
|---|---|---|---|---|---|
| Posts, Balanced, 1/s | 60 | 58 | 39 | 20 | 17.7 s |
| Posts, Balanced, 2/s | 120 | 20 | 11 | 49 | not useful |
| People, Popular, 1/s | 60 | 60 | 59 | 0 | 1.9 s |
| People, Popular, 2/s | 120 | 120 | 113 | 0 | 3.5 s |
| Groups, Popular, 1/s | 60 | 60 | 60 | 0 | 0.2 s |
| Groups, Popular, 2/s | 120 | 120 | 120 | 0 | 0.2 s |

The post board falls behind at 1/s. At 2/s, 56 of 120 loads never painted.

## 1,000,000 accounts, one at a time

A screen was stopped after three failed loads in a row.

| Screen | Result |
|---|---|
| Posts, Balanced | 0 of 3: one out of memory, two past 60 s |
| Posts, Newest | 0 of 3: two out of memory, one past 60 s |
| People, Popular and Newest | 0 of 3 each: past 60 s |
| Groups, Popular | 0 of 3: out of memory |
| Groups, Newest | 10 of 10 in 0.4 s, and 30 of 30 at 0.5/s |

## Wrong counts on the default board

At 10,000 accounts, the 50 posts on the Balanced board had 261,896 likes and
79,766 comments. The app would show **0 likes** and 841 comments. All 50 were
wrong.

`DiscoverScreen` counts from the latest 2,000 likes and 2,000 comments on the
whole board. Here 2,000 likes covered about 20 hours, and none were on these
posts. A direct database query gave the same numbers. The ranking itself uses
the full counts and was correct. This is an existing app bug that grows with
activity, separate from speed.

## Where a board load's time goes (10,000 accounts)

| Step | Queries per load | CPU-seconds |
|---|---|---|
| Node-ad lookup, reading every document each time | 4 | 7.5 |
| Latest likes, latest comments, own posts | 3 | 6.2 |
| The ranked page | 1 | 2.4 |
| Views | 1 | 1.2 |
| Reposts | 1 | 1.0 |

The node-ad lookup runs for every read, including the like and comment lists
that never show an ad.

People loads every account into the API, then checks access in batches. At a
million accounts that is about 2,800 small queries per load.

Board reads have no server time limit. One kept running for 83 seconds, after
its reader had given up, until the test stopped it.

## Limits

- One run per rate, short bursts, load generator on the same VM.
- People is a **best case**. Profiles in this data are followers-only, so each
  reader sees about 21 people. Real public profiles add work. Some face lookups
  were denied for the same reason and are counted separately.
- Groups is a **heavier case** than normal. Every account's followers group is
  listed, and real nodes list only groups that opt in. Group pictures are left out.
- Not covered: Shorts, Video, Music, search, scrolling past page one, signed-out
  visitors, and several servers mixed together.

Receipts: [10,000 under load](summary-10k-load.json),
[10,000 single](summary-10k-single.json), [1,000,000](summary-1m.json).
