# Rankings — a tunable mixer that is already sorted

Part of [fast indexes](indexes.md) ([D132](../strategy/decisions.md)). **The app writes
the formula. The node reads numbers, applies it, sorts and indexes.** The node never
knows what a like, a power mean or freshness is.

## The problem

Without this, Discover scores every post on the node each time someone opens it. At a million
accounts that is 5.5 million rows and 3.9 CPU-seconds per load
([measured](../../research/experiments/costfn/evidence/rack-indexed-20261231/RESULTS.md)).
Its score uses the current time, so it changes constantly and cannot be indexed.

## Social's formula

Social keeps the exact order its mixer always gave (operator: "tune the recency to match
before"). The score is a weighted average, on a log scale, of three signals:

```text
likes, comments = strength × log(1 + count), levelling off towards 1
freshness       = e^(-age in days), which stops falling at 0.05, after about 3 days
```

**The 3-day stop needs two lists.** One stored number cannot stop counting age at a moment
that differs for each post. Two can:

| List | Score | Right for |
|---|---|---|
| Fresh | likes and comments, plus F × time posted | posts under 3 days old |
| All time | likes and comments only | posts over 3 days old |

A post's real score is the **higher** of the two. So the best 50 of each list, merged, hold
the best 50 overall. This is exact, not an estimate. The page reads both lists in one query
(`boardSql` in Social's `data/indexed.ts`), and the all-time list is the same setting with
F at 0, so it is shared.

## The simpler formula in the library

`powerMeanRanking` writes this one, which never stops counting age and needs one list.
Other apps can use it or write their own.

```text
mix   = ( L × (1 + likes)^c + C × (1 + comments)^c ) ^ (1/c)
score = log(mix) + F × time posted
```

- **L, C** are the faders for what is counted, scaled to add up to 1. With both at 0,
  the mix is 1.
- **c** is character: whether one strong number is enough, or a document needs all of
  them. At 0 it is the weighted geometric mean.
- **F** is freshness. Each day newer multiplies hotness by a fixed amount.
- `1 +` gives a new document a chance before anyone has reacted.

With only F up, the order is newest first. With only L up, it is most liked of all time.

## Why the score can be stored

Hotness at any moment is `mix × e^(-F × age)`. Its log is
`log(mix) + F × posted - F × now`. The last part is the same for every document, so
leaving it out cannot change the order. New documents start higher; old ones are never
rewritten. A score changes only when something it counts changes.

Checked with 1,728 comparisons of random documents: stored order matched live order at
several ages, for c of -1, 0 and 1, and after moving every date by ten years.

Three things that look right and are not:

- **Time as its own input to the power mean.** It then only holds still at c = 0.
  Elsewhere it drowns the other inputs as the years pass. Multiplying every input by
  the same time boost is fine, because that equals multiplying the result.
- **Scaling time from 0 to 1 over the node's life.** Twelve hours is worth less each year.
- **Storing hotness instead of its log.** At 83× a day a 64-bit float overflows in 160 days.

Reddit's published "hot" formula has the same shape. Researchers call it forward decay.

## The table

One small row for each document, group and knob setting. No bodies are copied.

```text
group | knobs                                  | score          | document, author
board | {"comments":1,"freshness":2,"likes":3} | 41,920,000,000 | ...
sorted by group, knobs, then score from high to low
```

- **`knobs` is canonical JSON text:** sorted names, no spaces, equivalent settings
  reduced to one (2/2 is 1/1). It explains itself and survives a change of knobs.
- **`score` is the log as a 64-bit whole number,** scaled by a billion.
- The first 50 rows of a setting are the page. `prepare.documents` then reads the current
  documents and checks access again.
- The score is part of the sort order, so a change writes two rows: remove the old, add
  the new.

Social's mixer has three knobs with six positions each, or 216 settings. They need 164
different lists. Newest first is not one of them; `posts.newest` already has it.

## Declaring one

```js
import { powerMeanRanking } from 'web10-npm'

const hot = powerMeanRanking({
  groups: [board],
  without: ['ad'],
  mix: {
    likes:    { total: 'reactions.by_target', where: 'like' },
    comments: { total: 'comments.by_post' },
  },
  steps: 6,
  freshness: [0, 0.5, 1, 2, 4, 8], // at 0.7 a day newer is twice as hot
})
await w.declareIndexes('posts', { hot: hot.spec })
```

The helper only builds the plain declaration below. An app can write it by hand:

```js
{
  groups: [board],
  inputs: { orders: { total: 'orders.by_product' }, stars: { total: 'reviews.by_product', value: 'total' } },
  settings: [{ popular: 1, fresh: 0 }, { popular: 1, fresh: 0.1 }],
  score: 'popular * ln(1 + orders + stars) + fresh * posted',
}
```

- **`score`** may use the inputs, the knobs, `posted` (days since 1970), numbers,
  `+ - * /`, comparisons, and `ln exp pow sqrt abs greatest least if`. The node writes
  the formula out again from those parts and refuses anything else. There is no way to
  read the current time.
- **Why the node applies it, not the app:** one person's like changes someone else's
  post. If browsers sent scores, anyone could send a fake one.
- **At most 1,024 settings in a ranking,** and 4,096 on a node. More is refused with the
  number asked for. The library drops settings that rank the same.
- `groups` names where to rank. A node has far more groups than boards.
- The node's admin declares, as with indexes. A total in use cannot be removed.

Read it like any index table. `knobs` is the text from `hot.key(...)`:

```sql
SELECT doc_id, author_key, group_id FROM posts.hot WHERE knobs = '...' ORDER BY rank LIMIT 50
```

## Changing the knobs later

Use a new name. The numbers are already stored, so the node ranks every old document for
the new knobs by itself. Nobody has to move their own posts.

1. Declare `hot2` beside `hot`. It builds in the background.
2. Read `hot2`, and fall back to `hot` until it is ready:
   `w.indexed('hot2', readNew, readOld)`.
3. Remove `hot` once you no longer want to go back.

While both exist, each change ranks both, and both use disk. The node does not match up
settings the two have in common; a build is cheap enough to repeat.

`knobs` holds real values, never positions such as "step 3", so the same text always means
the same thing within a ranking.

**Not chosen:** starting empty, which hides every older post, and asking each person to
move their own posts, which loses the posts of everyone who does not.

## Keeping it current

A write refreshes its own indexes at once, as before. Every few seconds one worker ranks
again whatever changed: written documents come from `index_stamps`, changed counts from
`index_totals`. So 500 likes in a burst cost one new rank. A position can lag by seconds;
counts do not. Nothing is queued in memory, and no Redis is needed.

`index_rank_states` keeps the numbers each document was last ranked with. A new rank:

1. saves the new numbers, marked not ranked yet;
2. writes the new rows and removes the old ones, worked out from the old numbers;
3. marks the new numbers ranked and the old ones gone.

A crash between any two steps leaves something unmarked, and the next pass finishes it.
When an old and a new score are equal they are one row, and it stays.

`python -m tests.rankings_clickhouse` checks all of this on a real ClickHouse. After random
writes, crashes at each step and two workers at once, every list must match an order worked
out in Python from raw documents, with real ages at three different times.

A ranking read runs on one thread. The winners are first in one list, and more threads each
read far past them.

## What it costs

Measured on a million accounts, 16 vCPUs
([results](../../research/experiments/costfn/evidence/rack-rankings-20261231/RESULTS.md)):
ranking fell from 3.9 CPU-seconds a load to about 0.25. Social's 164 lists of 4 million posts
take 16.6 GiB and built in 16 minutes. A like is no slower for the person who made it.

## Limits

- A page over many groups must merge their lists. One list per group suits a board.
- A rare tag inside a sorted list means reading far. Tag pages score on the spot instead.
- Equal scores go newest first.
