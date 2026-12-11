# The baseline harness (spec)

**Status: specified, not built.** The first implementation task of the
program (part of G01). Build it small: it exists to make the baseline
**repeatable**, not to re-create the research campaign.

## What it is

A small client that speaks **ordinary Social requests** against a
**disposable node** (a pinned production revision running on the operator's
rack) and records a receipt. It is a *client of the node*: no node code, no
research flags, no oracle, no native receipt plumbing, no fixture store, no
synthetic dataset restore. If a change requires touching `api/` to measure,
that is a different task and gets its own admission.

## What it must NOT be

- Not the costfn harness. No frozen store, no DAU contract, no 150/900-reader
  shell, no Parquet, no droplets.
- Not a load generator beyond its declared burst (below).
- Not a benchmark that claims capacity. It produces **receipts**: verified
  short-burst results, each stating what it does not prove.

## The run shape

1. **Pinned revision.** The node runs an explicit `web10` commit (recorded in
   the receipt). The harness records ClickHouse/MinIO/API versions from the
   node's own status endpoint — no assumed versions.
2. **A disposable node** with real, node-appropriate data (a production
   snapshot or the operator's staging data — the data source is a G01
   decision, recorded in the receipt; never synthetic data generated for the
   baseline).
3. **One page per surface, in order** (the G01 primary subjects):
   - Discover board: chronological page (limit 50), then one ranked dial read
     (a tuned preset) at offset 0 and one at a deep offset;
   - People: the directory page (all, with mutuals), the following list, the
     followers list;
   - Feed: one Following feed page.
4. **A short repeatable burst:** a fixed, named offer (e.g. M ordinary feed
   reads over T seconds, readers and requests listed in the receipt). The
   exact M/T is set at G01 run time and pinned in the receipt so the next
   baseline can repeat it verbatim.
5. **Per request, the receipt records:**
   - client-side wall time (first byte and full body, separately);
   - the exact response (stored, plus a SHA-256 for parity across runs);
   - server-side stage breakdown, from the node's own logs only: the
     off-loop request metadata (already merged, 6.37.9) plus a bounded,
     read-only pull of ClickHouse `system.query_log` for the requests'
     query IDs — rows, logical bytes, and duration **per statement**;
   - database call count per request (from the same query-log pull);
   - worker CPU sample for the API process during the burst (host-level,
     recorded, not inferred).
6. **Parity across runs:** two runs of the identical shape on the identical
   pinned revision must return SHA-256-identical responses for the read
   requests (delivery-impression writes are the one expected exception and
   are called out in the receipt). A run that fails parity is a bad run; it
   is preserved and not averaged away.

## The receipt schema (JSON, one file per run)

```json
{
  "receipt_id": "g01-baseline-20270115-<shortsha>",
  "task": "G01",
  "pinned_revision": "<web10 commit>",
  "node_profile": {
    "machine": "<model/cpus/ram/disk, as the operator records it>",
    "clickhouse_version": "<from node status>",
    "minio_version": "<from node status>",
    "api_process_layout": "<workers/threads as configured>"
  },
  "data_source": "<production snapshot id / staging / …, + size facts>",
  "surfaces": {
    "discover_chronological": { "wall_ms": 0, "first_byte_ms": 0,
      "statements": [ {"rows": 0, "logical_bytes": 0, "duration_ms": 0} ],
      "db_calls": 0, "response_sha256": "…", "response_path": "…" },
    "…": "… one entry per surface read …"
  },
  "burst": { "offer": "<M reads over T seconds, named>",
    "completed_in_window": 0, "outstanding_at_cutoff": 0,
    "api_cpu_sample": "…", "per_request": [ "…" ] },
  "parity": { "repeat_run_receipt": "…", "sha_matches": true },
  "does_not_prove": [ "sustained capacity", "production rollout", "…" ]
}
```

## Ownership

- `harness/` (this spec + the implementation) is owned by the program; it
  lives outside `api/`, `marketing/`, `ui/`, `sdk/` so it can never be
  merged into a product surface.
- The implementation is ordinary reviewed code: small, typed, tested against
  a local compose node for sanity (local numbers are **not** claimed — the
  rack receipt is the number).
- Each baseline run writes to `../baselines/<YYYYMMDD>-<shortsha>/`; each
  task comparison writes to `../receipts/<task-id>-<YYYYMMDD>/`.
