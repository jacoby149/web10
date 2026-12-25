# Surface contract: Feed (Following)

**Product definition.** The reader's Following feed: a page of posts from the
groups the reader can read, ranked by the power-mean dial (or chronological
for the Newest preset), keyset-cursor paged, with per-post engagement
counts, the author's face, and media prepared.

**Owner lane:** `research-gains` (G03, G04, G05, G06). This contract is the
acceptance reference for those tasks on this surface. The feed was the
surface the research campaign measured — its receipts live in
`research/experiments/costfn/evidence/` and are cited, not rerun.

## What it reads today (source-verified, 11 December 2026)

- **The feed query** — `readFeedPage` → `w.query(buildFeedQuery(...))`
  (`marketing/web10-social/src/data/feed.ts:508`). One query per page that
  `LEFT JOIN`s **three whole-table aggregations** into the ranked page:
  - `FROM reactions WHERE ref_value != '' GROUP BY ref_value` (like/dislike
    counts),
  - `FROM posts WHERE …repost_of… != '' GROUP BY repost_of` (repost counts),
  - `FROM comments WHERE JSONExtractString(body,'post_id') != '' GROUP BY
    post_id` (comment counts),
  - plus a profile `QUALIFY` window for the author's latest profile body.
  The in-query joins are scoped to the feed groups, but reaction/comment
  data is written to the **discover group** — so they undercount, which is
  why the next read exists.
- **The exact engagement read** — `readFeedEngagementCounts`
  (feed.ts:656), issued per page: a second exact aggregation over the
  page's post IDs across `[…feedGroups, discover]`. **The feed pays
  engagement aggregation twice per page**, and both passes grow with the
  node's total engagement, not the page.
- **The node prepare pass** — `query.py` `_prepare_rows` / `_prepare_face`
  resolves face metadata **per row** (B03) and media metadata **per
  document** (B02), so N media-bearing posts can drive up to 3N metadata
  SELECTs (B02) and N face SELECTs (B03).
- **Delivery dedupe** — `log_content_deliveries` (clickhouse.py:4775): one
  dedupe SELECT + at most one multi-row INSERT. Already correct; do not
  rewrite.

## Cost structure (what grows with what)

| Quantity | Grows with |
|---|---|
| In-query engagement joins | total node engagement (three whole-table GROUP BYs) × every page |
| Exact engagement read | the page's post count (bounded, but a second full aggregation pass) |
| Prepare pass | page size × distinct media/face refs (N+1 until B02/B03 land) |
| Readable-set resolution | the reader's K (batched by default since 4.16.3 — rollout OPEN) |

## The program's treatments (strategy queue IDs)

- **G03 — engagement counts from the tally.** The in-query whole-table joins
  and the per-page exact read both become lookups into the maintained tally
  satellite (shared with the Discover surface; one seam, two consumers).
- **G04 — prepare-path batching.** B02a/B02b owner-scoped media-metadata
  batching; B03a/B03b face-prepare dedupe; C09 Following-aggregate
  consolidation. Each is its own claim/PR from the batching queue.
- **G05 — windowed preparation on the node prepare pass.** Only if G01 shows
  the prepare pass scanning a broad candidate universe: identities first,
  canonical rules second (the research ordering), exact ordered parity.
- **G06 — shared query forms: measure reuse before infrastructure.**
  Generic-form vs reader-specific hit/miss on real first-use + repeat
  traffic; compiler CPU first. No Valkey, no Rust, until measured.

## Acceptance bar

- **Exactness first:** likes/dislikes/reposts/comments identical to the
  pre-change exact read at 1/10/100 pages, including denied/private/deleted
  and changed-mid-read cases; ranking order unchanged (the dial reads the
  same counter values).
- **Budgets pinned per page:** the feed issues a bounded number of
  engagement lookups and prepare SELECTs independent of total node
  engagement; statement rows/bytes recorded against the G01 baseline.
- **No permission widening:** readable-set semantics, I3 scoping and
  delivery accounting unchanged; negative controls in the receipt.
- Receipt: `scale/receipts/g0X-<YYYYMMDD>/RECEIPT.md` per treatment, plus
  the baseline directory it was compared against.
