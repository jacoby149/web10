# H01 Pinned-Ad Group-Hide Repair

25.12.2026. Base `af34bee82` (`origin/dev` at workspace checkout) plus this
repair diff. Author & fresh reviewer: `openrouter/google/gemini-helium` (distinct
model family from prior `openrouter/openai/gpt-6.1-sol` proof/policy receipts
#1416 and 4.14.1, though not yet three-dry convergence). Protocol L1 remains OPEN.

## Finding & Approved Rule

Follows the operator-approved rule in
[`../2026-11/h01-pinned-hidden-policy.md`](../2026-11/h01-pinned-hidden-policy.md):

> A hidden attachment cannot authorize pinned-ad delivery. Another current,
> readable, unhidden group attachment can still authorize it.

Previously, `resolve_pinned_ads` (`api/app/v3/services/clickhouse.py`) checked
current document, `doc_groups`, and `group_members` versions, but omitted
`group_hidden_docs`. A creative hidden in its sole readable group still appeared
inline on carriers (same-group or cross-group) and minted fresh verified
synthetic SigV4 capabilities.

## Change Summary

- **`api/app/v3/services/clickhouse.py` (`resolve_pinned_ads`, +11/-3):**
  - Ranks `group_hidden_docs` by `PARTITION BY doc_id, group_id ORDER BY updated_at DESC, deleted DESC` before filtering `hd.rn = 1 AND hd.deleted = 0`, matching `safe_query.py:259-261`, `get_hidden_docs`, and `_board_base_sql`.
  - Excludes hidden `(pg.doc_id, pg.group_id)` pairs inside the correlated readable-attachment subquery (`AND (pg.doc_id, pg.group_id) NOT IN (...)`), scoped with `WHERE doc_id IN ({placeholders})`.
  - Preserves group-scoped curation (D59), service-agnostic creatives (D75), node readability (D41), independent upload ownership (`posted_by or author_key`), and alternate readable unhidden group attachments. No schema, endpoint, or direct-by-ID/node-ad policy changes.
- **`api/tests/test_media_read_url_owner.py` (+32/-14):**
  - Converted the 14 existing `pinned-hidden-*` cases from unconditional delivery evidence to red→green policy-enforcement assertions (7 allowed with SigV4 verification; 7 denied with `"ad" not in doc` and `factory.assert_not_called()`).
  - Added 4 cases: `pinned-hidden-unhidden-tie`, `pinned-hidden-unhidden-tie-reversed` (both insert orders; unhide tombstone `deleted = 1` wins timestamp ties), `pinned-hidden-alternate-hidden` (hidden only in alternate group; allowed via unhidden `creative-group`), and `pinned-hidden-both-hidden` (hidden in both readable groups; denied).
  - Moved `group_hidden_docs` table creation into the shared SQLite/ClickHouse-local setup so `pinned-member-*`, `pinned-link-*`, `node-link-*`, and `node-doc-*` execute against an empty `group_hidden_docs` table.

Total code/test diff: **2 files, 43 insertions / 17 deletions (60 changed lines)**.

## Red → Green Evidence

From `api/`:

1. **Red (tests updated before SQL fix):**
   `uv run pytest tests/test_media_read_url_owner.py -k pinned-hidden -q`
   → **8 failed, 10 passed** (`hidden`, `hidden-group-uploader`,
   `same-group-hidden`, `same-group-hidden-group-uploader`,
   `alternate-revoked`, `alternate-removed`, `crossed-grants`, `both-hidden`
   all failed `assert "ad" not in doc` with signed capabilities minted).
2. **Green (after SQL fix + shared fixture setup):**
   - `uv run pytest tests/test_media_read_url_owner.py -k "pinned-" -q` → **40 passed** (10 `pinned-member-*`, 12 `pinned-link-*`, 18 `pinned-hidden-*`).
   - `uv run pytest tests/test_media_read_url_owner.py -k "node-" -q` → **25 passed**.
   - `uv run pytest tests/test_v3_clickhouse.py tests/test_ads.py tests/test_node_ads.py -q --disable-warnings` → **255 passed**.
   - `uv run pytest --ignore=tests/test_media_read_url_owner.py -q --disable-warnings` → **2,163 passed, 1 skipped, 8 subtests passed**.
   - `uv run ruff check . && uv run ruff format --check .` → **All checks passed; 158 files already formatted**.

## Fresh Design-Intent Review

Separate read-only `openrouter/google/gemini-helium` subagent context
(`ses_d5130a152ffeHQX2bK6tGKAnWh`): **no blocking or non-blocking code defects.**

### DESIGN-INTENT REVIEW

1. **Intent:** Exact enforcement of the operator rule — a hidden attachment cannot authorize pinned-ad delivery; another current, readable, unhidden attachment still can; newer unhide (and tie-winning unhide tombstones) restore eligibility.
2. **Delta:** Minimal single-finding repair (60 changed lines across `clickhouse.py` and `test_media_read_url_owner.py`). No schema, endpoint, direct-by-ID, or node-ad changes.
3. **Conflict:** None with D59 (group-scoped curation, not global secrecy), D75 (service-agnostic creative target), D41 (node-readable storage), or independent upload ownership (`posted_by or author_key`).
4. **Standards:** Matches the house `ORDER BY updated_at DESC, deleted DESC` tombstone-first ranking and tuple `NOT IN` syntax in `safe_query.py:259-261`. No global hide veto or crossed-grant combination introduced.
5. **Intent risk:** ClickHouse-local (`H01_AD_CLICKHOUSE=1`) was not executed in this workspace (`clickhouse/clickhouse-server:24.8` image not cached locally, and AGENTS forbids local ClickHouse/Docker engine runs for this lane). `group_hidden_docs` has PK `(group_id, doc_id)`, so `WHERE doc_id IN (...)` cannot prune by leading PK prefix on large tables. Production `ReplacingMergeTree(updated_at)` / `DateTime64(3)` sub-millisecond hide/unhide/re-hide cycles, doubled carrier readers/contracts, real app-contract/consent gates, direct-by-ID/node-ad policy, and `resolve_pinned_ads`'s pre-existing `documents` tie ordering (`ORDER BY updated_at DESC` without `deleted DESC`) remain separate open debt.

## Status & Remaining Gates

- Local source repair verified on SQLite substitute + full API suite (excluding 102 non-pinned/non-node cases in `test_media_read_url_owner.py`).
- **Still OPEN:** `H01_AD_CLICKHOUSE=1` / production ClickHouse verification, `PROTOCOL-01/H01-AD-AUTHORITY` broader attached-ad audit, live deployment, three-dry convergence review, and Wave 1 protocol L1 closure.
