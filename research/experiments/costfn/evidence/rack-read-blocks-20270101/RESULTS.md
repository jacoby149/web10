# Smaller read blocks — 1 January 2027

ClickHouse reads a table in blocks of rows. `documents` and `doc_groups` used 8,192, so
fetching the 50 posts of a Discover page read 2.8 million rows. This tests 256, on the
16-vCPU / 32 GiB research VM with 1,000,000 accounts. [How it was run](../../RACK.md).

Both sides are fresh copies of the same rows, so the only difference is the block size.

| 60-second bursts | 8,192 rows | 256 rows |
|---|---|---|
| Discover it holds | 6/s | **8/s**, not 10/s |
| Feeds it holds | 12.5/s | **15/s**, the highest tried |
| Feeds, Discover, likes and posts together, each second | 7 / 2.1 / 7 / 0.7 | **8 / 2.4 / 8 / 0.8**, the highest tried |
| ClickHouse CPU-seconds, Discover at 6/s | 1.83 | 1.41 |
| ClickHouse CPU-seconds, feed at 10/s | 0.85 | 0.69 |

"Holds" means nothing was open 3 seconds after the minute. A few requests lost their
connection, such as 1 of 900 feeds at 15/s and 1 of 108 Discover loads in a mix with 256 rows. No answer was wrong.

| Typical / p95 | 8,192 rows | 256 rows |
|---|---|---|
| Discover at 6/s | 1.47 / 2.85 s | 0.98 / 1.22 s |
| Discover at 8/s | 12.0 / 37.3 s | 1.64 / 2.25 s |
| Feed at 12.5/s | 1.16 / 2.88 s | 0.58 / 0.78 s |
| Feed at 15/s | 17.8 / 43.0 s | 1.20 / 1.93 s |
| Feed in the mix of 7 | 1.22 / 4.03 s | 0.57 / 0.78 s |
| Like in the mix of 5 | 0.37 / 0.61 s | 0.47 / 0.74 s |

**Likes were about 0.1 s slower in the two lighter mixes** and faster in the two heavier
ones. The cause is not known. Each burst ran once.

## One query at a time

80 real page queries from the load tests, plus three node-ad lookups, three timed runs each:

| CPU-seconds | Live table | 8,192 copy | 1,024 | 256 |
|---|---|---|---|---|
| Discover's 50 posts | 0.46 | 0.36 | 0.17 | 0.15 |
| A feed's posts | 0.107 | 0.102 | 0.068 | 0.065 |
| View counts | 0.123 | 0.125 | 0.096 | 0.094 |
| Node ads | 3.5 | 2.5 | 0.86 | 0.70 |

A fresh copy alone helps, because it has fewer leftovers to read. Answers were the same,
except which 20 node ads come first: all 300 test ads have one timestamp. A lookup index on
document ids helped less and made view counts slower.

256 adds about 30 MB of memory and no meaningful disk.

## Rebuilding a live node

`python -m app.v3.services.table_blocks --apply` on the same node, with 2 feeds, 0.6 Discover
loads, 2 likes and 0.2 posts a second during the first 8 minutes:

- **31 minutes** for 88 million documents and 92 million group links. Each swap took under 1 ms.
- **Every row matched** between the old and new tables afterwards.
- All 1,056 likes and posts were saved. One of 288 Discover loads lost its connection.
- **Feeds were slower while it copied:** 0.98 s typical and 2.7 s p95, from 0.37 and 0.55 s.
  Discover's typical time barely moved (0.86 s).

That load ended before the first swap. Writes during a swap are covered by
`api/tests/table_blocks_clickhouse.py`, with eight people writing through every step.

## Limits

Short bursts with the load generator on the same VM. Not sustained capacity.

[Receipts](receipts.json) for all seven runs: `g256-*`, `c8192-*` and `live-rebuild`.
