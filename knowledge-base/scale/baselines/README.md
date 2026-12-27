# Baselines

G01 receipts. One directory per baseline run:

```
baselines/<YYYYMMDD>-<shortsha>/
  RECEIPT.md          — human summary: what ran, what it proved, what it
                        does not prove (the "does_not_prove" list, verbatim
                        from the JSON)
  receipt.json        — the machine receipt (schema in ../harness/README.md)
  responses/          — exact response payloads (referenced by SHA-256)
  query-log/          — the bounded system.query_log pull, raw
```

Rules:

- A baseline is a **verified short-burst result, never a capacity claim**.
- Receipts are **append-only**: a new run is a new directory; old receipts are
  preserved and cited, not rewritten.
- Every treatment receipt (in `../receipts/`) names the baseline directory it
  was compared against. A comparison without a baseline is not a result.
- The first baseline (G01) sets the repeatable shape: pinned revision,
  surface set, burst offer. Later baselines (post-treatment re-measurements)
  repeat that shape verbatim on the new pinned revision.
