# Surface contract: Profile (owner + visitor, feed view, pins)

**Product definition.** The profile page: a person's face (banner, avatar,
name, handle, bio), the stats row (Posts / Followers / Following), the Follow
/ Message / Store actions, and the posts wall (grid default, feed lens via
`?view=feed`) plus the Saved collections tab. Reached from anywhere a person
is tappable — feed author, discover card, directory card, DM header. Two
readers: the **owner** (own groups, full authority) and the **visitor** (anon
or non-owner; public face + public posts only).

**Owner lane:** `research-gains` (G15, G16, G17, plus the G13/G03 consumers
named below). This contract is the acceptance reference for those tasks on
this surface.

## What it reads today (source-verified, 11 December 2026)

**Visitor path** (`UserProfileScreen.loadData`, viewer branch; `readUserPublicProfile`,
`data/posts.ts:483`):

| Read | Round trips | Grows with |
|---|---|---|
| `readUserProfile` — `w.read('profile')` on the followers group | 1 | — |
| `readFollow` → `isFollowing` → **`w.getMyGroups()`** | 1 | the reader's group list (a yes/no answered with the reader's whole group list) |
| `readUserPublicProfile` — posts query (D73, `prepare: {media, ads}`, scoped to `[followers, discover]`, `LIMIT 50`) | 1 | the author's readable posts (bounded by 50) |
| `readUserPublicProfile` — **avatar face query + banner face query: the same `faceSql` run twice** over the one profile row (the face-prepare resolves one media field per query, `query.py:106`) | 2 | — (a fixed cost of the face, paid on every profile load) |
| `readUserPublicCollections` (D80 by-user read, public collections only) | 1 | — |
| pinned gap — `readPinnedPosts` for pin ids the main read missed | 1 (only when pins are missing from the page) | pins beyond 50 |
| **`countFollowers(username)` → `getFollowersCount`** (`data/follows.ts:64`) | **N/100** | **the target's follower count** — pages the entire followers group in 100-row chunks until exhausted; throws "Membership changed while counting" on active accounts (the count degrades) |
| **`countUserFollowingReal(username)`** (`data/follows.ts:159`) | **N/100** | **the target's following count** — pages `byUserGroups` in 100-row chunks until exhausted; same throw |

A visitor loading a creator with 50,000 followers pays **~500 round trips for
two header numbers**, after the posts and face have already rendered. The
stats row is the last thing to paint, and on active accounts it can paint
nothing (the mid-count throw swallows the count).

**Owner path** (`UserProfileScreen.loadData`, owner branch + `ProfileScreen`):
`readProfile` (1) + `readMyPosts` (one D73 query, `LIMIT 50`) + `countFollows`
(cheap — filters the reader's own group list) + **`countFollowers(self)`** —
the same paginated-chunk traversal over the owner's own followers group, so a
creator's own profile page costs round trips proportional to their own
popularity. Plus `getMyCollections` (1) and the pinned gap (1 when needed).

**The feed lens** (`ProfileFeed.tsx`, C08): repost counts, own-repost fill and
view counts are already batched for the whole page, but **reactions are read
per post** (`readReactions(id)` in a `Promise.all` over the page) and
**comments are counted per post** (`countComments(id)`) — 2N reads for N
posts, isolated per card (one bad read degrades that card only). This is the
read pathology the tallying finding (G03/D114) collapses.

**Follower-view duplication (node, `readUserPublicProfile`):** a public post
is attached to **both** the followers group and the discover group. The query
engine's boundary CTE returns one row per (doc, group), so a signed-in
**follower** — the most common creator-profile viewer — receives each public
post twice, and the prepare pass **mints media for both copies** before the
client dedupes by `doc_id` (`posts.ts:527-536`). Anon (discover-only) never
dupes. The hottest reader case pays 2× the prepare work.

## Count semantics are currently split (source-proven inconsistency)

The directory's `follower_count` is the **raw** deduplicated active member
count of the followers group (`_get_group_member_counts`,
`clickhouse.py:1866` — no exclusion of the owner row or the reserved
`anyone`/`authenticated` grant rows). The profile's header count is the
**client** `getFollowersCount`, which **excludes** the owner, the node-qualified
owner forms, `anyone`, `authenticated` and `anon`. The same person therefore
shows a **different follower number on the People tab than on their own
profile** (directory = profile + 1 owner row + 1 if public). Whatever G15
serves, the number must be defined once and served identically from every
surface (the decision belongs to G15's receipt, not to each consumer).

## What the big platforms do (the reference patterns)

- **Instagram / TikTok / X:** the profile header (face + stats + follow state)
  is **one server composition** — counts come back in the same response that
  renders the page, maintained server-side, and first paint never waits on a
  per-target enumeration. No client pages through a user's entire follower
  group to display a number; that would be a latency bug, not a feature.
- **Cursor (keyset) pagination** on the posts wall — page cost is flat, not
  proportional to offset. (Today the wall loads one 50-post page and stops;
  if load-more is ever added, it must arrive as keyset, not `OFFSET` — the
  same fence G09 puts on the Discover board.)
- **Facebook / X "N mutuals":** the mutual count is a server-computed
  intersection for the page, not a client enumeration (G14 owns the graph
  primitive; the profile's Follow button state is the cheap case G15 closes).
- **The stats row never blocks the wall:** face + posts paint first; counts
  fill in from the bounded read (or the maintained value) when they land.

## The treatments (strategy queue IDs)

- **G15 — Header as one composition (existing generic seams, client-side).**
  Replace the visitor count fan-out with **one `GET /v3/groups/detail` on the
  followers group** — it already returns `member_count` (from the batched
  aggregate) **and `is_member`** (which *is* the follow state, replacing
  `readFollow`'s full `getMyGroups()`) and join policy in a single round trip.
  The following count comes from one bounded by-user read (exact while the
  memberships fit the page bound; G13's maintained value takes over once they
  don't). **Unify the count semantics** (the split above): define the follower
  count once — the server aggregate, with the reserved-principal exclusion —
  and have directory, profile and group detail serve the same number. The
  owner path drops its own `countFollowers(self)` traversal in the same change
  (the owner's `/v3/groups/detail` call answers it). Gates: the header's both
  counts + follow state land in a **bounded** number of round trips (pin the
  budget: independent of the target's popularity), counts exact vs the current
  per-person read at 1/10/100 including private/denied/changed-mid-count
  cases, no new node surface (the seams exist — a bespoke profile endpoint is
  a D60 rejection).
- **G16 — Multi-field face-prepare (node, generic engine capability).** The
  face-prepare resolves one media field per query, so the profile face is two
  full D73 calls (auth + canonical face read) over a single profile row, and
  every face list (people, groups) pays two batched reads per page. Capability:
  resolve two named media fields in one face-prepare — one canonical read,
  two `urlField`s. D60-clean (an engine feature, no app concept). Gates: minted
  URLs exact vs the two-query path at 1/10/100 including missing/ambiguous
  authority (a face with no authority mints nothing, as today); ≤500
  code/test lines; negative controls on the urlField collision refusal.
- **G17 — Pre-prepare row dedupe (node, generic engine capability).** Dedupe by
  `doc_id` across the scope groups **before** the prepare pass, so a doc
  readable through two groups mints once. Post-authorization (the boundary
  CTE has already run its I3 checks) — no authority change, same docs allowed
  and denied. Gates: exact ordered parity vs current responses; the two-group
  fixture (a follower reading a creator's profile) shows prepared row count
  halved with identical URLs.
- **G03 (tally seam) — the feed lens's counts.** `readReactions`/`countComments`
  per post become exact I3-scoped lookups on the maintained satellite; the
  profile feed joins the same substrate as Discover and the Following feed.
  G03's gates (exact values vs raw, denied reads, write→visible freshness)
  apply here too.
- **G13 (maintained membership counters) — the deep header.** Once G13's
  machinery is banked, the profile's follower count is a maintained value
  (served only while it matches the raw deduplicated count, drift-reconciled,
  invalidated on follow/unfollow within a freshness budget) and the
  "latest followers" the owner sees on their own profile is a seek, not a
  read-time scan+sort. G15's bounded read is the stepping stone, not the
  destination.

## Acceptance bar

- **Header budget pinned:** a visitor's profile (and the owner's own) renders
  face + posts + both counts + follow state in a bounded number of node reads
  (stated in the G15 receipt), **independent of the target's follower or
  following count**, at 1 / 10 / 100 and at a 50,000-follower synthetic
  creator.
- **Counts exact and consistent** vs the current per-person read at 1/10/100
  (private profile, denied access, mid-count membership change, zero-follower
  — a real 0 renders, never hidden), and **identical across surfaces**
  (directory card, profile header, group detail) once the semantics are
  unified — one number, one definition.
- **No new node surface** for the header composition: `groups/detail`,
  `by-user` and the query engine are the seams; a Social-specific endpoint
  fails review (D60).
- **Prepared work halved** on the follower-viewing-profile fixture (G17),
  with ordered exact parity; **one face read** instead of two for the profile
  face (G16), URLs identical.
- **Feed lens:** engagement counts independent of N except chunking (G03/C08),
  exact beyond read limits, stale-switch fences preserved.
- Receipt: `knowledge-base/knowledge-base/scale/receipts/g15-<YYYYMMDD>/RECEIPT.md` etc., each compared
  against the G01 baseline profile load.
