# Surface contract: Groups (detail, media tab, My Groups, directory)

**Product definition.** The group surfaces: the **group detail page** (face,
join state, member count, the group's posts as a board, the **media tab** —
the photo/video wall with "N photos"), the **My Groups list** (the reader's
community groups, card per group with face + member count), and the
**Discover groups directory** (the D53 discoverable groups, paged, same card
shape — one card component shared with the marketing site).

**Owner lane:** `research-gains` (G18, G19, plus the G13 consumer named below).
This contract is the acceptance reference for those tasks on this surface.

## What it reads today (source-verified, 11 December 2026)

**Group detail** (`GroupDetailScreen.load`):

| Read | Round trips | Grows with |
|---|---|---|
| `readGroupDetail` — `GET /v3/groups/detail` | 1 | — (server-side: group contract + **batched** `_get_group_member_counts` + membership + 20 posts with server-side media resolution when a member — already the well-built half) |
| `readGroupIdentity` — `w.read` of the `web10-social-group-identity` service on the group | 1 | — |
| `getGroupsManages` — the reader's manageable groups | 1 | the reader's group list |
| `resolveMediaRefs` — one batch over face + every loaded post's media | 1 (batched) | loaded posts (bounded by the page) |
| media tab — `readGroupMediaPage` (`data/groups.ts:679`) | **2 per page turn** | the page turn (below) |

**The media tab's cost** (`readGroupMediaPage`): one D73 query for the page
(`ORDER BY created_at DESC LIMIT/OFFSET`, the media-filter on
`body.media_refs`) **plus a full-scan `count()` over the group's entire posts
collection on every page turn** — the grid's "N photos" and `hasMore` both
come from it. The scan grows with the group's total history, not with the
page. This is the OFFSET + full-count anti-pattern G09 fences on the Discover
board.

**My Groups list** (the `My groups` tab of `DiscoverGroupsTab`):
`getMyCommunityGroups` (one tag-filtered `groups/list`) followed by
**`Promise.all(groups.map(resolveGroupFace))`** — and `resolveGroupFace`
(`DiscoverGroupsTab.tsx:84`) resolves **one group per call**, each call
running `resolveFaceMedia` = **two batched face-prepare reads** (avatar field,
banner field — `marketing/shared/discover/src/face.ts:125`, the C03 shape)
scoped to that single group. A page of 20 group cards costs **40 D73 queries**,
each paying the full face-prepare pass (auth + canonical face read) for one
group's face.

**Discover groups directory** (the `Discover` tab of the same screen): the D53
directory read is paged and fine, but the faces follow the same pattern —
`Promise.all` of `resolveGroupFace` over every missing group id on the page —
**2N face queries per page**, growing with the page.

**The contrast that makes this a bug, not a pattern:** the People path already
batches — `resolveFaces` is two batched queries for a whole page of cards.
The group path has the same data shape (latest identity doc per group, two
face fields) and pays N times more.

## What the big platforms do (the reference patterns)

- **Facebook Groups / Discord:** the member count is **maintained
  server-side** and rides in the list/detail response — a group page never
  re-counts its membership per render, and the count on the list card is the
  same number as on the detail page. (web10 is closer: the count comes from
  the batched aggregate — the gap is the media-tab re-scan and the deep
  maintenance, G13's machinery.)
- **Instagram's media grid / Facebook's Photos tab:** an **endless grid** —
  the client pages until it stops; there is no exact total shown, and page
  cost is flat (cursor-based, not `OFFSET`-and-recount). The total, when it
  exists, is maintained, not recomputed per page.
- **Card lists batch their faces:** one request resolves the page's avatars,
  not one per card. (web10 does this for people; the group path is the laggard.)

## The treatments (strategy queue IDs)

- **G18 — Group faces in one batch, not one per card (client-side).** Stop
  calling `resolveGroupFace` per group: the identity SQL already selects the
  latest doc per `group_id` in scope, so **batch the page's group ids into one
  `resolveFaceMedia` call** (two face-prepare reads for the whole page — the
  people path's pattern; one after G16's multi-field face-prepare lands).
  Keep the per-group degradation (a face the reader can't read leaves that
  card gradient-fallback, the rest paint), the in-flight sharing for
  overlapping pages, and the shared card component's contract with the
  marketing site. Gates: request budget pinned **per page, independent of card
  count**, faces exact vs the per-group path at 1/10/100 groups including
  private/draft/unreadable identities; the marketing Discover renders the same
  card from the same batched seam.
- **G19 — The media grid without the full-scan count.** Two steps, one
  comparison each: (a) **now (client-side):** drop the per-turn `count()` —
  `hasMore = posts.length === limit`, the "N photos" label becomes
  first-page-only (computed once, or hidden until the first count lands in
  the background) — the endless-grid pattern; the wall's content and order are
  unchanged. (b) **after G13's machinery (node, generic):** a **maintained
  media count per group** — the group-scoped counter updated at write time
  when a post with media enters/leaves the group (same satellite family and
  drift-reconciliation gate as G13; the node maintains its own structure —
  D60-clean, the app names no counter). Served only while it matches the raw
  deduplicated count; invalidation on delete/hide within the freshness budget.
  Gates (a): grid content + order exact vs the current read, `hasMore` correct
  on the final partial page, no count query on subsequent page turns. Gates
  (b): exact vs raw at 1/10/100 groups, denied/hidden posts never counted,
  drift detected and reconciled before serving.
- **Keyset on the media tab (fence, not a task yet):** if the media wall ever
  grows beyond a handful of pages, the `LIMIT/OFFSET` read gets the same
  keyset treatment G09(3) gives the Discover board — recorded here so the
  fence is visible on this surface; no work admitted until the G01 baseline
  shows the offset cost is real.
- **`/v3/groups/detail` stays as is.** It is the well-built composition
  (batched member count, I3-scoped posts, server-side media resolution). The
  plan names what to change, not what to churn.

## Acceptance bar

- **Card-page budgets pinned:** My Groups and the directory page render with
  a bounded number of node reads (stated in the G18 receipt), **independent of
  the page's card count**, at 1/10/100 groups.
- **Faces exact** vs the per-group path, including private/draft identities
  (card keeps the gradient), a group whose identity doc the reader cannot read,
  and overlapping-page in-flight reads (no duplicate queries).
- **Media wall:** identical content and order at 1/10/100 groups; `hasMore`
  exact on the final partial page; **zero `count()` queries after the first
  page turn** (step a); the maintained count exact and drift-gated (step b).
- **Detail page unchanged:** the existing `/v3/groups/detail` composition keeps
  its current behavior byte-for-byte (it is the baseline, not the treatment).
- Receipt: `knowledge-base/knowledge-base/scale/receipts/g18-<YYYYMMDD>/RECEIPT.md`, `knowledge-base/knowledge-base/scale/receipts/g19-<YYYYMMDD>/RECEIPT.md`,
  each compared against the G01 baseline group loads.
