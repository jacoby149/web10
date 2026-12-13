# Diagram: follow edges and profile reads

**Question:** why do People/profile counts fan out today, and which fixes need
new stored state?

```mermaid
flowchart LR
    follow[Follow / unfollow] -->|join / leave target followers group| api[Groups API]
    api --> members[(group_members: canonical edge)]
    contracts[(group_contracts)] --> members
    visitor[Open profile / People page] --> count[Current count helpers]
    count -->|pages 100 members at a time| members
    visitor --> state[readFollow / getMyGroups]
    state --> members
    visitor --> profile[Profile + public-post reads]
    profile --> access[Current group/service scope]
    access --> members
    access --> docs[(documents + doc_groups)]
    docs -->|current: prepare rows, then client dedup| page[Profile response]
    visitor -->|G15: existing detail seam| detail[groups/detail: count + is_member]
    detail --> members
    docs -.->|G16: avatar + banner in one prepare| face[One multi-field face read]
    access -.->|G17: authorize, then dedupe before prepare| page
    members -.->|G13: proposed write-maintained count/window| projection[(PROPOSED graph projection)]
    projection -.->|only after freshness / parity checks| detail
    members -.->|G14: one readable-set intersection| mutuals[Page mutual counts]
```

**Why G11/G15 help:** current follower counts enumerate the target's follower
group in pages of 100. A 5,000-follower target costs 50 requests for one count;
several people multiply that by the page size. Reusing the node's existing
batched aggregate changes this to a page-level request (the server still does
work over the requested groups). On a profile, `groups/detail` can return its
current member count and `is_member` together, replacing the follower-page loop
and a separate `getMyGroups()` membership list for follow state. Count semantics
must be unified between directory and profile. The exact large **following
total** is not solved by reading one by-user page.

**Why G07/G08/G14 help:** list profile-text reads are one per person; chunking
changes `P` calls into about `ceil(P/B)`. Bounded G08 mutual reads limit
concurrency and tail pressure but do **not** reduce total enumerated rows or
calls. G14's page-level intersection replaces `P` member-list transfers with
one statement; database work still depends on membership-set sizes and must
stay within the reader's authorized graph.

**Why G13 is different:** the current `group_members` stream is canonical and
reads deduplicate versions; recent-follower views scan/sort it. A maintained
count/window can turn those read scans into lookups/seeks, but adds a migration,
join/leave/delete hooks, a freshness contract, reconciliation and rollback.
That is a real write-path architecture change, not a batching trick.

**Why G16/G17 help:** the profile face currently runs the same profile query
twice—once per media field—so multi-field prepare can reduce two face calls to
one. When a public post is attached to both followers and Discover, a follower
can get two authorized rows and pay prepare twice before client dedup; deduping
identical doc IDs **after authorization but before prepare** removes duplicate
prepare work. Neither change should widen readable scope.

**Source anchors:** `marketing/web10-social/src/data/follows.ts`,
`data/profile.ts`, `data/posts.ts` (`readUserPublicProfile`),
`components/Bio/UserProfileScreen.tsx`, and
`api/app/v3/endpoints/groups.py` (`/v3/groups/detail`).
