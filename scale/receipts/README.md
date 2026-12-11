# Receipts

One directory per completed program task (one change + one comparison):

```
receipts/<task-id>-<YYYYMMDD>/
  RECEIPT.md          — the comparison: what changed (diff scope), the
                        baseline directory it was compared against, the
                        before/after numbers (wall, CPU, db calls,
                        rows/bytes, request counts at 1/10/100), the
                        exactness gate results (parity incl.
                        denied/missing/deleted/changed cases), and what the
                        receipt does NOT prove
  comparison.json     — machine-comparable before/after (same fields as the
                        baseline receipt, side by side)
  responses/          — exact response payloads for the compared requests
```

Rules:

- **A task is not done without its receipt.** The lane tick in
  `knowledge-base/strategy/parallel-execution.md` and the CHANGELOG line both
  name the receipt directory.
- Receipts are **append-only**: preserved, cited, never rewritten. A
  re-measurement is a new directory.
- Exactness before timing: no receipt reports speedup before its parity
  gate results are recorded in the same directory.
- Permission-touching tasks (G03, G09, G11 where they touch readable-set
  semantics) carry the security-method negative controls in
  `RECEIPT.md`, and the ≤500-line API→ClickHouse PRs are listed by number.
