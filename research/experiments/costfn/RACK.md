# Feed tests on the rack

How to load-test ordinary web10 on the research VM (VM 104, `web10-research`).
It sends the real Social feed: the page query, then reactions, comments and
views together. The API is the normal production command with 4 workers.

The DigitalOcean scripts are unchanged. They record how past results were
produced, and they still refuse to run anywhere else. Rack runs do not use them.

## What is different from the cloud harness

| Part | On the rack |
|---|---|
| Host check | `rack_host.py` accepts only this VM, at a known size (`16x32` or `32x64`) |
| Memory limits | API / ClickHouse container / ClickHouse server: 8 / 18 / 14 GiB, or 14 / 40 / 32 GiB |
| ClickHouse | 26.10.4.207, the version web10 runs |
| web10 | Ordinary code. No tally, fanout, Valkey or Rust treatment |
| Answers | Every load is compared with separate SQL over the stored tables |
| Readers | Each is used once, so no result comes from a repeat visit |

Event expiry is turned off in the restored copy. The dataset's dates are fixed,
and its oldest view events passed web10's one-year limit in late December 2026.
Without this the import loses rows and its count check fails.

The old direct-tally arm is **not** ported. Its prepared tables were deleted on
11 December 2026, and web10 has no such query path. A new design should be
measured against the results here first.

## Run it

On the VM, with a Python environment that has `realism-requirements.txt`,
`bcrypt` and `sqlglot`:

```sh
# 1. Restore (refuses to touch an existing project)
python restore_realism.py DATASET --validation VALIDATION.json \
  --expected-id ID --validation-sha256 SHA256 \
  --project web10-costfn-frozen-rack-10k --port 6101 --receipt restore.json --rack

# 2. Loads one at a time, then one 60-second burst per rate
python rack_feed.py DATASET --receipt restore.json --out results-1 \
  --serial 10 --rates 0.5 1 2 7.5
```

Run long jobs detached (`setsid nohup`), so a dropped SSH session cannot end
them. Stop one project before starting another; the limits assume one stack.
For `32x64`, resize the VM first and pass `--profile 32x64`.

Datasets: the million-account set is in our MinIO
([receipt](evidence/realism-1m-minio-publication-20261113.json)). A smaller one
takes under a minute: `realism_dataset.py OUT --accounts 10000 --readers 1000`,
then `realism_validate.py` with `REALISM_CLICKHOUSE_DOCKER=1`.

Discover uses the same restores. It loads the post board, People and Groups one
at a time, then in bursts for any screen that worked:

```sh
python rack_discover.py DATASET --receipt restore.json --out discover-1 --rates 1 2
```

`rack_indexed.py` sends the same two screens through
[fast indexes](../../../knowledge-base/web10-v3/indexes.md). Its requests are recorded
from the real app by `marketing/web10-social/src/__tests__/data/indexedWire.test.ts`.
The restore must run a node with indexes until `index_state` says `ready`, with
Social's indexes declared:

```sh
python rack_indexed.py DATASET --receipt restore.json --out indexed-1 --rates 1 2 7.5
```

`rack_mixed.py` sends feeds, Discover, likes and posts at the same time. Its writers first let
the app write, and every write is deleted:

```sh
python rack_mixed.py DATASET --receipt restore.json --out mixed.json --feeds 2 3 4 5
```

`rack_writes.py` times what the indexes add to a write. It deletes
what it wrote. Stop the API first, then pipe the script into Python in a container of the
API's image, on the same network and with its `CLICKHOUSE_*` and `PROVIDER` settings.

`rack_pages.py` loads People, Groups, profiles, follower lists and search. `--mixed` runs
everything at once:

```sh
python rack_pages.py DATASET --receipt restore.json --out pages.json \
  --kinds people groups profile own followers following search --rates 2 4 --biggest
```

## Reading the results

- `correct_in_window`: correct feeds finished before the burst ended.
- `unfinished_at_drain_check`: loads still open 3 seconds later. Zero is the
  pass line used by the earlier tests.
- `queries`: what ClickHouse did, by query shape. It holds no SQL or content.
- A timeout or error is counted as a failed load. The run continues.

These are short bursts with the load generator on the same VM. They do not show
sustained capacity, and they are not comparable with the cloud numbers.

## Results

- [Feed, 31 December 2026](evidence/rack-baseline-20261231/RESULTS.md)
- [Discover, 31 December 2026](evidence/rack-discover-20261231/RESULTS.md)
- [Both with fast indexes, 31 December 2026](evidence/rack-indexed-20261231/RESULTS.md)
- [Discover on rankings, 31 December 2026](evidence/rack-rankings-20261231/RESULTS.md)
- [Smaller read blocks, 1 January 2027](evidence/rack-read-blocks-20270101/RESULTS.md)
- [People, Groups, profiles and search, 1 January 2027](evidence/rack-pages-20270101/RESULTS.md)
- [Permissions and indexes on replicated servers, 1 January 2027](evidence/rack-replicas-20270101/RESULTS.md)
- [Discover page sizes and daily users, 1 January 2027](DAU-MODEL.md)
