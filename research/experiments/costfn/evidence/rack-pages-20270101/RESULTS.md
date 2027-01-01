# People, Groups, profiles and search — 1 January 2027

1,000,000 accounts on the 16-vCPU / 32 GiB research VM. [How it was run](../../RACK.md).
People and popular Groups [never loaded](../rack-discover-20261231/RESULTS.md) here before.

60-second bursts at 4 loads a second. Every load was correct and none was open 3 seconds later:

| Page | Typical | p95 | CPU-seconds a load |
|---|---|---|---|
| People | 0.30 s | 0.38 s | 0.97 |
| Popular Groups | 0.26 s | 0.28 s | 1.78 |
| Someone's profile | 0.35 s | 0.90 s | 1.69 |
| Your own posts | 0.10 s | 0.12 s | 0.57 |
| Followers | 0.08 s | 0.20 s | 0.50 |
| Following | 0.09 s | 0.10 s | 0.38 |
| Search | 0.36 s | 0.85 s | 2.33 |

4 a second was the highest rate tried. The most followed person's profile typically took
0.82 s, one at a time.

## Everything together

Each feed load comes with 0.3 Discover loads, a like, 0.1 posts and 0.8 of the pages above.

| Feeds a second | Open 3 s later | Feed, typical / p95 | Like, typical | CPU threads used |
|---|---|---|---|---|
| 4 | 0 | 0.58 / 0.97 s | 0.59 s | 10.6 of 16 |
| **5** | **0** | 0.82 / 1.15 s | 0.72 s | 13.3 |
| 6 | 195 | 13.6 / 25.8 s | 4.95 s | not useful |
| 7 and 8 | more | not useful | not useful | not useful |

**It holds 5, not 6.** At 5 all 930 requests were correct. At 7 and 8 some profile and search
loads also failed with HTTP 400; the cause is not known.

An earlier mix is discarded: its test users had not let the app write, so the node refused
every like and post.

## Limits

- Short bursts with the load generator on the same VM. Not sustained capacity.
- The page table ran before one later change: a group with no kept count is now counted at once.
- Most profiles in this data set are for followers only, so faces are often refused and quick.

Receipts: [page table](pages.json), [full mix](mixed.json).
