# Tenth draft: Your Data, Your Rules: Extending the Decentralized Web with web10

Built for **PVLDB Volume 20** (single-blind: author name, system name and public repo links
included). [PDF](main.pdf).

Re-centers the ninth draft's million-account measurements around what makes web10 different:
- **How it differs, in pictures:** web10 beside Solid (`figs/vs-solid.tex`), and the same three apps
  on AT Protocol, Mastodon and web10 (`figs/vs-at.tex`), with a comparison table. Also reading from
  another node, leaving a node, and one profile shown by two apps. These are redrawn from drafts
  three to eight.
- **The server mixer:** smooth weighted round-robin share bound, live screenshot of the ranking
  knobs and server mixer (`figs/controls.png`), and the fairness/non-inflation claim.
- **Scale and honest failures:** the million-account results, smaller blocks, page-size surprise,
  replicated-server permission tests, and where time actually goes.

## Build

```sh
tectonic main.tex
```

Edit `main.tex` directly. `build.py` made its first version from the ninth draft and would overwrite
later changes.

13 pages: 12 or fewer of content, which is PVLDB's limit, and references to page 13.

## Still to do before submitting

- Measure the boundary's overhead against an equivalent query without it, and repeat the main
  load bursts / longer run.
- Confirm ORCID, CMT account, conflicts, and affiliation wording before the abstract deadline.
- Author reads the full PDF and verifies every claim, including the AI-use disclosure.
