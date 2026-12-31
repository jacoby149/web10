# Rankings — a tunable mixer that is already sorted

**Status: designed, not built** ([D132](../strategy/decisions.md)). It extends
[fast indexes](indexes.md) and is generic: the node knows "keep these documents
sorted by this score", never what a like is.

## The problem

Discover scores every post on the node each time someone opens it. At a million
accounts that is 5.5 million rows and 3.9 CPU-seconds per load
([measured](../../research/experiments/costfn/evidence/rack-indexed-20261231/RESULTS.md)).
Its score uses the current time, so it changes constantly and cannot be indexed.

## The formula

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

Repeats are common. Social's mixer shows three knobs with six positions each, or 216
settings. Only 127 give a different order.

## Declaring one (proposed)

```js
await w.declareRanking('posts', {
  likes:     { count: 'reactions.by_target', where: { type: 'like' }, steps: 6 },
  comments:  { count: 'comments.by_post', steps: 6 },
  freshness: { time: 'created_at', steps: [1, 1.2, 2, 7, 30, 83] }, // times hotter per day
})
```

A shop would count orders and average stars instead. Rules:

- The node's admin declares, as with indexes.
- **At most 1,024 knob settings.** Multiply the steps of every knob, before repeats are
  removed: 6 × 6 × 6 is 216 and 8 × 8 × 8 is 512, but 8 × 8 × 8 × 8 is 4,096. The node
  refuses more with HTTP 400, builds nothing, and returns the number asked for and the limit.
- During a knob change the limit applies to the new version alone.
- A formula outside this shape stays a plain query, over a short list of candidates.

## Changing the knobs later

Scores are derived. The raw values are already kept: counts in `index_totals`, and the
posting time on the document. So the node can build lists for new knobs over old
documents by itself. No document is changed, and no author has to do anything.

1. The app declares the new knobs. The node compares them with what it has.
2. It builds only the settings that are new, in the background. The old lists stay
   current and keep serving.
3. When the new ones are ready, pages switch to them. Until then the app reads the old
   ones, through the same fallback as indexes.
4. The old lists are kept for a while, so the change can be undone, and then removed.

`knobs` therefore holds real values, such as `"freshness":2` for twice as hot per day, and
never a position such as "step 3". Equal text must always mean an equal score. Adding a
step then reuses every existing list, and a different formula gets a new version.

| Change | What is built |
|---|---|
| Relabel or reorder knobs | Nothing |
| Add a step | Only the settings that use it |
| Remove a step | Nothing; its lists are removed |
| Add a knob, or count something new | Settings that use it, after its total is built |

A person's saved setting that no longer exists moves to the nearest one.

While both versions exist, each rescore writes to both, and both use disk. The node
checks the space first. The admin sees progress and can cancel.

**Not chosen:** starting empty, which hides every older post, and asking each person to
move their own posts, which loses the posts of everyone who does not.

## Keeping it current

Reactions are saved at once. Changed documents are rescored in batches every few seconds,
so 500 likes in a burst cost one rescore. A position can lag by seconds. Counts do not.
The database already knows which totals changed, so a restart loses nothing and no Redis
or queue is needed.

## To settle while building

- **Write cost** with 4, 127, 300 and 1,024 lists on the million-account node. 1,024 is the
  operator's ceiling; lower it if writes suffer. One node also needs a limit across all its
  rankings, since ten apps at 1,024 each would be 10,240 lists.
- **Step values.** The new formula lets likes keep counting, where today's levels off.
  Show both top 50s side by side and tune before switching.
- **Filters.** A rare tag inside a sorted list means reading far. Tag pages may need
  candidates from `tagged` instead.
- **Several groups.** One list per group suits a board. A page over many groups must merge them.
- **Removed rows** collect at the top of busy lists until ClickHouse merges them.

## Done when

1. Stored order equals live order on a real ClickHouse, through random edits, deletes and
   group changes, some at the same time.
2. A page of rankings costs less than a feed at a million accounts, together with stored
   view totals.
3. A small shop ranks products with no node code of its own.
4. Knobs change on a live board: no page is empty or loses older posts, and undo works.
