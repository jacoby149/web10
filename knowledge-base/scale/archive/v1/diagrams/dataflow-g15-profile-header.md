# Diagram: G15 — compose the Profile header from existing seams

**Question:** which serial header reads can one existing group-detail response
replace?

```mermaid
flowchart LR
    visitor[Profile opens] --> current[Current header reads]
    current -->|count pages of 100| followers[Target followers group]
    current -->|full list for yes/no| myGroups[Viewer getMyGroups]
    visitor -->|G15: one existing request| detail[GET groups/detail on target followers group]
    detail --> memberCount[member_count]
    detail --> isMember[is_member = follow state]
    visitor --> following[Following total remains paginated]
    following --> byUser[byUserGroups pages]
```

**Why it helps:** current follower count costs roughly `ceil(F/100)` requests
for a target with `F` followers; current follow-state check downloads the
viewer's groups just to test membership. `/v3/groups/detail` already returns
the group's batched member count and whether this viewer is a member, so those
two pieces can come from one server call, independent of target popularity.
The owner profile can reuse the same follower-count seam.

**What it does not solve:** `countUserFollowingReal` counts groups the target
belongs to. One `byUserGroups` page is not an exact count for an arbitrarily
large list. Keep it paginated until a generic exact scalable design is chosen;
do not present a page count as a total. Also unify the current directory/profile
count semantics (reserved principal and owner rows).

**Storage:** no new table if the existing endpoint and aggregate suffice.
**Source:** `marketing/web10-social/src/data/follows.ts` and
`api/app/v3/endpoints/groups.py` (`/v3/groups/detail`).
