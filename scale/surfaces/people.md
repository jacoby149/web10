# Surface contract: People (directory + followers/following lists)

**Product definition.** The People tab: a directory of people ("all"), plus
the **following** (people you follow) and **followers** (people who follow
you) filters, plus mutuals ("N mutuals" per card). Each card shows a face
(display name + avatar/banner), a follower count, and the reader's follow
state.

**Owner lane:** `research-gains` (G11, G13, G14, G07, G08). This contract is
the acceptance reference for those tasks on this surface.

## What it reads today (source-verified, 11 December 2026)

The directory ("all") is the well-built half:

- **Base cards** — `fetchPeoplePage`
  (`marketing/web10-social/src/data/people.ts:191`) →
  `w.listPeopleDirectory({ limit, offset, sort? })`: **one** server-side
  composition that returns paged users with `follower_count` served from
  the node's **single batched** member-count query
  (`_get_group_member_counts`, `api/app/v3/services/clickhouse.py:1866`;
  the directory read uses it at `:4277` and sorts by it at `:4284`).
- **Faces** — two batched author-scoped face queries (`resolveFaces`).
- **Follow state** — one `getMyGroups` (the reader's `/followers`
  memberships).
- **Mutuals** — **per card**, a full `getGroupMembers(followersGroupId(card))`
  read filtered against the reader's following set
  (people.ts:269). This runs **on every directory page, including the plain
  "all" tab**.

The filters are the expensive half:

- **Following list** — `fetchMyFollowingCards` (people.ts:368): one
  `getMyGroups`, then **per person** a `resolveFollowerCount` read and a
  `w.read('profile', groups=[…/followers])` read, then the batched face pass.
- **Followers list** — `fetchMyFollowersCards` (people.ts:298): one
  `listFollowers(me)`, then the same **per-person** count + profile reads.
- **`resolveFollowerCount` → `getFollowersCount`**
  (`marketing/web10-social/src/data/follows.ts:64`): pages through the
  person's **entire followers group in 100-row chunks until exhausted**,
  deduping member keys and counting `member` roles. A person with 5,000
  followers costs **50 round trips for a single number**. It also **throws**
  "Membership changed while counting" if the group changes mid-count
  (offset pagination racing writes) — the card degrades to 0.

## Cost structure (what grows with what)

| Quantity | Grows with |
|---|---|
| Directory mutuals | cards per page × each card's follower-group size |
| Following/followers list counts | people on page × each person's follower count / 100 (round trips) |
| Following/followers list faces/text | people on page (one profile read each) |
| Directory base + faces + follow state | bounded (one composition + two face queries + one groups read) |

The list surfaces re-derive, per person, a number the node already computes
for the whole directory in one query. That is the single biggest structural
waste on this surface.

## The deep cut: the graph is write-mostly, read-forever

The research campaign dug the feed with six tools — writer fanout (D113),
maintained counters (D114), projections, skinny rows, sort-vs-seek layouts,
shared forms. The operator's point (11 December 2026): those tools apply to
the **graph** even harder than to the feed, because an edge changes rarely
and is read constantly, and because the graph's storage already carries the
sequence the feed had to invent.

The storage facts (`clickhouse-init/001-init-v3-schema.sql.template`):

- `group_members` is `ORDER BY (group_id, member_key)` on
  `ReplacingMergeTree(updated_at)` — a member-range **seek** within a group
  is cheap; dedup happens on background merge, so **every read pays a
  `QUALIFY` dedup window** until it doesn't (the batched aggregate at
  `clickhouse.py:1866` carries that window today).
- **`joined_at` is the edge sequence** — the follow event's stable timestamp.
  It exists. Nobody uses it for ordering today: "latest followers" is a
  read-time scan + sort inside the group, which is the hot expensive case
  (a creator's own profile).
- The write path **knows every edge change** (the node wrote it). The
  read-side dedup window exists only because reads don't reuse that
  knowledge. That is exactly the gap the research's thesis closes:
  maintain at write, read the maintained value.

| Research tool | Where it went on the feed | Where it goes on the graph |
|---|---|---|
| Writer fanout (D113) | post delivery pointers | **G13 — maintained membership counters + latest-followers windows**: a follow is a write; the write updates maintained values; the read is a lookup |
| Tallying (D114) | engagement counts | **G13** — a membership count *is* a tally: the same satellite family, one recipe over `group_members` instead of over engagement docs |
| Projections / skinny rows | attachment history | the graph is already skinny — the win is not a new layout, it is **not paying auth + dedup window per call** (G13/G14) |
| Sort vs seek | day partitions, all-time views | member ranges already seek; **`ORDER BY joined_at` does not** — the latest-followers hot case is a maintained window, not a read-time sort |
| Shared forms (compile once) | feed SQL — zero reader-specific hits on distinct readers | **graph SQL is form-identical across people** ("paged deduped members of `X/followers`", X bound per person): the highest expected hit rate anywhere in this program — G06's measurement should run the graph first |
| Windowed preparation | candidate window | the D0 directory is already windowed; the lists and mutuals are what's left |

The four deep moves, in the order the cost justifies:

1. **Maintained membership counters (G13).** Platform-maintained, in the
   D113/D114 fanout family (the node maintains its own structures —
   D60-clean): the write path updates a maintained active-member value per
   group on follow/unfollow, with a drift-reconciliation pass against the
   raw deduped count (the maintained value must match
   `_get_group_member_counts` exactly before it is served). G11's one batched
   dedup-window scan becomes a lookup; the per-person fan-out disappears;
   profile-page follower counts and the directory ranking read the same
   value.
2. **Mutuals as an intersection, not an enumeration (G14).** The
   Facebook/Twitter "N mutual friends" primitive, in generic form: *shared
   membership of groups I can read, against a principal I control*. One
   statement computes, for a whole page of readable groups, `count(DISTINCT
   members ∩ my own memberships)` — I3-clean by construction (my
   memberships are my scope; no other reader's state is revealed; a card's
   group is readable because the card is on the page). Replaces the per-card
   `getGroupMembers` fan-out entirely; storage-shape questions (is a
   dedicated intersection layout warranted, or is the join enough) go to the
   shared-typed-indexes lane as its next investigation after IX-DATE.
3. **Latest-followers windows.** `joined_at` gives the sequence; a maintained
   K-recent window per group (write-time, D113 shape) turns a creator's
   "latest followers" from a scan+sort into a seek. Same maintenance
   machinery as G13; the window is the second satellite value.
4. **Profile fan-in.** A profile page as one composition: the person's
   identity + maintained counts (G13) + top/recent posts (the feed
   machinery) + a latest-followers window. The C08 per-post count fan-out on
   profile feeds collapses onto the same tally seam as everything else.

## The program's treatments (strategy queue IDs)

- **G11 — stop re-counting followers per person (shallow, immediate).**
  Per-page follower counts through the node's **existing** single-query
  aggregate (`_get_group_member_counts`), reusing the D0 directory's
  server-side `follower_count` wherever the list is a subset of it; the
  per-person paginated loop survives only as a fallback for keys the
  aggregate can't see. No new node surface.
- **G13 — maintained membership counters (deep, G11's successor).** The
  platform-maintained value the write path updates; G11's read becomes a
  lookup. Gates: exact match against the raw deduped count before serving,
  drift reconciliation, follow/unfollow invalidation, then timing.
- **G07 (C10b) — batch the list enrichment.** Latest profile text for both
  lists in bounded chunks; reuse list counts instead of per-person reads.
- **G14 — mutuals via the shared-membership primitive (deep).** One
  intersection statement per page of readable groups, I3-clean; the
  client-side bounded enumeration (G08) remains the fallback until its
  gates pass. A generic membership batch/intersection *seam beyond*
  "against a principal I control" needs its privacy design first.
- **G08 — bound the mutuals enumeration (fallback track).** Bounded/
  backgrounded per-card reads while G14 lands; exactness across membership
  pagination and hidden-member denial required.

## Acceptance bar

- **Counts exact** vs the current per-person read at 1/10/100 people,
  including private/denied/changed-mid-count cases; a person whose count the
  aggregate can't see still renders (fallback), never a stale or 0 count
  when the group is unchanged.
- **Request budgets pinned:** the following and followers lists use a bounded
  number of node reads per page (counts: one aggregate; text: one chunked
  query; faces: the existing two), independent of each person's follower
  count.
- **Mutuals** stay exact across membership pagination and hidden-member
  denial; the "all" tab's mutuals no longer force a full group read per card.
- **G13 maintained values** are served only while they match the raw
  deduplicated count exactly; drift is detected and reconciled before
  serving, and a follow/unfollow invalidates within the freshness budget.
- **G14 intersections** equal the per-card enumeration at 1/10/100 people
  (including hidden/denied/edge cases) in one statement per page.
- Receipt: `scale/receipts/g0X-<YYYYMMDD>/RECEIPT.md` per treatment, plus
  the baseline directory it was compared against.
