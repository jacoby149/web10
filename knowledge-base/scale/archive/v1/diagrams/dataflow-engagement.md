# Diagram: engagement writes, count reads, and the tally proposal

**Question:** why does a like/comment count get expensive, and what would G03
change?

```mermaid
flowchart LR
    person[Reader reacts / comments] --> social[Social data layer]
    social -->|create/update service document| api[Node CRUD + live authorization]
    api -->|collection_name=reactions/comments| docs[(documents)]
    api -->|ref_value = target post/comment| docs
    api -->|Discover or selected groups| links[(doc_groups)]
    page[Feed / Discover / profile query] --> auth[Current readable scope + policy]
    auth --> posts[(documents: posts)]
    auth --> links
    auth -->|current readable engagement rows| docs
    docs -->|today: broad aggregate/dedup| scan[Count aggregation over E rows]
    scan --> totals[Counts for P displayed targets]
    docs -.->|G03: proposed write maintenance| tally[(PROPOSED generic tally satellite)]
    auth -.->|lookup after live authorization| tally
    tally -.->|G03: target-value lookup| totals
    totals --> ui[Displayed counts]
    docs -.->|oracle / rebuild / drift repair| verify[Compare tally with canonical docs]
    verify -.-> tally
```

**Why G03 can help:** a page displays counts for `P` targets, but current paths
can scan/deduplicate `E` readable engagement rows per page or dial. The proposed
tally lets the authorized query retrieve values for the target IDs instead of
moving/scanning all `E` rows; Discover's current 500-reaction + 500-comment
client reads could become exact beyond that cap. Work shifts to engagement
writes, and lookup work still depends on `P` and the indexed scope.

**This is the high-complexity proposal.** A production tally means persistent
schema, backfill, write/update/delete/attachment maintenance, freshness rules,
exact parity against canonical docs, reconciliation and rollback. A tally is a
number, **not authority**: current group/service readability and I3 checks still
decide what may be returned. D114's research receipts did not ship production
write maintenance or rollout.

This same reason applies across Discover ranked/enrichment, Following feed,
profile feed, Watch/Shorts/Music and other count displays; it is one shared
substrate rather than a separate counter per screen.

**Source anchors:** `marketing/web10-social/src/data/reactions.ts`,
`data/comments.ts`, `data/feed.ts` (`readFeedPage` and
`readFeedEngagementCounts`), and
[`../web10-v3/db/tallies.md`](../../../../web10-v3/db/tallies.md).
