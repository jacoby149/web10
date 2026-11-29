# DAU windowed preparation: identities first, canonical rules second

The operator's 28 November replay admission is for one fresh c-32, $25 compute,
the 24-hour failsafe, and the retained snapshot `255003176`. The recorded
[serving bundle](DAU-SERVING-CONFIGURATION.md), workload, canonical grants and
publication path stay fixed. No production path is changed.

1. Propose at most two pages of distinct full document identities per refill,
   retaining alternative routes and the existing complete chronological sort
   key. The frozen Following query ranks by creation time, not engagement:
   changing to tally order would change the oracle. Tally values are still
   read for the surviving page only.
2. At the API -> ClickHouse boundary, apply the original canonical post
   boundary and attachment, history and visibility predicates to the proposed
   identities. Keep all versions in each retained identity partition. Existing
   credential, app and group permission checks run live; no authority decision
   is cached. Only then cut the page, resolve profile/tallies, and rebind
   survivors to prepare ads/media. Exact full keys are applied inside the
   physical `documents` and `doc_groups` reads, before history ranking.
3. Cache only deterministic SQL shapes and exact compiled inputs, including
   the actual live scope and selected keys. The prior compile timing included
   native resolution; report actual HTTP phases rather than claiming the
   entire timer was pure compilation.

Gate one: one old-versus-new complete HTTP sequence, exact ordered parity and
exact native receipt IDs. Report the rows and logical bytes of each statement;
the baseline must expose all four broad scans and the replacement's four
bounded preparation lookups must each read no more than two million rows in
the comparison (a post-measurement check, not a query limit). Gate two: all 150
distinct reader oracle packets, with independent canonical raw view counts
checked immediately after each response, before the next reader can append
another delivery to a shared post. A clock defect needs an archived original
stop and an exact raw reconstruction before a separately named verification
successor; do not turn the old mismatch into a PASS. Gate three: the unchanged calibration, then the
original writer/read phases only if calibration admits them. Preserve failed
stage receipts and validated preparation. Verify off-host SHA-256 custody
before owned cleanup. Draft v8 only reports what the latest verified receipt
actually establishes.

**Closed:** [29 November receipt](evidence/dau-windowed-preparation-20261129/RESULTS.md).
Single-read physical and all-reader parity gates passed. Calibration failed
on the reader-worker backlog, so the measured writer/read windows did not
run. Verified custody and owned cleanup; original snapshot retained.
