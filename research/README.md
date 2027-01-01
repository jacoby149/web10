# web10 - Research Paper Strategy

> **Daily users, 1 January 2027:** how many people one server carries, from measured page
> costs and stated habits, with every assumption marked: [the model](experiments/costfn/DAU-MODEL.md).

> **Current experiment directive, 11 November 2026:**
> [derived-realism operator decisions](experiments/costfn/REALISM-DATASET-DECISIONS.md)
> preserve the complete attachment and conversation approvals; the
> [rerun plan](experiments/costfn/REALISM-RERUN-PLAN.md) is amended. New joint
> generator and independent oracle, van Mierlo-only authorship, explicit
> feasibility/attention-horizon checks, local 10k/100k floors before the 1M
> build, actual statistics review before any droplets/uploads/spend. Then
> uniform DigitalOcean pilot and measured rerun (28 GiB container / 22 GiB CH).
> V2 files/receipts and existing manuscripts stay untouched; live RD1–RD4 status
> is in the plan/sigmod-paper lane. The separately approved monitored preparation
> host is documented in [the cloud-prep record](experiments/costfn/REALISM-CLOUD-PREP.md).
> Older cloud/local/VU checkpoints below are
> history, not the current execution directive.

> **8 November actual-host follow-up:** isolated three-host small acceptance and
> a million-author dispersed restore pass. The subsequent strict concurrency
> preflight fails with six ten-second SQL timeouts; no primary load points run.
> A bounded compiler partition-pruning repair is locally tested, with diagnostic
> equivalence and a separately recorded fresh candidate replay/cleanup. See
> [the receipt](experiments/costfn/evidence/cloud-preflight-20261108.json).
> This supersedes the setup-only state below, not the manuscript/measurement gates.

> **7 November: experiment setup/design review only.** No provisioning, traffic,
> new large generation, publication or submission. The
> [study proposal](experiments/costfn/STUDY.md) and
> [design review](experiments/costfn/DESIGN-REVIEW.md) identify the claim/workload,
> corpus, comparator and instrumentation gaps before any run. The offline
> source-captured core is not a completed load study or SIGMOD readiness proof.

**Author:** Jacob Hoffman, web10 Inc.

**Working manuscript (6 November 2026, not frozen):**
[`sixth-draft/main.pdf`](sixth-draft/main.pdf), source
[`sixth-draft/main.tex`](sixth-draft/main.tex),
[`OUTLINE`](sixth-draft/OUTLINE.md),
[`DECISIONS`](sixth-draft/DECISIONS.md).
The sixth draft refines v5's stakes-first authorized-composition argument;
all five earlier manuscripts remain unchanged records. AT's custom path is
priced in synchronization/database/serving work; Solid's crawl-or-index fork
is distinct from a million-user capacity result. Genericity and experimental
limits are explicit. The [new measurement record](experiments/costfn/SIXTH-DRAFT-RESULTS.md)
records the initial DigitalOcean larger-instance restriction and the subsequent
tier-max follow-up, cancelled by the operator at 9/20 cells with partial receipts
retained and cloud deletion verified. The replacement
[frozen-dataset workflow](experiments/costfn/DATASET.md) has generated and all-row
validated 1M authors plus 20k readers; this is preparation, not capacity evidence.
No replacement cloud test is active. Historical K1000 values are not an
independent repeat or matched causal baseline. Final freeze and submission
readiness remain OPEN. Do not upload or finalize on CMT.
Historical framing notes below do not override this working manuscript.

**Target:** SIGMOD 2027 industry track

**Status:** title "Your Data, Your Rules: Extending the Decentralized Web."
The bounded [two-node IAM run](federation-demo/RESULTS.md) now exercises real
HTTPS home certification and owner-granted foreign access, removal and regrant
under cached identity. Three runs pass: the latest uses clean merged-dev
revision `0acc771e2efc` after #1360, with an empty patch and no overlay. Earlier
base-plus-patch and owner-branch receipts remain separate history. The
manuscript includes this evidence without claiming full migration,
foreign self-join, browser enrollment or production federation.

The separate [public domain-follow prototype](domain-portability-demo/RESULTS.md)
also passes desktop/375px on committed integration `0932d6643940`: the same
reader-owned website bookmark survives old API/TLS shutdown and DNS retarget to
a verified new account, without refollowing. It is research-client behavior,
not an upgrade of existing social follows; client/DNS/browser components land
separately and their normal CI/merge dependencies remain explicit.

**Updated:** 2026-11-03

**Manuscript editorial pass (2026-11-04):** the paper presents experimental
setup, results and limitations without internal PR/decision IDs or development
history. Exact source snapshots, patches and failed attempts remain in the
linked artifacts. Portability is scoped to the demonstrated public subscription,
and the comparison makes no universal exclusivity claim. Measurements and
broader evaluation/related-work review requirements are unchanged.

**Second draft (2026-11-04):** operator-directed fresh approach from the top in
[`second-draft/`](second-draft/): "take a shot at a second draft in a second
draft folder … approach it almost from the top … dont want to take anything
for granted." Same title and same verified evidence as the first draft; new
structure — data plane split out (§3), a new TikZ system-overview figure as the
visual table of contents, a new "Lessons from Running It" section (§7, the
industry-track differentiator), a Q&A-structured evaluation, and
positioning-form related work. Tectonic build: 14-page PDF = 12 body pages
(within the 12-page budget) + ~1.7 references pages; no overfull hboxes. It is
the working manuscript until the operator's review says otherwise;
[`first-draft/`](first-draft/) remains intact as the first-draft record, and
`experiments/costfn/check-paper.mjs` still verifies the first draft's committed
table until the second draft is blessed.

## The Thesis (read this first)

> Email decentralized where your data *goes*. web10 decentralizes who can
> *access* it — a uniform, user-managed access model where any principal on
> any node can hold any role in your groups, over the same user-addressed
> architecture, generalized from one data format (mail) to all data formats.

Full direction, the three-property triangle, the built-vs-in-flight honesty
bar, and what changed in the draft: **`decentralized-iam-thesis.md`**.

The old framing ("systems-integration / operational-experience report,"
"single-node, federation is future work") is superseded. The system is a
federation of nodes by design (D84); the draft was hedging *false to the
system*, not just timid. The email analogy is what makes the bold title
load-bearing: the decentralized part is an inheritance from email, not an
aspiration.

## Paper Scope

web10 is a **user-addressed network**: a federation of sovereign nodes in which
the user's client mediates cross-node reads, each node re-authorizes every read
against a verified token, and the access model is globally addressable by
construction. Content and access relationships live in a shared columnar data
plane (one ClickHouse `documents` table per node, keyed by
`(author_key, doc_id)`); applications define their own queries over
service-namespaced documents; users manage group membership and service-scoped
grants through a uniform permission vocabulary. The node also supplies
advertising, content-event, media, and result-preparation machinery.

The node is readable by design; do not imply operator-blindness. Creator
monetization is outside the paper's evaluation and does not define its gap.
No first-ever claim or universal literature gap is established — the claim is a
*generalization* of email's 50-year-old model (one format → all formats,
content routing → access control) plus a query layer, not a universal novelty
gap. The related-work gap remains OPEN (`related-work.md`); the framing is the
generalization, which is safer.

Deployment provides an opportunity to collect experience, not a substitute
for measurements. Formal production characterization, cost and synthetic
capacity results remain pending. A [live Ubuntu pilot](live-observation-2026-10-28.md)
now records dated aggregate counts and nine authenticated browsing checks;
formal capacity and comparative evaluation remain open. A preliminary
[K=10/100 trial](experiments/costfn/K100-RESULTS.md) records earlier phase-level
timings for a simplified query. The manuscript's main table now uses the later
[1,000-creator K=10/100/1000 trial](experiments/costfn/K1000-RESULTS.md) from
PR #1313, with a retained [machine-readable summary receipt](experiments/costfn/evidence/).
The datasets, hosts and source revisions differ; their samples are not pooled.
Do not imply that a simplified SQL benchmark measures
the full feed: the current nonempty path has three query calls plus content
views, with discovery and media fetches additional.

## Venue

**Current operator direction,15 November 2026:** target **CIDR next cycle**, not
SIGMOD 2027. No submission is authorized. The programme is isolated Config F
proof → separately authorized protocol integration → additive draft v7, with
personal **Independent** affiliation, never Web10 Inc or the employer. Preserve
every earlier draft; use receipt-supported conclusions, not the proposed headline
as a foregone result. See the [Fanout Arm programme](experiments/costfn/task-block-fanout-arm.md).
Exact future CIDR deadlines/eligibility have not been verified here.

### Historical SIGMOD logistics (superseded target; retained for provenance)

Verified against the [official industrial-track CFP](https://2027.sigmod.org/calls_industrial_track_papers.shtml)
on **October 28, 2026**:

- Deadline: **Tuesday, November 24, 2026, 23:59 AoE**.
- Full paper: **up to 12 pages plus references**, ACM Proceedings `sigconf`
  format, with template spacing and margins unchanged.
- **Not anonymous:** include all author names and affiliations; at least one
  author must have a non-academic affiliation.
- **CMT is open:** [SIGMODIND2027](https://cmt3.research.microsoft.com/SIGMODIND2027).
- No simultaneous submission of substantially overlapping work elsewhere.

The previous internal freeze was **November 20**. These SIGMOD logistics and the
earlier workshop ladder are historical; neither overrides the15 November CIDR
next-cycle direction above. See `conferences.md` for historical notes.

## Research Map

| Path | Purpose |
|---|---|
| `decentralized-iam-thesis.md` | **The paper's spine (read first).** The email generalization, the three-property triangle, the built-vs-in-flight honesty bar, what changed in the draft, the overclaims to avoid. |
| `cross-node-iam-demo.md` | The experiment that closes the last gap: a foreign principal granted into a group on another node, reading through the verified token, then removed and denied. Spec, blockers (H/A/B/C), minimal scope, decision gate. Does not block the draft. |
| `federation-demo/` | Local two-node TLS correctness harness: three source-specific runs pass, latest on clean merged dev 0acc771e2efc with an empty patch after #1360. Retains key/group/app/namesake/cache and cleanup controls; not public deployment or broad security evidence. |
| `domain-portability-demo/` | D97 public website-follow prototype, isolated real DNS/browser matrix and three bounded components. Final integration0932d6643940, source/input/10-capture/cleanup archive and explicit lab/production limits; not private-principal or deployed social portability. |
| `brief.md` | Bounded claim, scope and outstanding gates (pre-reframe; the thesis doc supersedes its framing) |
| `source-map.md` | Commit-pinned demonstration source counts, backend boundary and artifact links |
| `live-observation-2026-10-28.md` | Actual Ubuntu dataset/hardware snapshot and bounded authenticated browser pilot |
| `related-work.md` | Explicitly unverified comparison tasks, using the verified citation pack |
| `references/web10-references.bib` | Verified bibliography; not a completed gap analysis |
| `references/citation-mapping.md` | Placement guidance and unsupported-claim warnings |
| `evaluation-plan.md` | Production/synthetic separation, fair baselines, measurement gates, and the E4b multi-app generality demonstration |
| `multi-app-demonstration.md` | Three-part generality proof: web10-social + "Most Popular" probe + Developer B's Snake/Marketplace reading social profiles cross-app. Snake + Marketplace are built and hosted at `/docs/snake/` + `/docs/marketplace/` on the marketing UI, with the `/docs/interop` story page and an e2e gauntlet capturing screenshots |
| `digital-ocean-thinking.md` | Pre-mortem of the droplet evaluation: what each harness can claim, epistemic boundaries, cost/evidence rules, decision points |
| `cloudflare-plan.md` | Media-delivery offload plan: CDN stack, the free-vs-paid auth decision, Parts A/B/C (images / edge-verified HLS / takedown fast-path), and the dollar answer |
| `experiments/README.md` | Known harness blockers; no runnable/reproducible claim yet |
| `experiments/costfn/` | Cost-function harness and separately recorded 100-creator and 1,000-creator trials. Main paper table: K10/100/1000, 20 cells, 400 samples; A is a direct precompiled scan baseline, B/C compare per-group and batched resolution. Summary receipt and table checker retained |
| `draft/outline.md` | Industry-paper section plan |
| `first-draft/main.tex` | The first draft, intact record (12 pp including references, which start on page 12; sequential bottom-center page numbers). Tectonic builds with no horizontal overflow, remaining font/underfull and small final vertical-box warnings. Includes cross-app browser, two-node IAM and public domain-follow prototype evidence; broader deployment/performance/security gates stay open. |
| `second-draft/main.tex` | **The working manuscript (04.11.2026).** Fresh approach from the top: same title and verified evidence, new structure (data plane §3, overview figure, "Lessons from Running It" §7, Q&A evaluation, positioning related work). Tectonic: 12 body pages + ~1.7 references pages, no overfull hboxes. Pending operator review; see the "Second draft" status note above. |

## Remaining Gates

The dedicated browser runner and evidence instructions live in
[`interoperability-demo/`](interoperability-demo/). Its connected desktop/mobile
consent and join flows plus independent HTTP app/group controls now pass; see
[the dated results](interoperability-demo/RESULTS.md). This does not close the
full social-feed/performance evaluation or establish distinct browser origins
for the two marketing-hosted demo apps.

- [ ] Complete source-level comparisons, especially Solid WAC/ACP and query
  work, and narrow or withdraw any unsupported novelty distinction.
- [ ] Clear harness blockers before relying on experiment output.
- [ ] Collect attributable repeated trials and dated production observations.
- [ ] Build a matched shared-table policy baseline with the same data,
  permissions, outputs and resource budget; no physical per-user DB straw man.
- [ ] Report phase ratios separately from causal total authorization overhead.
- [ ] Record actual purchased hardware and cost, not assumed cheap-VPS prices.
- [ ] Confirm authorship, paper name and submission metadata; disclose that
  the author built and runs the system.

No manufactured measurements, conformance counts, security proofs, or claims
that unmeasured baseline policies are inexpressible.
