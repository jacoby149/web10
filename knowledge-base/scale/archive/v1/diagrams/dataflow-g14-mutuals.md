# Diagram: G14 — mutuals as one page-level intersection

**Question:** why can one intersection statement replace the current per-card
member enumeration?

```mermaid
flowchart LR
    peoplePage[People page with P cards] --> current[Current: one read per card]
    current -->|enumerate all members| groups[Each card's readable followers group]
    groups --> client[Client intersects each list with viewer's follows]
    peoplePage -.->|G14: one page query| query[Generic membership intersection]
    readable[Only groups readable to this viewer] --> query
    viewer[Viewer's own memberships] --> query
    query -.-> mutuals[Mutual count per card]
```

**Why it helps:** the current client fetches a person's full follower list for
each of `P` cards, then computes overlap with the viewer's follow set. One
page-level query computes `count(DISTINCT card_members ∩ viewer_members)` for
all visible cards: it replaces `P` network requests/list transfers with one
statement. Database work still depends on the sizes of the relevant sets, so
“one query” is not constant CPU.

**Privacy boundary:** the candidate statement includes only groups this reader
is allowed to read and intersects against this reader's own memberships. It
must not reveal another reader's graph. A dedicated storage layout is optional
and not justified until the simple join is measured.

**Fallback:** G08 bounds/backgrounds current per-card enumeration while G14's
exactness gates are being established; it limits concurrency, not total rows.
