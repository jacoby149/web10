# Surface contract: Discover

**Product definition.** The board where creators are found: node-wide posts
in the discover group, browsed chronological (the default preset) or ranked
by the power-mean dial (the D36 knobs: recency / likes / comments / half-life
/ character). The Watch screen and the Shorts lens read the same board with
filters. Global search re-reads it per category.

**Owner lane:** `research-gains` (G03, G09, G12). This contract is the
acceptance reference for those tasks on this surface.

## What it reads today (source-verified, 11 December 2026)

1. **The board read** — `readDiscoverFeed` (`marketing/web10-social/src/data/feed.ts:32`)
   → `w.read('posts', { groups: [discover], limit, offset, sort?, tags?, surface? })`
   → node `read_documents_in_groups` (`api/app/v3/services/clickhouse.py:3061`).
   - *Chronological:* plain board base + `LIMIT/OFFSET`. Cost grows with
     offset, not with node size.
   - *Ranked (dial):* the board query at `clickhouse.py:2989` joins **two
     whole-collection GROUP BY scans** —
     `reactions` and `comments`, each inside a whole-collection
     `QUALIFY row_number() OVER (PARTITION BY doc_id, author_key …)` dedup
     window — ranks the **entire board**, then `LIMIT/OFFSET`. Cost grows
     with *total node engagement* per page read, and the whole board is
     re-ranked on every dial change. The docstring records the explicit
     choice: "no per-row subquery, **no maintained counter table**
     (option B)".
   - *Delivery impressions (D86):* every returned post logs a delivery
     (`log_content_deliveries`, `clickhouse.py:4775`) — one SELECT + at most
     one multi-row INSERT (already batched; do not rewrite).
2. **The screen's engagement enrichment** — `enrichBoard`
   (`marketing/web10-social/src/components/Discover/DiscoverScreen.tsx:616`),
   **per page**:
   - `w.read('reactions', { groups: [discover], limit: 500 })` — 500 full
     reaction documents, counted **client-side**;
   - `w.read('comments', { groups: [discover], limit: 500 })` — same;
   - `readRepostCounts(pageIds, [discover])`, `readMyRepostedIds()`,
     `readViewCounts(pageIds, [discover])`;
   - the capped reads mean counts are **approximate beyond 500** engagement
     documents in the group.
3. **Faces** — `resolvePostAuthors` (group authors, one batched
   `GROUP_FACE_SQL` query) + `resolveDiscoverProfiles` (one batched
   face query). Already batched.
4. **Global search** — Video and Posts both call
   `readDiscoverFeed(null, 50)` (`data/search.ts:100-120`, C05): the same
   board pool read twice.

## Cost structure (what grows with what)

| Quantity | Grows with |
|---|---|
| Ranked board read | total node engagement (two whole-collection scans) × every dial change × every page |
| Board read offset | offset rows re-scored and discarded |
| Screen enrichment | 1,000 engagement docs per page, fixed, capped at 500 each |
| Faces | distinct authors (batched — bounded) |
| Impressions | page size (already one multi-row insert) |

## The program's treatments (strategy queue IDs)

- **G03 — rank and count from the tally.** The two whole-collection scans
  become lookups into the maintained tally satellite (the docstring's
  "maintained counter table", done the D114 way: generic schema, app-named
  recipes, node-enforced reader access + scope completeness). The screen's
  capped 500+500 document reads, repost counts, own-repost fill and view
  counts become exact I3-scoped lookups on the same seam.
- **G09 — a better way to read the board.** One at a time, each vs the G01
  baseline with exact ordered parity:
  1. tally-driven ranking (follows G03);
  2. **the bounded candidate window** — a shared window computed once, dial
     settings re-sorting the window at read instead of re-ranking the whole
     board. D60-constrained: app-level materialization through ordinary
     primitives, or a genuinely generic query-engine capability; IX-DATE
     (recent-Discover feasibility) is the first storage investigation in
     the shared-typed-indexes lane;
  3. **keyset pagination** instead of `LIMIT/OFFSET` on the board read.
- **G12 — one board pool, not two.** Global search's two identical
  chronological reads share the one in-flight pool (C05 promotion), fenced
  on credential/account change; category state stays independent.

## Acceptance bar

- **Exactness first, speed second:** ranked order and all displayed counts
  identical to the pre-change behavior (or the documented, operator-approved
  change) at 1/10/100 pages, including denied/private/changed cases; counts
  exact past the old 500 cap.
- **Budgets pinned per surface:** board-read statement rows/bytes,
  enrichment request count, face query count, impression write count —
  recorded in the baseline (G01) and asserted in each treatment's receipt.
- **The dial stays fast:** a dial change at the default preset and a tuned
  preset are both single board reads (no second engagement fetch).
- Receipt: `scale/receipts/g0X-<YYYYMMDD>/RECEIPT.md` per treatment, plus
  the baseline directory it was compared against.
