# Cross-surface: why this program is the whole app

**The claim (operator, 11 December 2026):** "these optimizations should
improve across the board — the videos, music, discover, all are actually
discover and feed queries under the hood." Verified against the source,
11 December 2026: **true, and stronger than stated.** The app's surfaces are
lenses over **two node read families + the people graph**, and every family
rides the same prepare pass, the same readable-resolution, and the same
engagement-count layer. Fix the shared paths and every lens pays.

This document is the map. The strategy doc owns the queue; the surface
contracts own the acceptance bars; this page owns *why one task scores on
many surfaces*.

## The two read families

### Family A — the D73 feed query

`buildFeedQuery` → `readFeedPage` (`marketing/web10-social/src/data/feed.ts:508`
/:~730). One `w.query` per page that `LEFT JOIN`s three whole-table
aggregations (reactions, comments, reposts) plus a profile window, then a
second exact engagement read (`readFeedEngagementCounts`, feed.ts:656) for
the page's IDs. **Every page, on every rider below, pays that shape.**

| Rider | Where |
|---|---|
| Following feed | `components/Feed/FeedScreen.tsx:1082/1135` |
| The mixed feed's home read | `data/mixedFeed.ts` (`homeRead: readFeedPage`, shared `@web10/discover` mixed reader) |
| Discover's home mixed read | `components/Discover/DiscoverScreen.tsx:531` — the feed query scoped to the discover group |
| The tuned/tagged surface | `components/Feed/useTunedSurface.tsx:111` — feed query + tag, discover group |
| Hashtag boards (D110) | `data/hashtags.ts:33` |

### Family B — the board read

Node: `read_documents_in_groups` (`api/app/v3/services/clickhouse.py:3061`).
The client faces: `readDiscoverFeed` (`data/feed.ts:32`) and `readGroupFeed`
(`data/groups.ts:652` — "the same read the main feed runs, scoped to one
group"). Ranked reads (the power-mean dial) add **two whole-collection
GROUP BY scans** in the node (`clickhouse.py:2989`); offset pagination
re-scores the board per page; the Discover/Watch screens additionally run
`enrichBoard` (`DiscoverScreen.tsx:616`): 500 reaction docs + 500 comment
docs per page, counted client-side, capped.

| Rider | Where |
|---|---|
| Discover board (chronological + ranked) | `components/Discover/DiscoverScreen.tsx:835/888` |
| Watch (video) | `components/Watch/WatchScreen.tsx` |
| Shorts lens | `data/feed.ts:140` — board read, `['short']` tag filter |
| Music lens | `data/feed.ts:~255` — board read, `['music']` tag filter |
| Global search (Video + Posts) | `data/search.ts` — the same board pool, read twice (G12) |
| Group feeds (the groups tab) | `data/groups.ts:652` (`readGroupFeed`) + the paged media-grid query (`readGroupMediaPage`) |
| Profile base posts | the Bio screen's parent read (board family, scoped to the person's group) |

### Family C — the people graph

The D0 directory (one windowed server-side composition; batched counts;
batched faces; one follow-state read) plus the fan-outs the program removes:
per-card mutuals reads (G14), per-person follower-count loops (G11/G13),
per-person profile reads in the following/followers lists (G07), and the
profile feed's per-post `readReactions`/`countComments` fan-out
(`components/Bio/ProfileFeed.tsx:120/147`, C08).

## The shared substrate (every family rides it)

| Substrate | Pays on | Program task |
|---|---|---|
| Node prepare pass (face per row, media per doc) | **every** document-returning query response — Families A + B alike | G04 (B02/B03) |
| Readable-set resolution | every read, growing with the reader's K | G02 (B01 rollout) |
| Query compiler | every `w.query` (Family A, hashtag/enrich queries) | G06 |
| Off-loop request-log writer + delivery dedupe | every request / every surfaced read | G02 |
| Windowed preparation ordering | every prepare pass | G05 |

## The theorem: one task, many receipts

| Task | Every surface that pays |
|---|---|
| **G02** (verify merged wins) | all requests (writer), all high-K reads (batched readable), all prepare reads (Q01 pruning) |
| **G03** (tally seam) | every surface that displays like/dislike/repost/comment/view counts: following, discover, watch, shorts, music, hashtag boards, group feeds, profile feeds, the post lightbox — the whole-table aggregations (Family A) and the ranked scans + `enrichBoard` document reads + per-post count fan-outs (Families B/C) all become lookups |
| **G09** (better board read) | every Family B rider: keyset pagination removes offset cost on **all** paged boards; the candidate window bounds the discover group; tally-driven ranking removes the whole-collection scans wherever the dial is used |
| **G11/G13** (counts) | every surface displaying follower counts: the lists, the directory, profile pages |
| **G14** (mutuals) | the directory on all its tabs — and any future surface that shows mutuals |
| **G04/G05/G06** | every document-returning query and every compile, on every surface |

Conversely, nothing in the app renders posts through a path this map does not
name: the lenses (shorts' 9:16 render gate, music's two-layer model, tag
filters, offset cursors) differ only in **parameters over the shared reads** —
not in code paths.

## What this means for the program

1. **The baseline samples the families, not the lenses.** G01's request set
   (one chronological + one ranked discover page, one following feed page,
   the people surfaces) already covers every rider: a lens is its family's
   read with a tag/group/sort parameter. No per-lens baseline is owed.
2. **Receipts score per family, not per screen.** A G03 receipt that proves
   exact counts on the discover group + a following scope + one profile
   scope proves the tally seam everywhere counts are shown.
3. **Lens semantics stay the lens's problem.** The program optimizes the
   shared paths; it does not touch shorts' render gate, music's tag model,
   or tag filtering. D60 keeps every treatment expressible in generic
   primitives — the families above are all app-authored reads over the node's
   generic machinery, which is exactly why the treatments live where they do.
