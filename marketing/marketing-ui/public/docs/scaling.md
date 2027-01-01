# Building an app that scales

A social app gets slow for one reason: every screen asks a question whose answer needs
the whole history. This page shows how to ask for less. It applies to any web10 app.
web10 Social uses the same public tools.

## What it buys you

One server with 16 CPU threads and 32 GB of memory, holding a million test accounts and
88 million documents:

| Screen | Plain queries | With indexes |
|---|---|---|
| Feed | Never loaded | 0.36 s, and held 7.5 loads a second |
| Discover board | Never loaded | 0.75 s, and held 6 loads a second |

These were one-minute tests on made-up data, not a promise for your app. Each write took
about 0.1 s longer, and the indexes used about twice the disk of the documents.

## 1. Pick first, fetch last

Find the 20 winners from small index rows. Then fetch only those 20 documents.

```js
const { rows } = await w.query(
  "SELECT doc_id, author_key, group_id FROM posts.newest ORDER BY newest_first LIMIT 20",
  { groups, prepare: { documents: true, media: true } },
)
```

The index holds ids, not copies. An edit shows at once, a deleted post disappears, and
access is checked again on the real document.

## 2. Keep counts, do not recount

Never read a thousand likes to show "1,000". Declare a total once, then read one row.

```js
await w.declareIndexes('reactions', { by_target: { by: ['ref_value', 'type'] } })

const { rows } = await w.query(
  "SELECT ref_value, type, n FROM reactions.by_target_totals WHERE ref_value IN ('post1', 'post2')",
  { groups },
)
```

Count for the posts on the page. Counting from "the latest 2,000 likes" shows 0 on a
popular older post.

For followers and group sizes, the node already keeps the counts. Ask for a whole page of
people in one request:

```js
const counts = await w.countGroupMembers(groupIds)
counts[groupIds[0]].joined.member // how many people joined
counts[groupIds[0]].my_role // null if the reader is not in it
```

## 3. Ask what a query read

```js
const { stats } = await w.query(sql, { groups, explain: true })
```

If `rows_read` grows with the node and not with your page, use an index. `stats.hints`
names the service that was read in full.

For search, declare the fields people search and match whole words:

```js
await w.declareIndexes('posts', { words: { text: ['title', 'text'] } })
// SELECT doc_id, author_key, group_id FROM posts.words WHERE hasAllTokens(text, 'bread') ORDER BY newest_first LIMIT 20
```

## 4. Never sort by a number that depends on now

"Two hours old" changes every second, so no index can hold it. "Posted at 3:00" never
changes, and gives the same order. Use posting time for freshness:

```text
score = log(votes) + freshness × time posted
```

Newer posts start higher, so old ones sink without being updated. Adding on this scale
is multiplying in real terms: each day newer makes a post, say, twice as hot.

For more than one signal, blend them first with a power mean:

```text
mix   = ( L × (1 + likes)^c + C × (1 + comments)^c ) ^ (1/c)
score = log(mix) + freshness × time posted
```

L and C set the balance. A low `c` wants both likes and comments, and a high `c` lets one
be enough. At `c = 0`, use `L × log(1 + likes) + C × log(1 + comments)` as `log(mix)`.
Keep time outside the power mean, or it takes over as your app gets older.

## 5. Let the node keep it sorted

Write the formula once and the node keeps every knob setting in order. The library writes
the one above for you:

```js
import { powerMeanRanking } from 'web10-npm'

const hot = powerMeanRanking({
  groups: [board],
  mix: {
    likes: { total: 'reactions.by_target', where: 'like' },
    comments: { total: 'comments.by_post' },
  },
  steps: 6,
  freshness: [0, 0.5, 1, 2, 4, 8],
})
await w.declareIndexes('posts', { hot: hot.spec })

const knobs = hot.key({ likes: 3, comments: 2, freshness: 2 })
const { rows } = await w.query(
  `SELECT doc_id, author_key FROM posts.hot WHERE knobs = '${knobs}' ORDER BY rank LIMIT 50`,
  { groups: [board], prepare: { documents: true } },
)
```

The formula is yours. For anything else, write `score` and `settings` by hand:

```js
await w.declareIndexes('products', {
  top: {
    groups: [shop],
    inputs: { orders: { total: 'orders.by_product' } },
    settings: [{ fresh: 0 }, { fresh: 0.1 }],
    score: 'ln(1 + orders) + fresh * posted', // posted is in days
  },
})
```

- `score` can use your inputs, your knobs, `posted`, `+ - * /`, comparisons, and `ln`,
  `exp`, `pow`, `sqrt`, `abs`, `greatest`, `least` and `if`.
- A ranking keeps at most 1,024 settings.
- New likes move a post within seconds.
- To change your knobs, declare a new name. The node ranks your old documents for it while
  the old one keeps working.

## 6. Share what is the same for everyone

A feed is personal. A trending page is nearly the same for everyone, so do that work once.
Add only the personal parts per visitor, such as their own likes.

## Before you launch

- The node's admin declares indexes. Each one makes later writes slower, so declare what a
  screen uses.
- Give each read a plain query to fall back on with `w.indexed(name, fast, plain)`. A new
  index takes time to build.
- Test with far more data than you have.

See [Query Engine](/docs/query-engine) for every table and rule.
