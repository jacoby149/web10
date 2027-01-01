# Fast indexes — the performance toolkit for any web10 app

An app asks small questions: what is new in my groups, what replies to this post,
how many likes does it have. Without help, the node answers each one by reading
its whole history. An index keeps the answer ready, so the cost follows the size
of the answer and not the size of the node.

Indexes work the same for every app. web10 Social uses only what is on this page
(D60, [D131](../strategy/decisions.md)). If Social needs more, every app gets it.

## What every document gets, with nothing to set up

| Table in your query | Answers | Columns |
|---|---|---|
| `posts.newest` | What is new in these groups? | `doc_id`, `author_key`, `group_id`, `created_at`, `tags`, `newest_first` |
| `posts.tagged` | What is new with this tag? | the same, with `tag` in place of `tags` |
| `comments.linked` | What points at this document? | the same, with `ref_value` in place of `tags` |
| `comments.linked_totals` | How many point at it? | `group_id`, `ref_value`, `n` |

`posts` and `comments` are examples. Any service name works.

## Declare your own

```js
await w.declareIndexes('reviews', {
  by_product: { by: ['product_id', 'verdict'], sum: 'stars' },
})
```

One declaration gives two tables:

- `reviews.by_product` has one row for each review, with `product_id`, `verdict`
  and `value` (the number in `stars`).
- `reviews.by_product_totals` has one row for each product and verdict, with `n`
  (how many) and `total` (the sum). The average is `total / n`.

Rules:

- `by` takes one or two fields from the top level of the body, or `ref_value`,
  `author_key` or `posted_by`. For a number, write `{ field: 'price', type: 'number' }`.
- A document with nothing in the first field is left out.
- Names are lower case letters, digits and `_`, and do not end in `_totals`.
- **The node's admin declares.** An index makes every later write to that service
  do more work, so it is the operator's call. Anyone else gets the list and status.
- A service can have 8 and a node 64.
- An index belongs to the service, not the app. Declaring the same thing twice is
  fine. Declaring something different under a used name is refused: remove it first.
- A new index is `building` until old documents are covered, then `ready`. A query
  that uses it early gets HTTP 409, and one that names an unknown index gets 404.
  `w.indexed(name, fast, plain)` in the library falls back to a plain query for both.

## Search words

```js
await w.declareIndexes('posts', { words: { text: ['title', 'text'] } })

const { rows } = await w.query(
  "SELECT doc_id, author_key, group_id FROM posts.words WHERE hasAllTokens(text, 'sourdough') ORDER BY newest_first LIMIT 20",
  { groups, prepare: { documents: true } },
)
```

A word index takes one to four body fields and keeps their first 10,000 characters. Its table
has the columns of `newest` plus `text`. `hasAllTokens` matches whole words quickly. `LIKE`
matches part of a word and reads more.

Declaring one on `profile` also lets the people directory search those fields. Without
it, the directory searches handles only.

## Member counts

The node keeps the size of every group, so these need no setup:

- `w.countGroupMembers(ids, { members })` answers for up to 100 groups: how many people
  joined by role, the reader's own role, and how many of `members` are in each.
- `w.byUserGroups(user, { tag, count: true })` adds how many groups there are in all.
- `w.listPeopleDirectory({ q })` and `GET /v3/groups/directory?q=` search the whole node.

Counts can be a few seconds old. A new group is counted at once. The reader's own role and who may see a group never are.
A hidden group the reader is not in is left out, as in the member list.

## Query it

Index tables sit beside ordinary services in `w.query`. Permission is applied the
same way: only groups the reader can read, for that service.

```js
const { rows, stats } = await w.query(
  "SELECT doc_id, author_key, group_id FROM posts.newest ORDER BY newest_first LIMIT 20",
  { groups, prepare: { documents: true, media: true }, explain: true },
)
```

**Pick from the index, then fetch only the winners.** Index rows have no body.
`prepare.documents` adds the current body, tags and dates to each row, and checks
access again against the original documents. A row that is gone or no longer
readable is dropped.

**Order by `newest_first`** rather than `created_at DESC`. It is the order the
index is stored in, so the node can stop early.

**`explain: true`** returns `stats` with the rows and bytes read and a hint for
each plain service the query scanned.

A plain query is also cheaper when it names its authors or documents
(`author_key IN ('a','b')`), because the node then looks only at those.

## What indexes do not do

- They do not speed up a query that does not use them.
- A formula over many rows still scores every row. Rank a set, not the node.
- **Totals are the same for everyone who can read the group.** A plain query leaves
  out people who blocked the reader. A total does not, and it also counts hidden
  documents and banned authors. The rows in `by_product` do respect all of these,
  so count those rows when it matters. Bodies stay hidden either way.
- Someone in two groups that both hold a document sees it twice, as in a plain query.

## What it costs

Measured on a million accounts, 16 vCPUs
([results](../../research/experiments/costfn/evidence/rack-indexed-20261231/RESULTS.md)):

- A write takes about 0.1 s longer.
- The index tables use about twice the disk of the documents they describe.
- The first build took 86 minutes. Reads use their old path until it is done.

## How it stays correct

`documents` and `doc_groups` remain the only authority. Everything here can be
deleted and rebuilt from them.

| Table | Sorted by | Purpose |
|---|---|---|
| `index_entries` | service, index, group, keys, newest first | the rows above |
| `index_entries_by_doc` | author, document | finds a document's old rows |
| `index_totals` | service, index, group, keys | `n` and `total` |
| `index_stamps` | author, document | detects two updates at once |
| `index_declarations`, `index_state` | name | what exists, and whether it is ready |
| `group_members_by_member` | member, group | which groups am I in |
| `index_texts` | service, index, group, newest first | words, with ClickHouse's own word index |
| `group_sizes` | group | members, and how many joined by role |
| `group_size_changes` | time | which groups to count again |

After any write to a document or its groups, the node **refreshes** that document:

1. Read the database clock. This is the refresh's version. Record it as a stamp.
2. Work out the rows the document should have now, from the originals.
3. Write those rows, and mark any older row that no longer applies as deleted.
4. If a newer stamp exists for the document, start again.
5. Read the clock again, recount each total the document touched, and write it.

The highest version wins. Why this is enough:

- A refresh starts after its own write is saved. So the refresh with the highest
  version has seen every write that finished before it.
- Step 4 covers the overlap. If the other refresh stamped before this check, this
  one repeats and sees its rows. If it stamped after, it reads this one's rows.
- Repeating a refresh gives the same rows. A retry cannot count twice.

This needs one ClickHouse server, which is what a node runs, and a clock that does
not jump backwards. On replicas, totals go wrong unless each write waits for every server
([tested](../../research/experiments/costfn/evidence/rack-replicas-20270101/RESULTS.md)).

**First build and repair use the same statement**, for many documents at once. A
build then refreshes everything written since it began before it reports `ready`.
Every five minutes a sweep refreshes documents changed recently. That repairs a
refresh lost to a crash and covers any write path that forgets to call it.

A failed refresh never fails the write. The document is saved, the failure is
logged, and the sweep fixes the index.

## Adding a new kind of total

`n` and `total` recount one key at a time, so any answer that can be worked out
from a key's rows fits: smallest, largest, distinct people, per day. To add one:
put it in the recount, expose it as a column, and add it to the recount test. The
test makes random edits, deletes and group changes, then compares with a full count.

A recount reads every row for its key. That is cheap for thousands and noticeable
for millions of likes on one post. If a node gets there, recount less often.
