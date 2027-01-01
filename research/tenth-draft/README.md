# Tenth draft: Your Data, Your Rules (PVLDB format)

Built for **PVLDB Volume 20** (single-blind: author name, system name and public repo links
included). [PDF](main.pdf).

Re-centers the ninth draft's million-account measurements around what makes web10 different:
- **Composition across apps:** Solid vs. AT Protocol vs. web10 diagram (`fig:compare`) and
  comparison table (`tab:compare`), plus the Mastodon ops yardstick.
- **The server mixer:** smooth weighted round-robin share bound, live screenshot of the ranking
  knobs and server mixer (`figs/controls.png`), and the fairness/non-inflation claim.
- **Scale and honest failures:** the million-account results, smaller blocks, page-size surprise,
  replicated-server permission tests, and where time actually goes.

## Build

```sh
python3 build.py   # optional: regenerates main.tex from ../ninth-draft/main.tex
tectonic main.tex  # uses the vendored PVLDB template (acmart.cls, pvldb.sty, ACM-Reference-Format.bst)
```

12 pages total (body through page 10, references start on page 11; PVLDB allows 12 body pages
excluding references).

## Still to do before submitting

- Complete the two-node mixer test (`research/mixer-demo/`) and replace the pending status in
  `§11.9` (`sec:ev-mixer`) with the real run results (including diagnosing the initial
  cursor-resume mismatch).
- Measure the boundary's overhead against an equivalent query without it, and repeat the main
  load bursts / longer run.
- Confirm ORCID, CMT account, conflicts, and affiliation wording before the abstract deadline.
- Author reads the full PDF and verifies every claim, including the AI-use disclosure.
