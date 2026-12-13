# Diagram: G16 — prepare avatar and banner together

**Question:** why does the same profile face query run twice, and what would
G16 combine?

```mermaid
flowchart LR
    face[Canonical profile row] --> avatar[Current face prepare: avatar_ref]
    face --> banner[Current face prepare: banner_ref]
    avatar --> callA[D73 call 1]
    banner --> callB[D73 call 2]
    face -.->|G16: generic multi-field prepare| combined[One canonical read + both media refs]
    combined -.-> urlA[Authorized avatar URL]
    combined -.-> urlB[Authorized banner URL]
```

**Why it helps:** the same face SQL currently runs once for each media field
because face-prepare accepts one field per call. Resolving both named refs in
one generic prepare operation changes two D73 calls into one for a profile face;
the same reduction applies to batched face lists. The gain is fewer compiler,
authorization and canonical-face-read round trips—not fewer media objects.

**Storage:** no database migration expected. This is generic query-engine
behavior, with exact URL parity, missing/ambiguous authority, and `urlField`
collision-refusal tests required.
