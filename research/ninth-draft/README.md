# Ninth draft: Your Data, Your Rules, at a Million Accounts

Rebuilt from the top on 1 January 2027 (operator: "this is what we are sending in the
research paper all the way all the adjustments we made"). [PDF](main.pdf).

**The argument:** applications can declare their own indexes and rankings inside a boundary
that each person controls. That took a million-account node from never loading a feed to
about half a second, without the node learning what a feed is.

## Build

```sh
tectonic main.tex        # named
tectonic main-anon.tex   # for review: no author, system name or links
```

9 pages with the conclusion, plus references. The limit is 12.

## Where each number comes from

All under `research/experiments/costfn/`.

| Section | Source |
|---|---|
| Before | `evidence/rack-baseline-20261231`, `evidence/rack-discover-20261231` |
| Indexes, writes, storage | `evidence/rack-indexed-20261231` |
| Rankings, reads with writes | `evidence/rack-rankings-20261231` |
| Block size | `evidence/rack-read-blocks-20270101` |
| All pages, full mix | `evidence/rack-pages-20270101` |
| Page size, where access is checked | `evidence/rack-page-sizes-20270101` |
| Daily users | `DAU-MODEL.md` |
| Replicas | `evidence/rack-replicas-20270101` |

## Before it can be submitted

- The author reads all of it and agrees with every claim, including the AI-use paragraph.
- ORCID, a CMT account, conflicts, and a reason if there is no institutional email.
- An anonymous copy of the code and receipts. `Commons` is a placeholder system name.
- Abstract January 10, paper January 17, 2027, both 11:59 PM AoE.

Worth adding if there is time: the cost of the boundary against the same query without it,
longer runs, and reads per second on two and three separate machines.
