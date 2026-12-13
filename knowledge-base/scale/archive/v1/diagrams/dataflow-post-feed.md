# Diagram: publish a post, then read a feed

**Question:** what does a post write today, and which feed-read costs do G04,
G05 and G09 target?

```mermaid
flowchart LR
    composer[Social composer] -->|createPost / w.create posts| api[Node CRUD + live authorization]
    api -->|canonical body row| docs[(documents: posts)]
    api -->|group attachments| links[(doc_groups)]
    media[Media upload] -->|object bytes| blob[(Object storage)]
    media -->|media document / reference| docs
    reader[Feed / Discover reader] -->|w.query + readable groups| query[Query engine]
    query -->|live service + group checks| access[group_contracts + group_members]
    query -->|current post versions| docs
    query -->|current attachment versions| links
    query -->|ordered candidates| page[Page selection]
    page -->|current OFFSET O| response[Response rows]
    response -.->|next-page cursor = last returned key| cursor[Keyset cursor]
    cursor -.->|G09(3): seek after cursor| page
    response --> currentPrep[Current per-row media / face prepare]
    query -.->|G04: batch distinct media / face refs| batchPrep[Chunked prepare]
    currentPrep --> blob
    batchPrep --> blob
    currentPrep --> screen[Feed / Discover / profile cards]
    batchPrep --> screen
```

**Why the read optimizations help**

- **G09(3), keyset pagination:** with `LIMIT/OFFSET`, later pages must walk or
  discard the first `O` rows before returning `P`. A cursor on the last returned
  ordering key can seek after that row, so page work need not grow with `O`—if
  the ordering/access path supports that seek. This is a query change, not a
  table migration by itself.
- **G09(2), candidate window:** ranking `C` candidates instead of the entire
  board lowers ranking work from board-wide to window-wide. But if the window
  omits a post that should rank, this changes recall/order. The selection rule
  and parity/coverage proof matter as much as the speed. Persisting the window
  would add write/rebuild state; that option is not decided.
- **G04, prepare batching:** for a page of `P` posts, the current feed prepare
  path can issue about `3P` media metadata SELECTs and `P` face SELECTs. Fetching
  distinct refs/owners in bounded chunks removes repeated network/database
  turns. It does not remove the unique refs, authorization, or media bytes.
- **G05, windowed preparation:** only if G01 shows prepare work scans a broad
  candidate universe, select final page identities first and prepare those
  identities. Then the number of prepared candidates follows page size rather
  than the broad universe. Canonical exclusions/order must remain identical.

The same feed/board families serve Following, mixed home, Discover home,
hashtags, Watch, Shorts, Music and group/profile post cards. Shared changes can
help those riders without giving each lens its own data path; tag and rendering
semantics stay separate. See the
[cross-surface map](cross-surface.md).

**Source anchors:** `marketing/web10-social/src/data/posts.ts` (`createPost`),
`data/feed.ts` (`readFeedPage`), `api/app/v3/endpoints/documents.py`,
`api/app/v3/endpoints/query.py` (`_prepare_rows`).
