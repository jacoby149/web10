# Diagram: G17 — deduplicate authorized rows before prepare

**Question:** why can a follower pay to prepare the same public post twice?

```mermaid
flowchart LR
    post[One public post] --> attachA[Attached to author's followers group]
    post --> attachB[Attached to Discover]
    viewer[Follower can read both] --> boundary[Current authorization boundary]
    attachA --> boundary
    attachB --> boundary
    boundary -->|today: two authorized group rows| currentPrepare[Prepare media twice]
    currentPrepare --> clientDedup[Client deduplicates by doc_id]
    boundary -.->|G17: dedupe after auth| unique[One canonical doc_id row]
    unique -.-> prepareOnce[Prepare media once]
    prepareOnce -.-> response[Same one-post response]
```

**Why it helps:** current results can be one row per `(doc, group)`. If one
post is readable through two attached groups, the prepare pass may resolve its
media twice and only then does the client deduplicate. Removing duplicate
`doc_id`s **after the authorization boundary and before prepare** can halve
prepare work for that overlap while keeping one response post.

**Gate:** this is safe only if output is document-centric at that point.
Ordered response parity and negative controls for denied, blocked, moderated,
and hidden posts must pass. It must not deduplicate before policy checks or
turn attachment membership into authority.

**Storage:** no database migration expected; this changes generic query/prepare
behavior and needs cross-surface regression coverage.
