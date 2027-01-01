# Daily users: a model with real habits

How many daily users can one server carry? Earlier answers treated everyone the same. This
one combines **measured page costs** with **stated habits**, so a change to either gives a
new answer. Run it with `python dau_model.py`.

**Written for the research paper**, which is [shelved](../../../knowledge-base/strategy/research-closeout-2026-12-11.md).
Use the limits below with any number taken from here.

## Answer, 1 January 2027

One server with 16 CPU threads and 32 GiB, 1,000,000 accounts stored:

| How Discover loads | Heavy use | Middle | Light use |
|---|---|---|---|
| 50 posts at once (today) | 6,700 | **28,000** | 104,000 |
| 6 on a phone or 12, then the same again at once | 3,900 | **17,000** | 66,000 |
| 6 or 12, then 50 only for someone who scrolls | 5,600 | **25,000** | 102,000 |

**The range matters more than the middle.** It comes from habits nobody has measured on web10.
The older 8,100 is not wrong: it assumes busier people and a sharper peak. Nothing got faster
between the two numbers.

## Small pages cost the server more

Measured, 360 visits each, every page correct:

| Posts loaded | CPU-seconds | First page finished, typical |
|---|---|---|
| 50 | 1.81 | 0.79 to 0.82 s |
| 12 | 1.36 | 0.62 to 0.65 s |
| 12, then 12 | 2.51 | 0.68 to 0.73 s |
| 6 | 1.29 | 0.61 to 0.63 s |
| 6, then 6 | 2.39 | 0.63 to 0.68 s |

Six posts cost 71% as much as fifty. Most of a load is work that does not depend on how many
posts come back: permission checks, and about 0.28 CPU-seconds to read the ranking. So two
small pages cost more than one big one. [Receipt](evidence/rack-page-sizes-20270101/page-sizes.json).

## What is measured

- **Page costs:** API and ClickHouse CPU for each screen, from bursts of one screen at a time.
- **They add up.** They predict 13.31 cores for the full mix at 5 feeds a second. It used 13.35.
- **Capacity:** that mix is the highest that kept up. At 6 a second the server fell behind.
  [Receipt](evidence/rack-pages-20270101/mixed.json).

## What is assumed

| Habit | Heavy | Middle | Light | Basis |
|---|---|---|---|---|
| Visits a day | 8 | 4 | 2 | assumption |
| Visits that only glance at Discover | 30% | 50% | 70% | operator's view that many look for about 10 seconds; the shares are guesses |
| On a phone | 60% | 80% | 90% | operator |
| Busiest minutes against the average | 5.3x | 3x | 2x | 5.3 is close to the [earlier contract](DAU-SUSTAINED-LOAD.md); the others are guesses |

**People:** 60% mostly read, 33% mostly react and 7% mostly post. This split comes from logs of
209 US users of X ([Yang et al., WWW 2026](https://doi.org/10.1145/3774904.3792964)). Their
middle visit was 139 seconds. X is not web10, and they were paid to take part.

A visit that is not a glance also opens three more Discover pages, two feed pages and sometimes
a profile, search or list. Those amounts, and how many likes and posts each kind of person
makes, are assumptions in `dau_model.py`.

**What moves the answer most**, changing one habit at a time with 50 posts:

| Habit | Daily users |
|---|---|
| Visits a day | 14,000 to 56,000 |
| Busiest minutes | 16,000 to 42,000 |
| Glances | 24,000 to 35,000 |
| Phone share | no change; it matters only when the page size depends on it |

## Limits

- One-minute bursts on one machine, with the load generator beside the server.
- Counts CPU only. Pictures, video, uploads, messages and network are not in it.
- Made-up posts and people. Phones differ here only in how many posts they ask for.

## To replace the guesses

Count, per day and without content: visits, seconds per visit, screens opened, phone or wide,
and the busiest ten minutes. web10's own numbers then replace the assumptions.
