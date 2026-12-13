# Diagram: current Profile load

**Question:** what work runs when a visitor opens a profile today?

```mermaid
flowchart LR
    visitor[Visitor opens profile] --> screen[UserProfileScreen loadData]
    screen --> face[Read profile face document]
    screen --> posts[Read public posts through D73]
    screen --> followerCount[Count followers: pages group_members by 100]
    screen --> followingCount[Count following: pages by-user groups]
    screen --> followState[readFollow: fetch getMyGroups]
    posts --> prepared[Prepare post media / face URLs]
    face --> response[Profile header + post wall]
    prepared --> response
    followerCount --> response
    followingCount --> response
    followState --> response
```

**Why this feels slow:** profile content, two counts, and follow state fan out
into separate reads. The follower/following counts grow with the target's graph
size; for a 5,000-follower target, the current follower count alone is about 50
100-member requests. The page also waits for count helpers to finish before its
full loaded state. This diagram is intentionally current-only; G15 and G13 each
get a separate proposal diagram.

**Source:** `marketing/web10-social/src/components/Bio/UserProfileScreen.tsx`
(`loadData`), `src/data/profile.ts`, and `src/data/follows.ts`.
