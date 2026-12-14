# Diagram: canonical Social tables

**Question:** where do Social posts, engagement, visibility and membership
live today?

Blue nodes are the current source of truth. This is the current schema slice,
not proposed DDL. Posts, comments, reactions and profiles share `documents`;
service identity is data in `collection_name`. Media bytes are in object
storage, not embedded as database blobs.

```mermaid
erDiagram
    documents {
        String doc_id PK
        String author_key PK
        String collection_name "posts / comments / reactions / profile"
        String body "JSON service payload"
        String ref_value "universal target link"
        Array_tags tags
        DateTime64 updated_at
        UInt8 deleted
    }
    doc_groups {
        String doc_id PK
        String group_id PK
        DateTime64 updated_at
        UInt8 deleted
    }
    group_contracts {
        String group_id PK
        String roles
        String join_policy
        Array_tags tags
        UInt8 deleted
    }
    group_members {
        String group_id PK
        String member_key PK
        String role
        DateTime64 joined_at
        DateTime64 updated_at
        UInt8 deleted
    }
    group_hidden_docs {
        String group_id PK
        String doc_id PK
        UInt8 deleted
    }
    documents ||--o{ doc_groups : "attached to"
    doc_groups }o--|| group_contracts : "group policy applies"
    group_contracts ||--o{ group_members : "membership and role"
    group_contracts ||--o{ group_hidden_docs : "moderation exclusions"
```

**Why this layout matters to the scale plan:** `documents` owns the content;
`doc_groups` owns where it is attached; `group_contracts` + `group_members`
own group policy and membership. A post isn't copied once per follower. A like
or comment is another canonical document, with its own author/service and a
`ref_value` link to the target. Optimizations should preserve those authorities
unless an explicitly reviewed migration changes them.

`Array_tags` is a Mermaid-friendly label, not literal ClickHouse DDL. The full
current schema and tombstone/dedup rules live in
[`../web10-v3/db/clickhouse.md`](../../../../web10-v3/db/clickhouse.md).
