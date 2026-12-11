# Surface contract: People (directory + followers/following lists)

**Product definition.** The People tab: a directory of people ("all"), plus
the **following** (people you follow) and **followers** (people who follow
you) filters, plus mutuals ("N mutuals" per card). Each card shows a face
(display name + avatar/banner), a follower count, and the reader's follow
state.

**Owner lane:** `research-gains` (G11, G07, G08). This contract is the
acceptance reference for those tasks on this surface.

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

## The program's treatments (strategy queue IDs)

- **G11 — stop re-counting followers per person.** Per-page follower counts
  through the node's **existing** single-query aggregate
  (`_get_group_member_counts`), reusing the D0 directory's server-side
  `follower_count` wherever the list is a subset of it; the per-person
  paginated loop survives only as a fallback for keys the aggregate can't
  see. No new node surface unless cross-node/foreign providers genuinely
  need one — that is a separate design with D60 review.
- **G07 (C10b) — batch the list enrichment.** Latest profile text for both
  lists in bounded chunks; reuse list counts instead of per-person reads.
- **G08 (C10c) — bound the mutuals enumeration.** The per-card full
  `getGroupMembers` read becomes bounded/backgrounded; a generic membership
  batch/intersection seam only after its privacy design.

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
- Receipt: `scale/receipts/g0X-<YYYYMMDD>/RECEIPT.md` per treatment, plus
  the baseline directory it was compared against.
