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

With 4 feeds, 1.2 Discover loads, 4 likes, 0.4 posts and 3 of the pages above each second,
nothing was open after 3 seconds and all 264 likes and posts were saved. Three of 744 requests
lost their connection. A feed typically took 0.58 s and a like 0.59 s. It used about 10.6 of
the 16 CPU threads. **Higher rates were still running when this was written.**

An earlier mix is discarded: its test users had not let the app write, so the node refused
every like and post.

## Limits

- Short bursts with the load generator on the same VM. Not sustained capacity.
- The page table ran before one later change: a group with no kept count is now counted at once.
- Most profiles in this data set are for followers only, so faces are often refused and quick.

[Receipts](pages.json) for the page table.
