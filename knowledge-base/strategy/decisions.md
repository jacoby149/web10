# decisions.md — why the big calls were made

A lightweight decision log (ADR-style). Each entry: the decision, why, and
what it rejects. Add to the TOP as new decisions land. This exists so
parallel agents and future-you don't re-litigate settled questions. Details
and task breakdowns live in `plan.txt`.

Status legend: [decided] intent set · [in-progress] · [open] still debating.
For D115–D120, **DECIDED** records operator intent, **DIRECTION** records a
chosen design awaiting its proving cell, and **PRINCIPLE** records the lesson.
MEASURED records a proving-cell verdict, not implementation or rollout.

**Reading older entries:** original rationale, operator quotations and dated
implementation receipts are historical, not retroactively revised acceptance.
Current API/storage examples use JSON and a single `ref_value`; that is not the
D116 (DECIDED) relationship target or a shipped D117 refinement. D118 is DECIDED
about representation separation; the [design map](../web10-v3/db/design-revolution.md)
links the canonical definitions and reports. Older decisions explicitly
superseded by a later entry remain visible as history.

---

### D133 — Approval before publishing: `submit` op + per-group review state [DECIDED]

Operator, 01.01.2027: "so real addition to the protocol, like another group contract feature... submit is like a create lite! ... when you create, it is inserting approved docs, which could be rescinded after the fact." Contract: [groups/reviews.md](../web10-v3/groups/reviews.md).

- **Node enforces, SDK wraps, apps style (D60).** One new group-role op (`submit`) sits beside `create`. Status (`pending`, `approved`, `rejected`, `revoked`) belongs to `(group_id, doc_id)` inside `group_hidden_docs` — never inside the author-controlled document body.
- **`create` writes no review row.** Missing row = approved on arrival, zero migration and zero extra cost for existing posting.
- **Fail-closed:** pending holds are saved before attaching or saving new text. Edits to approved submitted docs return them to `pending`. Revoked stays revoked across edits and re-attaches.
- **Node-wide switch:** `review_scope` (`off` | `discover` | `public`) + `review_services` + `review_trusted_users` sit above group contracts and can only make rules stricter. Only node admins can approve node holds (owners cannot approve themselves in their own followers group). DMs and private drafts are never held.

**Rejects:** app-only status flags (bypassable via direct API / second app), storing status in document `body`, and editing `DISCOVER_ROLES` for node-wide gating.

### D132 — Tunable feeds are kept sorted, and the app writes the formula [DECIDED]

Operator, 31.12.2026: "still want to satisfy that product premise of highly tuneable
feed" and "has to let people who make apps make their own knobs". The score becomes a
power mean of what is counted, times a freshness boost, stored as its log. It never
depends on the current time, so every knob setting can be a sorted list of ids. Knob
settings are stored as readable JSON text. Contract: [rankings](../web10-v3/rankings.md).

- **The formula belongs to the app** (operator: "math complexity / scoring algorithm is
  developer side"). It is text the node applies to its own counts. The power mean lives in
  the library. Browsers never send scores, because one person's like changes someone
  else's post and a sent score could be faked.
- **Social's order does not change** (operator: "tune the recency to match before"). Age
  still stops counting after about 3 days, by merging a fresh list and an all-time list.
- A ranking has at most 1,024 knob settings. The node refuses more.
- Knobs change by declaring a new name. The node ranks old documents for it from stored
  counts while the old one keeps serving. Nobody has to move their own posts.
- Discover should cost less than a feed, because it is nearly the same for everyone.

**Rejects:** scoring every post per visit, copying posts into lists, Redis for ranking,
and knobs built into the node.

### D131 — Speed comes from indexes any app can declare, not from work on Social [DECIDED]

Operator, 31.12.2026: "i want to do this in a way that a dev can leverage this for
any web10 app". Every document is indexed by group, tag and link. An app can add its
own keys and totals. Feed and Discover use the same public tables as everyone else.
More kinds of total are added over time. This carries D114, D116, D119 and D120 into
the product. Contract: [fast indexes](../web10-v3/indexes.md).

- **Totals are shared.** Everyone who can read a group sees the same number, so a like
  from someone who blocked you counts. The research totals were built per reader and
  could not be kept up to date for a whole node.
- **Apps name the index they use.** The node does not rewrite queries behind them.
- **The node's admin declares,** because each index adds work to every later write.
- Fanout (D113) waits until a measured feed still needs it.

**Rejects:** Social-only tables in the node, app code running on writes, and porting
the research adapters.

### D130 — One tool server for the whole protocol; the connection decides what works [DECIDED]

Operator, 29.12.2026: "i want this to be generic and EVERYTHING can be done with
this MCP." The design case is an emergency: the operator's assistant connects to a
node, finds what is wrong and fixes it, with no browser or database. This replaces
separate user and admin servers. Operator powers must be named on the approval
screen and approved there, so an admin's everyday assistant does not silently carry
them. Moderation works on any node for its admin. Acting as anyone stays on demo
nodes (D129). Plan: [assistant connections](assistant-connections.md).

**Rejects:** two servers, cross-node credentials, a platform-wide role, and tools for
anything the product itself cannot do.

### D129 — Assistants connect as the person; acting as anyone is a demo-node switch [DECIDED]

Operator, 29.12.2026, on the admin and MCP programme. A connected assistant acts
with the person's own permissions and is refused everywhere by default. Its
actions privately record which app made them. The identity grant works only where
`ADMIN_ACT_AS_ANYONE` is on: off by default and on web10.app, on for the
TorahAnytime demo. There the grant holder's assistant may use it through the same
connection. Seeded activity stays marked in the data. Plan:
[assistant connections](assistant-connections.md).

**Rejects:** a separate admin connection, and assistant actions that cannot be
told apart from the person's in the data.

### D128 — The home page is the app store [DECIDED; replaces D125's homepage choice]

Operator, 28 December 2026: "it gives the home page a purpose to on whitelabel
deployments as well. it is the app store of that deployment".

`/` is the store. It features web10 social, web10 Ink, web10 Drive and Web10
Worlds, in that order, to show social, blogs, documents and games: a whole
internet, not only a social app. Social leads so web10 is not mistaken for a
Minecraft copy. The Revolution page moves to `/revolution` unchanged, team photo
included. Copy says what each app does; owning your data stays on that page.

App tags come from the app's own manifest, not the anonymous register call, and
the node does not store them (D60). This also replaces "no promotion": featured apps are
hand-picked. Details: [app-store-categories.md](app-store-categories.md).

### D127 — Give web10 Social a blue accent [DECIDED]

Carry the app icon's blue into Social's own Light and Dark appearances: the
selected navigation, links, buttons, focus rings and ambient glow. Keep the
neutral reading surfaces and existing appearance choices. This is not a palette
change for Hub or marketing, and does not recolor profile or post content.
Tokens and contrast rules: [Social blue accent](design.md#social-blue-accent).

### D126 — Make Revolution the marketing design language [DECIDED]

Carry the homepage's navy, sky, Georgia and Jost styling through the
marketing site and App Store. Keep a blue-toned Light option, the fractal
unique to the homepage, and the social and authenticator design unchanged.
Flatten the header to Home, App Store, Freedom, Docs and Appearance; keep
old Trending and Join links working. Retire the Everything App pitch and
redirect its old URL home: demonstrate the product rather than promise it.
Tokens and scope: [design.md §13](design.md#marketing-wide-revolution-styling).

### D125 — Essay-length post bodies clamp with a per-post "See more" toggle; the clamp is a budget, not a wall [DECIDED]

**Operator, 25 November 2026** (screenshot of a wall-of-text post that took
over the feed): "on web10, posts and videos can have text that goes on
forever, like over 20 lines maybe there should be a See More.... button that
expands it if interested? like a toggle to expand contract per post, and the
video descriptions … that shouldn't happen" (an essay dominating the feed).

**Decided** — (1) A post's body (a post's `text`, D82/D85) is clamped **only
when it is essay-length**: its natural rendered height exceeds **20 body
lines ≈ 455px** at `text-sm leading-relaxed` — the operator's "over 20
lines" line, in height (the height is what dominates a feed; characters wrap
differently at every width). Everything shorter renders exactly as before —
no clamp style, no toggle, zero drift. (2) The clamp budgets: **6 lines on
the feed card** (the teaser's height budget, the `line-clamp-6` idiom),
**12 lines on the detail surfaces** (the lightbox / the watch page / the
permalink — a reading column earns the bigger budget; the video's
description is the motivating case). (3) The clamp carries the escape: a
per-post **"See more" / "See less" toggle** (the link voice, `brand-300`)
under a fading scrim that blends the clamp's foot into the surface's own
background token — the clamp is a budget, not a wall. (4) The toggle state is
**interaction state, not screen state** (the comment-thread open/close
precedent: a local per-post `useState`, not a URL param) — the deep-link rule
governs screens, and the feed holds a dozen posts each with its own
expanded/collapsed state. The shorts lens's `?description=1` is the exception
that proves the rule (a SHEET — a distinct surface with its own route — not
an inline clamp). (5) **Embeds are not essays**: a link-only post whose body
is a provider player card (the D99 unfurl) sits under the trigger's height
and renders unclamped — the clamp never cuts a player or a card. (6) One
component, every surface: `ExpandablePostBody` (the social app's
`Feed/ExpandablePostBody.tsx`) wraps the ONE `<PostBody>` (the D85 read side,
the density passed through), so the clamp never forks the renderer.

**Why a measured height, not a character count:** the gate has to decide at
the reader's width — a post that is 30 lines at 375px is ~18 at 1440px. A
character threshold would clamp the same post on desktop and not on mobile
(or vice versa); the height is the invariant. The measurement is a
`useLayoutEffect` (before paint — the toggle appears in the first frame, no
flash, no layout jump), re-measured on resize (debounced) and on text /
budget change; a width change that makes the content fit the trigger again
exits the clamp entirely.

**All client-side, zero node surface (D60):** the clamp is a presentation
rule on the existing `posts` docs — no node column / endpoint / contract.
The social app's summary + full surfaces get it; the marketing discover card
keeps its fixed `line-clamp-6` + click-through (a teaser wall, not a reading
surface); the shorts lens keeps its description sheet; the profile quote
tile keeps its title-only teaser.

**Rejected:** a fixed `line-clamp` on every card body regardless of length
(the pre-D125 spec ideal — it would clamp a 3-line caption's card and cut
embed-heavy posts); a character-count gate (width-blind, the drift case
above); URL-owning the expand state on the feed (a dozen posts × their clamp
state in one query string); a second renderer for the clamped copy (the ONE
`<PostBody>` stays the single locked sanitize choke point, D85).

Full contract: `web10-v3/social/post-render.md` ("The long-body expand
rule"); the render densities: `web10-v3/social/rich-text.md`.

### D124 — Agreeing billboard pins coalesce; distinct full creative targets conflict [DECIDED; amends D115]

**Jacob Hoffman, 22 November 2026.** Deliberately change the isolated composition's
duplicate-pin semantics: previously any second live pin for a full-key post
refused, even for the same ad. Now a nonempty eligible live-pin set may name
exactly one full `(target_author,target_id)` creative identity. Agreeing pins
serve it once; distinct targets refuse. One creative may serve many posts.
Zero eligible live pins remains the ordinary no-ad outcome.

Every eligible pin is validated before coalescing. A malformed or placement-
unauthorized agreeing pin still refuses. Existing SQL eligibility exclusions (notably failed
post_author agreement) retain omission semantics; they do not become new request
failures. Superseded/withdrawn/deleted/service-moved/root-moved versions are
resolved and excluded exactly as before. Among agreeing author/node placements,
author wins independently of row order, and its existing target-author
entitlement still applies. Distinct-target collisions refuse even if one target
would later be unreadable. Creative read authority remains canonical/current;
an absent/unreadable creative keeps the existing no-ad omission, not a new
request-level refusal.

This is a named behaviour amendment, never a parity-preserving optimization.
Update the independent immutable-placement oracle and ads gate in the same
source PR; retain banked fixture documents/links and historical outcomes.
Post-time roll/round robin, fixed placement, full-key identities and all other
D115 rules remain unchanged. The post-side pin names a passive creative target;
this does not invert refs or make creatives claim slots.

Workstream A lands alone before the uniform select/materialize workstream.
Neither source task grants a lease/native run, and uniform measurement stays
behind the row-model run on a separate fresh admission. No production API,
cache, budget or audit-rule change. Contract:
`research/experiments/costfn/ALL-FIXES-THEN-MEASURE.md`.

### D123 — Audit raw event reads by question, with one exact deduplication shape [DECIDED; measurement policy]

**Jacob Hoffman, 21 November 2026.** The research statement audit must deny raw
event metric fallbacks, not the platform's existing bounded delivery-history
lookup merely because both touch `content_events`. Admit only a single-table
SELECT of `doc_id,max(seen_at)`, grouped by `doc_id`, with exactly string-literal
equalities on service, reader_key, surface and event_type=`delivery`, plus a
nonempty literal candidate `doc_id IN (...)` list. No join, subquery, other
aggregate/selected column, HAVING or extra predicate/clause is admitted. Parsed
shape is the durable identity; attempt-specific SQL digests are evidence, not
an allowlist. Every deviation remains denied.

Name the admitted inventory stage `delivery_dedup_raw_read` and retain its full
native rows, bytes and duration in additive captured accounting. Never drop the
read, move it outside measurement or hide it in unclassified work. Retired
projection/ad-inventory checks and duplicate/digest verification remain intact.
At the research-controller -> ClickHouse statement-audit boundary, this changes
measurement classification only; production API/deduplication, budgets, oracle,
gates and the row bridge remain unchanged.

Attempt6/PR#1604 remains banked with INCOMPLETE decomposition and NOT RUN row
measurements. Offline replay under the new policy does not rewrite those outcomes
or grant native acceptance. Source-only reconciliation merges first; a fresh
all-fixes→row-model run still requires Jacob's explicit admission. No lease or
native execution follows from this decision. Contract:
`research/experiments/costfn/ALL-FIXES-THEN-MEASURE.md`.

### D122 — Platform analytics owns its physical events layout [DECIDED]

**Jacob Hoffman, 20 November 2026.** The platform owns the auxiliary analytics
layer, including the physical arrangement of `content_events`, in experiments
and in production. The old fence against changing that layout is lifted;
`documents` and the measured fanout/tally/refs/aggregate layouts remain frozen.
The logical dataset does not change: all1,600,000,000 event values are retained.

For the newly admitted composition→row-model attempt, clone every live event
column/type, partition by `toDate(seen_at)` and retain `(doc_id,reader_key)` order
inside each day. One sorted INSERT reads the old source once for rebuilding;
never rebuild with per-day inserts against the old layout. Separate old/new
full-population, per-day counts and per-day all-column hash censuses must agree
before the new table takes the name. Preserve both censuses and native rebuild
I/O/time/memory receipts. Seed amplification is reported, not a failure gate.

The same directive replaces the inherited four-hour race with a24-hour self-kill
backstop, sized for the whole run. The programme has$1,000; report actual lease
costs, not a renewed$2/four-hour stop. Agent supervision and owned self-kill
timers remain; no guardian. Source repair merges separately, then exact-source
controls/admission/bindings precede one fresh lease and the unchanged ordered
gates/composition/row cell. Earlier attempts stay banked. This decision does not
deploy a production migration. Contract: [costfn](../../research/experiments/costfn/ALL-FIXES-THEN-MEASURE.md).

### D121 — Target SIGMOD RESEARCH, January round of the 2028 cycle [DECIDED]

**Jacob Hoffman, 19 November 2026.** Deliberately choose the research-track bar,
not the old industrial-track submission or CIDR fallback. If that January
round rejects the paper, revise for PVLDB's monthly research rounds, without
simultaneous submission. The existing twelve-page plan is unchanged. The
canonical dates, forecast-versus-official distinction and re-verification gate
live in [paper-submission.md](paper-submission.md); this decision admits no
submission, new measurements, cloud work or manuscript rewrite.

### D120 — Answer the question once, rather than over-read on every request [PRINCIPLE]

**Jacob Hoffman, 19 November 2026.** The programme's unifying lesson is
over-reading: a question without a suitable access path is answered by scanning
the store again. The remedy is uniform, not a fresh social-specific table for
each symptom (D60): pre-answer declared question shapes at write/setup time.
Fanout supplies delivery (D109/D113), tallies supply numbers (D114), aggregates
supply views, and satellites supply relationships and typed values (D116/D117).
Reads should be bounded seeks over those shapes, not rediscoveries of history.

**Receipts, not a new result:** the motivating measurements live only in the
[treated-completion report](../../research/experiments/costfn/evidence/engagement-finish-20261118/RESULTS.md),
[views report](../../research/experiments/costfn/evidence/engagement26-20261118/RESULTS.md)
and [qualified tally report](../../research/experiments/costfn/evidence/engagement-tally-20261119/RESULTS.md).
Their measurement scopes and limitations control any use of those facts; the
[design map](../web10-v3/db/design-revolution.md) indexes them without duplicating
the figures. D114's missing paired-domain proof is now banked in the
[stdin-fixed attempt](../../research/experiments/costfn/evidence/all-fixes-stdin-20261119/RESULTS.md);
its aggregate setup STOP still blocks formal composition acceptance.

In the row-model direction, declaring a value or relationship and indexing it
are the same act: no future declared question shape should be born unindexed.
That is the design obligation, **not proof that arbitrary future queries are
automatically indexed or cheap**. Read queries must exploit the layouts; new
question shapes still need suitable access paths and measurement. No new
`documents` projections are intended in that model: needing one is a smell
that a value or relationship remains trapped inside a document. The pending
composition and assembly cells decide costs; §8/production remain gated.

### D119 — Apps declare typed keys; writes enforce the declaration [DIRECTION; cell pending]

**Jacob Hoffman, 19 November 2026.** Apps declare document keys **with types**
where they use the web10 API. A wrong type is rejected at write, not discovered
by casting on read. The declaration tells the platform which type-sorted
satellite receives the value (D117). Declaring a key is data, not a migration:
no `ALTER TABLE`, no rebuild; schemaless flexibility survives with types attached.

Jacob welcomes strong typing in web10-social's API usage; modifying that usage
is future work, not part of this documentation task. Key/type semantics stay
data under D60. This does not specify a new endpoint, declaration syntax or
compatibility rollout, and does not claim present API enforcement. The row-model
proving cell is pending behind the all-fixes run; protocol integration and §8
remain separate gates. Rejects: untyped ingest followed by read-time guesses,
and treating every newly declared key as a physical schema migration.

### D118 — Storage shape is not export shape [DECIDED]

**Jacob Hoffman, 19 November 2026.** Retire the assumption that data must be
stored as it is exported. A node's internal storage is its own business. At the
API -> app/UI boundary, the API assembles and serializes the exported document;
that response format does not prescribe API -> ClickHouse storage. Exports are rare; reads are
constant. Do not charge every query for preserving the export representation.

The wire/export document format and protocol surface do not change under this
principle. Existing features must remain deliverable from the row shape; this
is a requirement, not a claim that they have been verified. Serving a complete
document also pays assembly cost, which D117 explicitly measures. Strong-typing
surface work (D119) is a separate pending direction, not silently shipped by
this internal-storage decision. Rejects: export format dictating physical
layout, deleting canonical research JSON before replacement proof, and using
storage freedom as permission to break clients. No migration or rollout here.

<a id="d117--documents-become-versioned-pointers-to-immutable-typed-rows-direction-cell-pending"></a>

### D117 — Documents become versioned pointers to immutable typed rows [MEASURED; maximal rejected]

**23 November 2026 verdict:** all six post-family comparisons matched exactly
and crossed the pre-committed order-of-magnitude test. Reject decomposition of
the full payload in this maximal layout. Retain the refinement: queryable values
as rows, payload as document content. This is not implementation or native proof
of a replacement design. [Completed cell and measured costs](../../research/experiments/costfn/evidence/row-model-4096-20261123/RESULTS.md).

**Original hypothesis, retained for context.**

**Jacob Hoffman, 19 November 2026:** these are “revolutionary changes to the
system.” The chosen direction is the maximal row model, not merely a few
extracted JSON fields. Its seven storage rules are:

1. Storage contains only skinny typed rows; **no JSON is stored**. JSON is the
   API wire format, parsed once at ingest, not extracted or cast on reads.
2. A document is pointers `(doc_id, key, type, value_row_id)`. Key and type are
   dictionary-coded **data**. Zero pointers beyond identity is normal: likes,
   follows and pins are already pointer-bag documents.
3. Values live in per-type satellites—text, integers, floats, timestamps, and
   other required types—sorted for their types' questions. Tables name types,
   never app concepts (D60).
4. Value rows have their own identities, are immutable and may be shared.
   Store a value once and point to it from many documents; edits create values.
5. **Versioning lives on pointers.** The winning pointer per key at the
   document's current version is its state; deletion is a pointer tombstone.
   This winner discipline is the consistency core: the intended design has no
   fat canonical row to fall back on.
6. Edges are pointers whose value table is documents itself. The N-ref
   satellite (D116) is the first instalment. Counters and events are already
   rows and do not change.
7. Assemble winners only. Seek displayed keys for candidate work; assemble a
   full document only when opened or served, including the page's winners.

**Honest refinement.** The banked improvements concern queryable values:
values sought, filtered, sorted, counted or traversed. Payload decomposition
buys uniformity, not an already-measured speedup. The maximal cell's bet is
**assembly economics**; it must include payload text rather than quietly test
only the cheaper refinement.

**Pre-committed verdicts:** exact parity plus same-cost-class feed/post-open
assembly supports maximal decomposition **at page scale only**. Exact parity
with order-of-magnitude costlier assembly rejects the maximal version and banks
the refinement: queryable values as rows, payload as document content. A parity
mismatch blocks measurement. The completed cell triggered the rejection rule.

**Proof order and admitted scope:** “make all the fixes, then do the experiments.”
Row-model source preparation is necessary before spending on runs, but its
measured cell queues **after** all-fixes banking, not inside or instead of it.
The isolated post-family experiment retains canonical JSON as build source,
independent oracle and fallback; the treatment stores no JSON and assembles
without read extraction. That experimental safety net does not contradict the
intended no-fat-fallback model. Verify ordinary/paired/fat/sample keys, edits,
tombstones, shared values and zero-payload documents, then separately price
displayed-key/feed and full post-open assembly. Other families, garbage
collection, production and §8 are not admitted by this record. Contract:
[`ROW-MODEL-QUEUED.md`](../../research/experiments/costfn/ROW-MODEL-QUEUED.md).
The completed cell is isolated post-family assembly evidence, not production acceptance.

### D116 — Docs are nodes, refs are edges: a generic N-ref satellite [DECIDED]

**Jacob Hoffman, 19 November 2026:** “docs are nodes, refs are edges.” A single
`ref_value` column is vestigial as the intended relationship design: a column
holds one value; an edge table holds N connections.

A generic pairs satellite of `(doc_id, ref_id)` edges is **derived from canonical
documents**, rebuildable and never authoritative. A document may carry N refs.
Exactly one ref is the governing root; it alone decides group scope and
permissions. Other refs are targets, not extra grants. A pair's role is data,
never schema (D60). Sort `(ref_id, doc_id)`, carrying `author_key` as payload;
retain full document identity when resolving candidates. A transposed sorting
for reverse questions is future work, not a second admitted layout.

The satellite is the new standard store furniture for this research direction.
The **17 November mandatory `ref_sorted` furniture rule is superseded**: retire
that projection in the treated composition **once the satellite proves parity
on the same questions**. Preserve historical projection stores, source and
receipts; no production projection is removed by this decision. Current
canonical winners/tombstones/attachments/policy still decide what is served.
Neither a stale edge nor an extra target grants access. D117 generalizes edges
to typed pointers; that later direction is not required to call these edges
derived in the present canonical-document experiment. All-fixes refs census,
paired coverage and native composition costs remain pending; see
[`ALL-FIXES-THEN-MEASURE.md`](../../research/experiments/costfn/ALL-FIXES-THEN-MEASURE.md).

### D115 — Ads are a billboard, not a tracker [DECIDED]

**Jacob Hoffman, 19 November 2026.** Ads are static documents, created once and
reused on any number of posts: the same ad for everyone who sees it—“a billboard,
not a tracker.” No reader mining and no per-viewer targeting.

Placement is a **pin document**: its ref is the post (governing root), and its
body/second ref names the ad (target). Pins are authored, versioned and deletable
documents, expressed through generic primitives (D60/D116), not a social-only
node table or endpoint. The author's ad **always wins** their post's slot; a
node ad never replaces it, rotates over it or outbids it.

Placement is decided **when the post is made**. The API selects from a
collection: the author's own ads first; only an otherwise-unpinned post gets a
node-ratio roll. The ratio is a node constant (operator example **5%**, not a
new default). On a hit, choose from the node's collection. **Round robin** is
the recorded selection rule; random is mechanically equivalent for this
placement model. Once pinned, the association remains with that post forever:
never repick at read time. “Forever” rules out automatic reassignment, not the
document's explicit version/delete lifecycle or current access/deletion checks.
Node ads monetize otherwise-empty slots because not every author is an influencer.

The motivating old inventory statement's exact cost and per-composition scope
are banked in the [treated-completion report](../../research/experiments/costfn/evidence/engagement-finish-20261118/RESULTS.md).
The intended treatment deletes that read-time inventory scan and
resolves ads through the refs satellite; it does not merely cache its answer.
The exact scan receipt is banked, while the approximate inventory size is
operator context. The all-fixes directive admits remodel fixtures and measurement;
its research placements are setup-time analogues, **not implemented production
post-time selection**. Results pending, no §8/production claim. This supersedes
older read-time rotation/node-overlay design, retaining its history in
[ads-dissemination.md](../web10-v3/social/ads-dissemination.md),
[ads-catalog.md](../web10-v3/social/ads-catalog.md) and
[node-ads.md](../web10-v3/social/node-ads.md).

### D114 — Tallying is a generic maintained satellite in the fanout family [decided; research first]

**The original missing20-root paired verification gap now has native proof.**
The [stdin-fixed attempt](../../research/experiments/costfn/evidence/all-fixes-stdin-20261119/RESULTS.md)
banks exact value/domain checks over all actual roots in all five native domains,
audited off-host against original SQL hashes and terminal receipts. Its formal
composition gates remain BLOCKED after aggregate seed241; this is not whole-feed
or production acceptance. The [first tally report/domain audit](../../research/experiments/costfn/evidence/engagement-tally-20261119/RESULTS.md)
retains its untested-domain history, raw PASS flags, costs and original FAILs.

**Jacob Hoffman,18 November2026:** feed reads fetch ready numbers from the
`counting_numbers` abstraction instead of counting canonical documents again.
Counter kinds/targeting semantics are data (D60); the table remains generic for
notes, music, shops and social apps. Canonical source/policy authority still
governs each certified scope. Root and finer-target contributions retain their
distinct displayed-count meanings. This run builds/verifies setup tallies on
the migrated research copy, then measures the unchanged complete composition
with only its displayed-count reads redirected. It does not implement or admit
live production maintenance, invalidation, endpoints,§8 or rollout. Contract:
`web10-v3/db/tallies.md`; run: existing engagement task block. PR#1590 FAILs remain
banked; count-stage collapse, not the unrelated preparation/views remainder,
judges this treatment.

### D113 — Group delivery is built-in and hybrid; canonical state remains authority [research design approved; native gates open]

**Operator, 15.11.2026:** "it is just built in, always ready for scale no
matter the everything app!" Follow-up: tombstoning remains canonical, stale
fanout pointers are discarded, and "we need to spec this before we build this
i want to know the shape". The supplied Config F task supplies the original
1,000-member proposal, approximately 200-pointer reader window and experiment
gates. The operator subsequently chose **2,000 members** as the default "normie
celebrity cutoff", superseding the original cutoff, not its historical receipts.

**Decision.** Intended platform architecture has canonical documents plus a
generic, derived recipient-pointer table from the outset, for every document
published into a group. Under 2,000 members: fanout through group-contract
recipient rules. At/over 2,000: indexed group/time seek. Merge candidates and
resolve current canonical content/attachments/access before serving. A pointer
is not a body copy or a permission. Latest-version tombstones win before deletion
filtering; cleanup may lag rejection. D60 remains binding for all apps.

**Write/read separation, operator clarification:** "the write always does the
fanout!!!! the read queries aka query engione still need to be written well to
take advantage!" Every group publication automatically maintains delivery state,
independent of query usage; the existing cutoff bounds recipient expansion.
Query-engine/read-query work must explicitly exploit pointers and seeks. Neither
table existence nor write maintenance makes arbitrary existing queries fast.

**Experiment-before-integration, operator clarification:** "pass all the
performance benches then do the fanout to the broader system". Implement and
measure the candidate's writes and layout-aware reads in isolated Config F first,
after design closure and fresh operational admission. All required §8 response,
write, lifecycle, rebuild and admitted stress gates must pass before broader
platform integration is proposed. Main-only speed or a fanout microbenchmark is
insufficient. Failed/missing evidence blocks integration; a PASS is not automatic
deployment approval. The broader runtime/schema remains unchanged during proof.

**Rejects:** app-specific fanout infrastructure, scale-triggered content migration,
synchronous all-recipient pointer cleanup as a deletion gate, satellite-as-authority,
and the claim that documents alone encode attachment/subscription/access history.
The 1,999-pointer ceiling is per small-group publication, not per multi-group write.
`fanout_member_cutoff` is distinct from benchmark K (reader-followed group count);
the default still needs experiment validation, including write cost and the
1,999↔2,000 cutoff. Existing K20/K1000 cells and admission gates are unchanged.

**Node Settings follow-up:** the operator asks to make the cutoff configurable,
or plan it. `fanout_member_cutoff` is a planned persisted node-wide admin setting,
default 2,000, shared by write routing and read planning. Bounds, exact UI/API
placement, propagation and safe reclassification/backfill/rollback remain design
closure work. Configured recipient bounds scale as cutoff minus one; 1,999 is the
default-only bound. No settings/runtime implementation precedes experiment proof.

**Corrected Fanout Arm programme:** physical table name **`fanout`** is settled
as generic platform delivery infrastructure. Retained task/programme:
`research/experiments/costfn/task-block-fanout-arm.md`; proposed closure artifacts:
`ARM-F-DESIGN-CLOSURE.md` in the same directory. Eight decision artifacts need
operator approval before code; fresh paid admission and a stage-attributed P
baseline precede F build. Broader protocol implementation requires a separate go
after all gates and the integration proposal. Draft v7 follows those steps,
additive, personal Independent affiliation, CIDR next cycle; no SIGMOD 2027
submission. The proposed headline is a hypothesis, not a result. No gate passed
or paid resource admitted by recording the programme.

**Concurrent load addendum:** Config F must pass a full reader+writer cell,
not readers alone: declared37k-DAU profile,100 real publishes/sec with full
canonical membership count/recipient query and coordinator/contract writes,
plus10 mixed-lane follows/sec, sustained concurrently for ten minutes. Same
complete-response read budget and errors<1% apply; report under-load publish
p95/follow completion and reconciled pointer/physical writes. Lost/duplicated
delivery or a stop-rule/parity failure stops. This changes evidence required,
not architecture or paid admission; the task block records full accounting.

**Research approval/correction,15 November:** the operator approves the bounded
model, replacing the proposed membership counter with one canonical
`group_members` pass supplying count and recipients. `counting_numbers` stays
engagement-only. Fanout inserts are append-only; no per-insert reader-list rerank;
logical200 cap is applied at read plus amortized background trim. The research
coordinator/intent journal/idempotent reconcile must exercise real authorized
publish/follow paths. Inspect the captured query without editing its oracle;
its attachment multiplicity permits the approved separately labelled identical
P/F document-stream contract. Disposable satellite rebuild/revalidation is
inside the timer, never a generation-guard bypass. Settings range is deferred
to integration, not an experiment gate. Exact DDL/hook hashes/approval and trial
schedule are folded into `ARM-F-DESIGN-CLOSURE.md`, not a fifth planning document.

The operator grants one fresh isolated DO run, four hours/$2 compute, unchanged
32/28/22GiB/24.8.14.39/10s/>10M-row limits, full archive hash verification and
layered cleanup with deadline reported. Concurrent DAU R+W is required; T7
requires separate admission after T2-F/T6-F. Host/deadline binding and all native
build/performance gates remain unexecuted. Spec:
[db/group-delivery.md](../web10-v3/db/group-delivery.md). No production change;
historical receipts are not reclassified and views treatment stays off.

### D112 — The dominant GTM is org-to-org; the creator/influencer track is archived, not erased [decided]

**Operator, 15.11.2026:** "now the dominating strategy should be b2b or o2o
org to org bus 2 bus, getting the world online, much more similar to the old
internet in that way, node by node." Same-session customer clarification:
the track is "organizations looking to spread a positive message but dont
have in house social media capabilities, they dont want to be mixed up with
the ick of current social media, helps keep a hygenic but connected
technology approach for them" (verbatim: `torah-anytime.md`).

**The decision.** The dominant go-to-market strategy is **org-to-org
(o2o/B2B)**: organizations run their own web10 nodes (their brand,
community, content policy), and the network grows node by node,
old-internet style. New dominant-strategy doc: `strategy/org-to-org.md`.
Torah Anytime is the first anchor org (`strategy/torah-anytime.md`). The
influencer/creator strategy — the 100-name outreach machine, M0 kill test,
20-pitch sales kit, segment splits and sourcer tooling — moved **unchanged**
to `strategy/archive/creator-influencer-track/` (`outreach.md`,
`outreach_batch1.md`, `outreach_prospects.md`, `outreach_prospects_full.md`,
`outreach_sourcer.py`); nothing was erased or rewritten. It is no longer the
dominant frame and is not authorized for execution by this decision.

**What it rejects.** (1) Leading org prospects with the banned-creator
story — different customer, different pain, different frame; the partner
track uses the hygienic-but-connected frame recorded in `torah-anytime.md`.
(2) Treating "archived" as "deleted" — the track's docs stay readable and
stay in the `web10web10!` re-read stack (via `AGENTS-RITUALS.md`).
(3) Any claim the product changed — D20, D41, D60 and the generic API are
untouched; this is a GTM realignment, and the white-label kit
(DEMO/THEME/TABS/TA items) is now the reusable onboarding surface for every
org, not a partner special.

**Open:** the org pipeline itself (segments, sourcing, kill gate, pitch
copy — the M0 equivalent) is unscoped; a new lane item when the operator
wants it.

### D111 — Marketing sends readers to social; it does not replicate discovery [decided]

**13.11.2026 — operator:** Trending should be just a link to
`https://social.web10.app/feed`, not another social browsing implementation.
Marketing explains the product; social delivers public discovery without a
forced sign-in. Use the configured social origin for dev/self-hosted builds and
ordinary same-tab links. Legacy Trending URLs replace-navigate to social, keeping
supported public destinations/filters; do not transfer credentials or marketing
server preferences. Remove the marketing-only replica and its parity tests, not
shared code still used by social or unrelated marketing pages. This supersedes
the marketing feed/directory parity requirement, not social's discovery contracts.

**Operator follow-up, same day:** the marketing `/groups/:id` detail page has
no current navigation entry. Retire it and the unrouted GroupDirectory/GroupCard
with their tests rather than preserve another social replica. Delete the
group-detail route outright: the operator explicitly rejects compatibility
redirects for this unsurfaced page. App Store reliable images and social/shared
runtime remain intact.

### D110 — Hashtags are a body-derived token with a public board, never a doc tag [decided]

**11.11.2026 — operator:** "how do # hashtags work? can i add them to a post?"
+ "yeah, we need to build this, hashtagging." The post body's second social
token (the @mention, D85, is the first): type `#walking` in the caption and it
renders highlighted + tappable on every read surface, landing on the public
board of posts that carry the hashtag.

**The decision: hashtags live in a derived `body.hashtags` field, NOT the doc
`tags` column.** The `tags` column is the machine's vocabulary (`short`,
`video`, `music`, `ad`, `product`, `album:<id>` — the render-time gates and
the ad-inventory split key off it); user prose written there could reclassify
a post (`#short` in a caption would Short a text post, `#ad` would make it ad
inventory). The reserved-tag guard polices only the ad trio because only that
trio was user-reachable — a growing blacklist is a foot-gun. The hashtag is
app-derived from the markdown body at write time (the `mention_usernames`
precedent, D85): `createPost`/`updatePost` parse the body, store
lowercase-deduped `body.hashtags`, and the read side maps it to
`PostRecord.hashtags`. The node stays opaque (D60); no column, endpoint or
contract for hashtags.

**The board:** `/tag/:hashtag` is a public, newest-first board read through
the D73 safe-query engine (the app's own SELECT over `posts`,
`has(JSONExtract(body,'hashtags','Array(String)'), '<tag>')`, scoped to the
discover group — anon-capable per D41/D58, I3-filtered by the API-generated CTE's
block/sharing/hidden anti-joins). The card is the feed's `PostCard` (one
renderer everywhere, post-render.md). The Discover topic chips (`?tag=`) union
doc tags + body hashtags of the loaded board; chips stay a pool filter — the
global destination is the board.

**The pattern:** `#` + 1–30 of `[a-zA-Z0-9_]` (no hyphens, no unicode in v1),
mention-token delimiters (start/whitespace/`(` before, a non-token character or text end after),
never in code/headings/link labels/URLs; one shared regex (`@web10/discover/hashtags`)
feeds the write derivation and the read render so they cannot drift. The
composer is untouched (typed prose — the toolbar is the only *formatting*
surface; a hashtag is a destination, not a format); the `#`-suggestion picker
is a separate bite (it needs a distinct-hashtags aggregation read).

**Rejected:** hashtags in doc `tags` (the machine-semantics hijack); a node
hashtag surface (D60); a toolbar button (D85's composer rule); case-variant
boards (one board per lowercase tag); comment-hashtag indexing in v1 (comments
render + link the token; the board reads `posts` only).

**Contract:** `knowledge-base/web10-v3/social/hashtags.md`.

### D109 — Share cards bake in their own dark background [decided]

**10.11.2026 — operator** (Instagram story screenshot of a shared
`social.web10.app` link): "when sharing web10 social, the background looks
terrible should be black background... same for web10.app too, same issues" +
"if the key is white that is what i am saying."

**The defect class:** a share card's `og:image` is an *opaque* asset. The
receiving app (Instagram, WhatsApp, iMessage, X) composites it onto its own
card frame — and where the PNG is transparent, that frame is **white**.
web10-social's static tags + the preview server's brand fallback used
`keys-mark.png` (the white mark on transparent, the in-app asset) → a white
key on a white card: invisible. The in-app use was never wrong — there, the
page owns the background.

**The decision:** share-surface images own their background.
(1) New `marketing/web10-social/public/og-image.png` — a 1200×1200 square
(the mark centered, uncut in Instagram's near-square story frame or a 16:9
cover crop), the keys mark from its existing geometry (upscaled, not
redrawn) on `#09090b` with a subtle violet glow. It is the app-root static
`og:`/`twitter:` image AND the crawler card's `BRAND_IMAGE` fallback.
(2) `marketing/marketing-ui/public/brand/og-image.png` regenerated — the same
lockup geometry + placement on `#09090b`, the glow cut so the background
reads black (it was a mid-purple field). The `.context/brand-assets/og-image.png`
shared copy tracks it.

**Rejected:** expecting the host to be dark (Instagram's frame is white —
that is the bug); an HTML/CSS card background (crawlers read `og:image`, the
HTML never ships); changing the in-app transparent mark pair (correct in
chrome, where the page owns the background — D108's "never put a dark
backing behind them" still holds inside the app).

### D108 — Social follows device appearance, with explicit light/dark choices [decided]

**09.11.2026 — operator:** “lets build that whole system please!” after
System / Light / Dark, device detection and remembered overrides were proposed.
Social now has two token palettes, defaults to System, follows live OS changes
and synchronizes this browser's override across tabs. Apply before first app
paint; update native controls and browser chrome too. Settings and public
`/appearance` expose the same keyboard-accessible choice. Media stages stay
dark; content pixels are never inverted. No account setting, API, marketing-site
or authenticator theme change. Contract/palette: `design.md` §13.

**Follow-up, same day:** operator requests marketing too and corrects the
black-backed key in light screenshots. Extend the system to marketing with
its own origin-local preference and public Appearance route; share the pure
store, not account state. White artwork on dark, derived zinc artwork on
light, no black badge. This supersedes the social-only scope and fixed logo
backing above; authenticator remains unchanged.

**Authenticator extension, 11.11.2026:** operator requests "also the same light
dark theme detection as the social app please! + appearance setting" after
approving the console glass dock. Extend the same store, System default and
browser-local override to `ui/` under `web10-auth:theme`, including live OS/tab
updates, pre-paint initialization and browser/native chrome. Settings and public
`?mode=appearance` expose the choice; login links to it, while consent stays on
its pending request. Configured white-label artwork follows the resolved theme.
No account/API preference, cross-origin synchronization or auth-policy change.

**Navigation material trial, 11.11.2026:** operator approves trying Apple-inspired
glass on the social navigation/header in both themes. Bound the first pass to
the shell, floating mobile dock and navigation menus; content remains opaque.
Palette-derived material tokens, legible controls and opaque accessibility
fallbacks take precedence over translucency. This authorizes a local visual
trial, not platform-wide adoption or deployment; visual approval remains open.

**Trial refinement:** the operator likes the pill but rejects the dark treatment
as "just a gradient" and requests refraction. Remove broad gradient sheen;
try actual Chromium SVG backdrop displacement on the mobile dock rim with
normal-map-only generation, no page snapshot, undistorted controls and ordinary
frost elsewhere. Pixel comparison is the rendering gate, not CSS URL parsing.
The operator subsequently approves the original refraction and withdraws the
apparent-crack complaint (content behind the glass); do not retain the briefly
tried softer variant. Safari/physical-phone performance remains a separate gate.

### D107 — Replay is visible by default; mask sensitive regions [decided; rollout OPEN]

Operator, 09.11.2026: "posthog is still masking way more thanit should, on the
discover things, we could see the posts that are there it is all public! and
dont need to mask the ui buttons" (screenshot: `.context/attachments/E9we4l/image.png`).
Follow-up: "all surfaces ... posts videos shorts music ... masked almost
NOTHING" and "prefer masking nothing and tightening". This rejects the first
narrow title/caption/label-allowlist draft. Normal product UI and public content
are visible by default; no label dictionary or public opt-in marker. The short
denylist is form values/editable drafts, DMs, private/unknown-visibility post
records, private admin/account surfaces and credentials. Public images can be
inlined as raster pixels without exporting their signed source URLs. SVG UI
geometry survives; actual audio/video streams, canvas and cross-origin embeds
remain unsupported, not claimed as recorded playback. Preserve static UI and
public author/title/caption/count text across Posts, Video, Shorts and Music.
Usage events remain content-free. Supersedes D56/D103/D106's blanket replay
content exclusion. Verify snapshots and incremental updates with the pinned
SDK and desktop/375px reconstruction; deployment and fresh hosted recordings
remain gates. Old discarded content cannot be recovered.

---

### D106 — Replay is layout-faithful, content-blind [decided; text exclusion narrowed by D107]

Operator, 08.11.2026 (after inspecting the first live recordings in the vendor
UI: "session replay looks unusable it is so masked up"): a recording that
renders as gray boxes fails at its job — the operator cannot see which screen
they are looking at. Replay therefore reproduces **layout and styling**
(stylesheet + fonts inlined, class/style attributes kept on the wire) while
staying **content-blind**: all text and input values remain masked, media
(img/video/audio/canvas/svg/iframe) remains blocked, and the wire sanitizer
drops content-bearing attributes — input values, alt/title/placeholder, media
srcs, DOM ids (route/document identifiers), and every `data-*`/`aria-*`
payload; hrefs are route-templated. Supersedes D103's "deliberately reduced
fidelity" replay posture. At that historical browser-page -> PostHog capture boundary,
content was excluded; D107 later narrows that exclusion. Terms/Privacy copy updated to match. Re-verified: pinned wire test,
real-Chromium/SDK intercepted-batch check with a class-survival assertion and
sentinel absence, and a live dev recording for operator inspection.

---

### D105 — API-integrated Gmail for small nodes; SendGrid email and optional Twilio SMS for larger nodes [decided; live acceptance OPEN]

Operator, 08.11.2026: “connect with GMAIL support email” for small nodes,
“For large nodes! connect with Twilio + Sendgrid”; explicitly keep it in the API,
not a separate service. Password resets must work from email links through either
email provider. Sensitive settings start masked with an explicit eye toggle.

The API owns send-only Gmail OAuth, refresh, email delivery and one-time code/link
verification. SendGrid is the transactional-email option; Twilio Verify remains
optional SMS and the legacy compatibility email path until explicitly switched.
Node-size labels guide setup, not hard limits. Independent self-hosters configure
their own Google OAuth client; no shared client secret in the image, centralized
broker or inbox access. Private conditional S3 state reuses existing infrastructure;
a separate persistent encryption key protects sender credentials and challenges.
Email-link credentials stay bound to the authenticator's configured issuing API,
never a logged-in foreign provider or arbitrary URL from the fragment.

Reject silently forcing phone verification, automatic delivery fallback, claiming
provider submission proves inbox delivery, or presenting a working Google button
without its API prerequisites. Existing D61 verify-token/admission semantics are
not silently strengthened by provider setup. Contract and remaining gates:
`../web10-v3/auth/contact-delivery.md`.

### D104 — Federated Following uses home certification and a per-server mixer [decided; implementation staged]

Operator, 08.11.2026: implement authenticated client fan-out, not only public
subscriptions; foreign nodes certify the home token, then apply normal behavior.
The Following customizer lists subscribed web10 servers with a horizontal
fetch-amount control per server, styled as an audio mixer. This extends D84's
client-side targeted reads and authorizes product integration of D97's domain
subscriptions; it does not turn DNS into a token/group principal or migrate
private authority after a move.

Keep certification identity-only and the serving node's real app/group gates
intact. Preserve local legacy keys while adding exact qualified foreign
self-membership where bounded tests prove compatibility; do not require an
unrelated blanket storage migration merely to use the existing foreign read key.
App approval and credential routing must work with actual browser Origin, not
by removing it or borrowing a namesake's grants. Per-server controls allocate
fetch budgets, not permissions; their state is deep-linkable and persisted.
Implementation and release gates: `federated-feed-mixer.md` FM1–FM6. No production
deployment, DNS change, paid study or broad security completion is authorized.

---

### D103 — PostHog only for operator acquisition and product analytics [decided; migration OPEN]

Operator, 08.11.2026: "lets go all the way posthog then please!"; explicitly
selected **PostHog only** rather than PostHog + GA4. Use managed PostHog for
web/product analytics, campaign attribution, funnels, activation/retention,
cohorts and, after content-blind validation, replay/heatmaps across marketing,
social and the authenticator. Follow-up instruction explicitly requests the
remaining implementation and immediate removal of GA4/Hotjar from code; this
supersedes the earlier retain-until-acceptance implementation sequence, not the
review/production-deployment gates.
The five-influencer pilot is the first campaign, not a bespoke analytics system.

Why: reuse established analysis/reporting rather than build our own acquisition
engine, and give operators/investors inspectable third-party reports. Hosting by
a third party is not an independent audit, proof of real humans or causal lift.
Backend facts still define successful outcomes; our integration must be tested.

Supersedes D56's GA4/Hotjar vendor selection, not its content-free usage tracking
or content-blind recording rules. Preserves D86 creator-facing content/ad metrics,
canonical business records and operational diagnostics/history. Rejects running
PostHog, Mixpanel and Amplitude together, retaining GA4 as the target companion,
and building a custom acquisition ledger/report engine by default. Necessary
generic backend event delivery/reconciliation remains our responsibility (D60).

Local 5.0.0 removes legacy loaders/config/build wiring and implements canonical
opaque identity, signed campaign handoff, atomic user-row conversion context,
retry/dedup acknowledgements, report provisioning and masked replay/heatmaps.
Existing operational ClickHouse analytics and D86 remain. Real ClickHouse and
browser/SDK intercepted-transport receipts are bounded local evidence, not live
vendor, actual auth flow, playback, independent review or rollout acceptance.
Anonymous traffic is kept separate from signed-in identities to avoid unsafe
cross-account merging. Contract/queue:
[posthog-migration.md](posthog-migration.md), P0–P6. No production action, paid
purchase or legacy-history deletion is authorized by this decision.

---

### D102 — The audio provider embeds render the provider's player without a click (the scroll is the gate, not a play button) [decided]

The operator's live pass (08.11.2026, social.web10.app): the Spotify and
SoundCloud links "look like native web10 music posts" — a web10-styled card
with a purple play button that plays nothing in web10 (it just swaps in the
provider's embed), while the VIDEO links (YouTube, TikTok) show the playable
frame immediately. "The audio links should behave the same way: the
provider's player visible from the start, no intermediate card."

**The decision:** the landscape (audio) provider embeds — Spotify /
SoundCloud / Bandcamp — render the provider's own iframe **without a
click**. The old click-to-reveal existed for one legitimate reason (a feed
can carry many embeds; N provider iframes at once is heavy), and that
reason is kept: the iframe loads when the embed **scrolls into view**
(an `IntersectionObserver`, 200px rootMargin — an embed at the viewport
edge is ready by the time it is seen), not on a tap. What changes is what
the reader sees in the meantime: the **provider-identity chrome** — the
artwork + the title + the description + the provider's domain with its
favicon. It says "the player is from spotify.com", never "this is a web10
track, press play" (the fake play button is gone — there is nothing to
press, the player arrives without one). No IntersectionObserver (the test
env, very old engines) → the iframe loads immediately (never a dead
end).

**The portrait video player (TikTok) is UNCHANGED** (click-to-load, the
poster + the centered play button — the YouTube Shorts shape): a VIDEO
poster with a play affordance reads correctly; the complaint was specific
to the audio bars reading as native web10 music. YouTube / Vimeo
(deterministic) and the article cards are unchanged.

**One code, two apps:** the pattern lives in the shared `PlayerEmbed`
(`shared/discover/src/UnfurlLink.tsx` — `PortraitPlayerEmbed` for the
portrait click-to-load, `AudioProviderEmbed` for the scroll-gated provider
iframe) with the social app's `LinkEmbed.tsx` kept in lockstep (the
verbatim-tail rule, D100). The two-sided iframe allowlist is unchanged —
the src is the same server-allowlisted embed; only the trigger moved from
the click to the scroll.

**Rejected:** (a) loading every audio iframe eagerly on mount (the
performance reason the click existed — a board with six audio posts would
hydrate six provider JS apps at once, off-screen); (b) keeping the
play-button card and just relabeling it (the operator's exact complaint —
the button plays nothing in web10, so any card with a web10 play affordance
keeps lying); (c) a "tap the card" affordance on the chrome (a tap is a
click in disguise — the scroll is the trigger, full stop).

Contract: `web10-v3/social/link-unfurl.md` ("The card, in the body" — the
two presentation patterns). Tests: `postBody.test.tsx` (the no-click load
via the setup's controllable observer + the provider-identity chrome with
no button) and `marketing-ui/src/components/UnfurlMarketing.test.tsx`
(the same, the marketing side). No security surface change (the scan record
is untouched — the iframe gate is the same two-sided allowlist).

---

### D101 — The challenge-wall retry fetches via curl; Instagram Reels' inline floor is the provider's, documented [decided]

The operator's live pass on D99/D100 (08.11.2026, social.web10.app): every
provider unfurled except two — **Bandcamp links stayed plain** (the edge's
"Client Challenge" wall) and **Instagram Reels rendered a card that links
out** instead of playing inline.

**Bandcamp — the root cause is the TLS fingerprint, not the parse.** The
page fetch itself was fingerprinted: Node's built-in fetch (undici) presents
a bot TLS signature that Bandcamp's Fastly edge walls ("Client Challenge",
the `_fs-ch-` interstitial — detected and refused as `no_metadata` by the D99
wall check), while a libcurl client gets the real 366KB page with the full
`twitter:card=player` + `twitter:player` + og set. Reproduced live
08.11.2026 from a residential host (undici → the 3KB wall, curl → the page)
— so the fix is testable locally, not just on the production box. **The
decision: one bounded retry through a curl subprocess (`makeCurlStealthFetch`
in `preview/unfurl.mjs`)** when — and only when — the default fetcher comes
back walled. It is a TRANSPORT swap inside the existing guard, not a second
path: `guardedFetch` re-runs the full validation before the spawn (the url
was already SSRF-checked — scheme/shape/DNS-public), curl runs
`--max-redirs 0` (a 3xx returns to the per-hop loop, which re-validates the
Location exactly as the default fetcher's), `--max-time` + the execFile
timeout + the abort-signal kill bound it, the body still flows through the
guard's byte cap, and `execFile`'s argument array means the validated url is
never shell-interpolated. `curl` is pinned into the image (`apk add curl` in
the social Dockerfile); absent it, the wall verdict stands (the plain link —
the floor, unchanged). The same fix lands the **Bandcamp player at the
correct size**: the embed now takes the player's DECLARED
`twitter:player:width/height` (350×467 for a size=large track player) over
the page's `og:video:height` (120 — the small-player figure that would have
clipped the large iframe). Because the fetch lives in the shared preview
server, the marketing site (D100) inherits both fixes with zero code of its
own.

**Rejected for Bandcamp:** (a) doing nothing (the documented residual — the
operator now wants it fixed); (b) curl as the PRIMARY fetcher (the wall is
the exception, not the rule — undici stays first: in-process, no spawn, the
common path unchanged); (c) a residential-IP fetch box / a paid link-card API
(D99's rejected classes — new infra or money for one provider, when a
subprocess in the existing container clears it); (d) special-casing the
Bandcamp URL (the wall is an EDGE property, not a host property — the
retry is keyed on the detected wall, so any future TLS-fingerprinting edge
gets it too).

**Instagram — the inline floor is the provider's, and it is documented, not
silent.** No keyless oEmbed exists (`graph.instagram.com/oembed` →
"Invalid OAuth 2.0 Access Token"; `api.instagram.com/oembed` → dead) and the
provider's own embed pages (`/reel/…/embed/` + `/embed/captioned/`) send
`x-frame-options: DENY` and serve a login shell to anonymous fetchers — the
browser will refuse the iframe regardless of what we ship. The rich preview
card (the reel's poster + "Name … on Instagram" + the likes/comments
description) is therefore the end state, with the evidence pinned in the KB
provider matrix (re-visit only if Instagram ships a keyless oEmbed — the
oEmbed dispatch is already the seam). The card keeps its link-out
affordance (the ExternalLink icon + the whole card is the link) — it is a
designed preview of external content, not a fake player.

Both apps: the social feed (its own unfurl copy) and the marketing board /
group pages (the shared D100 tail) — the fix is server-side, so both ride
it. The two-sided iframe gate is unchanged (bandcamp.com was already
allowlisted; instagram gains no embed host — there is no embed).

Contract: `web10-v3/social/link-unfurl.md` (the provider matrix rows, the
wall-retry flow, the Open section). The SSRF scan record carries the curl
subprocess as a documented preview-service -> remote-origin fetch seam; the destination checks are unchanged.

---

### D100 — The marketing site unfurls links cross-origin from the social preview server; the render moves to the shared package [decided]

The operator's marketing pass (07.11.2026, /trending screenshot: "the social
app looks like this but the marketing page is just some links") asked for
the D99 link unfurling on the marketing site. D99 already decided WHERE the
fetch lives (the social app's own preview server — never the node, D60);
this decision is about the SECOND CONSUMER.

**The decision: the marketing site consumes the same endpoint cross-origin.**
`GET ${SOCIAL_ORIGIN}/preview/unfurl?url=…` with
`Access-Control-Allow-Origin: *` on every verdict (+ the OPTIONS preflight)
from the social preview server (`preview/server.mjs`). The render moves to
the shared `@web10/discover` package (`src/unfurl.ts` + `src/UnfurlLink.tsx`
+ `src/linkEmbeds.ts` — the verbatim tail of the social app's `src/lib/
unfurl.ts` + `LinkEmbed.tsx`), opt-in through `MarkdownText`'s and
`DiscoverCard`'s new `unfurlEndpoint` prop; the marketing board
(`FeedPreview.tsx`) + group detail (`GroupDetail.tsx`) wire it. The social
app keeps its own copy for the full-density feed — unchanged.

**Why CORS `*` (and not an origin list, and not an nginx proxy):** the
answer is public card metadata — no session, no cookies, no credentials in
or out. At the preview-service -> remote-origin boundary, the SSRF guard
controls destinations; CORS only permits browser reads. The 60/min per-IP damper is unchanged, and a browser on any origin was already
able to call the endpoint from server-side code; CORS just lets a second
SPA read the same answer. `*` (not a list) so a self-hosted marketing build
pointing at its own social origin works without a rebuild. An nginx
proxy on the marketing side was rejected: it bakes the social container
into the marketing network (a deploy-topology coupling the CORS answer
doesn't need), and it silently breaks plain-vite dev.

**Rejected:** (a) a node endpoint — the D99/D60 leak, already decided;
(b) marketing running its own preview server — a second copy of the
SSRF-guarded fetch tail, deployed with a static site that has no Node
process; (c) client-only fetch (oEmbed/OG straight from the browser) — CORS
makes it impossible for the generic OG case, the exact D99 reason;
(d) unfurling the teaser surfaces (comments, the Top 10 rail, the tile
captions, the repost embeds) — the D99 density rule: a block card in a
line-clamped teaser blows the teaser up; they keep the plain link.

**The caption link-out moves:** in remote mode the caption is a link-out to
the post on web10 social. A caption that unfurls can't keep the wrapper
(a card / player must not nest inside an `<a>` — interactive content in
interactive content is invalid HTML), so the rich caption drops it and the
post's link-out moves to the TITLE. A caption without an external link
keeps the wrapper, exactly as before.

**The floor holds:** every unfurl failure (network, blocked, no metadata,
rate-limited) renders the plain link — on the marketing board, the group
pages, and the social feed alike. Marketing against an undeployed social
app degrades to plain links, never to a broken card.

Contract: `web10-v3/social/link-unfurl.md` ("The second consumer: the
marketing site (D100)"). Scan record unchanged in substance: the SSRF guard
controls preview-service -> remote-origin fetches; CORS permits browser reads.

---

### D99 — Link unfurling fetches live in the social app's preview server, not the node [decided]

The operator's unfurl task (07.11.2026: "Spotify, article, and (presumably)
other provider links render as bare text links … add link unfurling for post
bodies") asked the exact D60 question the ad-creative need had parked
(`ads-october/needs/external-link-embeds.md`: "where it lives — node vs
preview server vs a third-party card API — is the open decision").

**The decision: the social app's own preview server**
(`marketing/web10-social/preview/unfurl.mjs`, the route
`GET /preview/unfurl`, nginx-exposed to every user-agent). The SPA cannot
fetch the page itself (CORS), so the fetch is server-side — but in the
social container's Node process, not the node: the provider set (Spotify /
SoundCloud / TikTok oEmbed, the Bandcamp/Instagram page shapes, the
challenge-wall refusal) and the card shapes are SOCIAL link-curation
concepts; a notes app or a shop does not unfurl Spotify. The node stays
100% generic (it never fetches an external url and never learns a provider),
the unfurl deploys with the app it renders (one service, like the share
card), and its compromise blast-radius is contained (the preview server holds
no credentials and reads only anon-public docs through its own node API).

**Rejected:** (a) a node endpoint — the D60 leak (the node learning
"Spotify"/"article preview"; an external-fetch surface on the trust core);
(b) a third-party card API (Embedly-class) — per-call cost for a read-side
convenience, a vendor dependency on the post render path, and it answers the
ad-creative need's "reliable vs flaky" question only at money's price;
the scrape-first + plain-link floor is the right posture for link groups,
and the API door stays open for the ad-creative consumer; (c) client-only
fetch — CORS makes it impossible for the generic case.

**The safety contract** (the endpoint is attacker-influenced): the SSRF
guard (scheme/shape refuses, every resolved address public, per-hop
re-validation on redirects, timeout/byte/redirect caps), the two-sided
iframe allowlist (server + SPA), the wall-refusal (a "Client Challenge" page
is no card, the plain link), the positive/negative cache, and the per-IP
damper. The DNS-rebinding resolve-then-fetch window is documented, not
waived (record: `security/scans/2026-11/link-unfurl-ssrf.md`).

**The floor:** a link that cannot be unfurl (walled, dead, blocked) posts
and renders as the clickable plain link, exactly as before — unfurling is
read-side only and never breaks posting. Existing posts pick it up with no
backfill (the card is computed at read time from the url in the post body).

Contract: `web10-v3/social/link-unfurl.md` (the provider matrix, the guard,
the card's place in `BodyLink`). The ad-creative need's "where the fetch
lives" question is answered by this build; its "third-party vs scrape"
question stays open for the ad consumer (the ad's product-card shape —
price, product title — is a different contract than the link group's card).

---

### D98 — Wait for HLS through a generic durable create, not a browser-owned final write [in-progress]

The operator chose **wait for HLS**, with automatic publication after browser
close. A frontend timer cannot deliver that. Admit one immutable generic document
create plus owned media dependencies into the private conditional state bucket.
Capture the human/app/acting author and exact targets, persist no human JWT,
and recheck live grants before execution. The admitted intent can finish after
its request token expires, within seven days; it cannot become a general credential.

Cancel-before-admit leaves a tombstone. A publication claim is irreversible even
through failure/retry; stable IDs and aware server timestamps prevent retries
outranking newer edits or deletions. Pending dependencies recover lost FFmpeg
queue work after process restart. This retains D60 and rejects a social publish
endpoint, original-first placeholders and requiring the browser to return.

Implemented default-off with bounded synthetic browser/real-storage/real-engine
restart evidence, not release assurance. Cleanup, cross-process HLS coordination,
feature-film/full-player acceptance and independent review stay open. Contract:
`web10-v3/media/deferred-creates.md`; evidence: `security/scans/2026-11/resumable-r2-r5.md`.

---

### D97 — Public domain-follow continuity demonstration, not a new principal [decided, research scope]

Operator, 03.11.2026: "user uses dns with his web10 account ... point to another
username, then all his followers follow him by website"; approve the demo of a
creator moving accounts while their audience keeps following the same website.

The isolated research client stores the reader's subscription to a domain in
their own private app documents, resolves the existing TXT account pointer at
read time and anonymously reads the selected account's public posts. The old
creator provider may disappear without owning that bookmark or approving the
move. Exercise the implemented authenticated domain claim on both accounts.

This does not change the alias-not-principal rule, D84 membership/token keys or
web10-social's existing follow graph. DNS redirects grant no private authority;
domain transfer can change the public subscription destination and does not
inherit the former account or roles. No production DNS/deployment, migration,
new node endpoint or deferred Shadowguard/registry work is authorized. The lab
allows only configured provider targets and never forwards reader credentials
to a DNS-selected destination. Scope/acceptance: `research/domain-portability-demo/README.md`.

---

### D96 — Resumable upload state uses private S3 conditional records [in-progress]

R1 uses a separate server-only bucket on the existing S3/MinIO store, with
create-only reservation and ETag-conditional state transitions. Owner context is
node/issuer/human/app; raw media keys remain human-owned and server-generated.
This avoids a new database/daemon and does not mistake ClickHouse append history
for atomic compare-and-set. No unconditional fallback is permitted when a storage
backend lacks conditional writes. Backend compatibility is a deployment gate.

This is an internal upload-session primitive, not a social-specific node API or
a transaction with multipart completion/publication. Endpoint authentication,
real multipart recovery and idempotent publishing remain separate reviewed bites.
Details: `web10-v3/media/upload-sessions.md`. No production activation implied.

---

### D95 — The bulk import is cut: the "Import Your Life" page and the YouTube import pipeline are removed; onboarding is an AI-assistant flow [decided]

Operator, 03.11.2026 — "the import your life page is just not really a product focus i dont think, people dont care... we should get rid of it" + "i think b, ripping it out makes sense, people could use an ai assistant to import anyways" + "our goal isnt to import influencers whole shit that is annoying, just to get them on this thing".

**The decision.** The whole import surface is removed — the marketing `/import` page (the "Import Your Life" journey), the docs (`import-from-other-platforms.md`, `export-guidance.md`), the node pipeline (`POST /v3/imports*`, the durable `import_worker.py`, the YouTube parser, the `import_jobs`/`import_events` tables), the social app's `Settings → Import` tab, the empty-state import CTAs, the `staging_posts` review surface, the e2e gauntlet, and the nightly export-link health check. **The onboarding goal is "get the creator on the platform," not "port their whole back catalog."** The catalog arrives the ordinary way — an AI assistant helps the creator post over a few days, one by one — which is lower-friction for the creator and drops a large, brittle, multi-GB pipeline from the node. The reach-gap / owned-audience pitch (the 100% delivery, no shadow ban) is untouched; only the *bulk-port* mechanism goes.

**What it rejects.** (1) The "Import Your Life" marketing page as a front-door pitch — the operator's call that it is not product focus and that people don't care. (2) The bulk catalog import as the onboarding hook — replaced by the AI-assistant, post-by-post flow. (3) Keeping the `staging_posts` tier around an empty pipeline — with no importer writing to it, the staging/review surface is dead weight and goes too. **Supersedes** the import half of D90 (the worker durability pass) and the "YouTube Importer (port your YouTube)" plan section; D90's *idiom* (in-process + ClickHouse-queued worker) still stands for any future durable job.

**Implementation disposition.** Marketing/docs merged in #1348; the remaining code gut is tracked in the import lane. Delete the old `web10-v3/social/import.md` implementation guide and its live links. Removing job/event DDL does not authorize dropping existing tables, deleting raw objects or staged documents; any storage cleanup requires a separate inventory and operator approval. Generic CRUD/media/export and the current access model remain. References: `plan.md` "YouTube Importer", `outreach.md` (archived: `archive/creator-influencer-track/outreach.md`), `ads-october/gaps.md` Gap 1.

### D94 - Portable Protected Media Delivery, Cloudflare First [decided]

Operator, 02.11.2026: implement a Cloudflare adapter while retaining the ability
to change CDN by replacing adapter code. The node retains live authorization at
issuance/renewal; separate asymmetric media-only capabilities let the edge verify
each request before shared-cache access without contacting the node or storage
on a hit. This is not an authentication-key migration. The protocol and portable
verification/orchestration core do not name Cloudflare; cache, request-lifetime
and private-origin integration live in the provider adapter. Storage and DNS are
independent choices.

Reject origin-check-only shared caching: a hit would bypass authorization. Accept
bearer sharing and expiry-bounded ordinary revocation, not instant permission
updates. Urgent revocation/purge is separate work. Local opt-in implementation
does not authorize production enablement or establish Cloudflare/private-storage
or playback evidence. Contract: `../web10-v3/media-delivery.md`.

### D93 — Identity registry: DNS-style name resolution for web10 users, hosted on boring infra (Njalla + Cloudflare + Iceland/CH VPS) [decided, v4]

Operator, 02.11.2026: "there needs to be a third party that DNS your username, so you can change what node it points to, that is the missing piece" + "support just regular shmegular dns! njalla!" + "even if the stuff on your site was so controversial then?" (re: Njalla's content policy).

**The decision.** A lightweight, third-party identity-registry service resolves a user's chosen name (`@coolguydavid`) to the node where their data currently lives. The name is stable; the node is a mutable pointer. The user's key (the same account credential the node already uses) signs pointer updates, so a node operator cannot re-point a user's name without the user's cryptographic consent. The registry stores only `{name, node_url, public_key, timestamps}` — no user data, no content, no tokens, no group membership.

**Infrastructure (the "boring DNS, not a blockchain" principle):**
- **Registrar: Njalla (njal.la, Costa Rica).** Privacy-focused, does not proactively police content (track record: elections, activist sites, leak sites). Only suspension trigger: content affecting "anyone's health or safety" (malware, CSAM). Accepts crypto + PayPal. Costa Rica jurisdiction: no US extradition for political speech, strong privacy laws.
- **DNS: Cloudflare.** Anycast, fast, DDoS-resistant. Deliberately a different company from the registrar so neither alone can take the registry offline.
- **Hosting: VPS in Iceland or Switzerland.** Strong privacy jurisdictions, track record of resisting extraterritorial takedowns. At least two instances in different jurisdictions for redundancy.
- **No crypto wallet UX.** The "crypto" is the Ed25519/ECDSA signature on the pointer update, handled by the node's existing auth layer. The user experience is "change your address in settings," not "open your wallet."

**What the registry does NOT do:** store user data, enforce access control (I1–I6 stay on the node), moderate content, replace node auth, or require a separate wallet. It is a name-resolution service, not a data store or SSO provider.

**Relationship to existing decisions:** completes the "name→node" layer that D84's canonical principal format implies but does not build. The `public_key` field is the node's JWKS key (D7). Consistent with D41 (readable by design, data policy not privacy) and D60 (node stays generic — the registry is a separate service, not a node endpoint). Operationalizes Gap 4 in `ads-october/gaps.md` (the "301 redirect" the operator described).

**Rejects:** (1) a blockchain-based identity layer — the UX cost (wallet, seed phrase, gas) is not justified for a name→node lookup; a signed key-value record on boring infra is sufficient. (2) making the registry a node endpoint — D60; the node stays generic. (3) a single-jurisdiction single-point-of-failure hosting model — two VPS in different jurisdictions, registrar and DNS at different companies. (4) the registry as a content-moderation or data-storage service — it resolves names, nothing else.

**Full spec:** `knowledge-base/web10-v4/identity/registry.md`.

---

### D92 — OAuth 2.0: delegated access for external apps, one new claim, the locks are already on the rooms [decided]

Operator, 21.10.2026: "we need oauth 2.0" — the Muse AI assistant (and any
external app) needs a standard way to connect per-account without the
browser-popup flow.

**The decision.** OAuth 2.0 (authorization-code flow) is bolted onto the edge
of the node. It does not touch the protocol underneath. The delegated token
is a superset of a normal token: one new claim, `client_id`. No `scope`
claim — the token is the door key (who + which client + not expired); the
locks are already on every room (group membership, `has_permission`
default-deny, I3). The consent screen shows what the app *will* be able to
do (derived from the user's current grants), but the token doesn't carry a
redundant copy.

**The one structural change:** app identity re-keying. Today,
`_check_app_permission` uses the browser `Origin` header, and a missing
Origin skips the check. After OAuth: a token with a `client_id` claim always
goes through `has_permission(user_key, client_id=...)` — even without an
Origin header. The AI assistant has no Origin, but its token has a
`client_id`, so it's gated. Tokens without `client_id` (the popup flow) keep
today's Origin path, byte-for-byte.

**What's net-new:** authorize + token endpoints (on the node's domain, each
provider runs its own), static client registration (`oauth_clients` table),
refresh-token storage + rotation (`oauth_refresh_tokens`, tombstone idiom,
family invalidation on replay), authorization-code storage (`oauth_codes`,
60s TTL, single-use). The consent UI reuses the authenticator's existing
`ConsentView` patterns. Revocation reuses `POST /v3/app-contracts/revoke`
(`app_contracts` gains a nullable `client_id` column).

**What does NOT change:** node-to-node traffic, the token exchange between
providers, inbox delivery, password login, the popup flow, HS256 signing
(D7 RS256/JWKS is separate and will cover OAuth tokens automatically), the
"every post reaches every follower" model. I1–I6: no regressions.

**Precedent:** Mastodon — fully decentralized, every third-party client
connects per-account over OAuth 2.0 without the federation protocol caring.
web10's federated version is the same: each provider runs its own
authorize/token endpoints on its own domain.

**Rejects:** (1) a flat `scope` string in the token — it flattens web10's
existing per-group/per-service/per-operation model into a string the consent
screen can't render meaningfully and the enforcement layer would have to
re-parse; the existing model is richer and already enforced. (2) a new
permission system for OAuth — the locks exist; OAuth is a transport for the
delegation marker, not a new lock. (3) implicit grant (token in the
fragment) — rejected; authorization-code only, the standard for
confidential clients. (4) dynamic client registration — v1 is static
(operator-registered); self-service is a later addition. (5) PKCE /
public-client flow — v1 is confidential clients only (server-side apps with
a secret); PKCE is a later addition if a browser-based OAuth client needs it.

Full spec: `knowledge-base/web10-v3/auth/oauth.md`.

### D91 - Remove the unused marketing API service [decided]

Operator, 18.10.2026: "lets just rip out marketing api".

Repository caller tracing found no current frontend or SDK product operation
using this service. Imports run in the node (D90); reporting and analytics call
the node directly. The old HTTP/v2 importer, feedback persistence/proxy and
payment/affiliate scaffold are not replacement implementations to maintain.
Remove `marketing/marketing-api/`, its CI/deployment/build/readiness wiring and
obsolete Swagger link. Preserve the node importer/reporting/analytics APIs and
the independently shipped social Node preview server. Keep the active E2E
report-submission check, pointed at the node's real `/bug_report` contract.

Do not add compatibility aliases without a concrete consumer. Static repository
search does not establish that external callers or historical container data do
not exist. Before deployment, preserve any required feedback/accounting data,
check access logs, and deliberately retire old containers and DNS/proxy hosts.
Source removal is not a production shutdown, credential rotation or proof that
shared B-2/other node findings are fixed. Preserve pinned historical scan receipts.

After this retirement, the next security scan priority is exhaustive SDK L1,
not the removed service's packaging. Remaining node packaging/migration and
deployment inventory stays open; it is not silently counted as scanned.

### D90 — The import worker's durability pass: streaming extraction, stage checkpoints, the heartbeat sweep, the durable trace, and the keep-exports switch — and the Celery/Redis rejection, on the failure analysis [superseded by D95]

Operator, 18.10.2026 — after deciding to test the YouTube importer with a real Takeout on prod: "i want it to really keep all the logs though like a real dump of the errors so we know what is up" + "i can just upload the tar on prod and if its going to shit i can ask you to check what happened on the ubuntu deployment" + "the background threads i hope this shit isnt brittle" + "screw celery then! lets do this!"

**The decision.** The import worker stays **in-process + ClickHouse-queued** (the D44/D66 idiom) and gets a **durability pass** that closes its three brittle edges without adding a broker:

1. **Streaming extraction (the OOM fix).** The worker no longer reads each archive member whole into RAM (`f.read()` into a list). `iter_data_entries` yields `(path, file_object)` pairs; the parser's streaming form (`parse_youtube_streaming`) reads the CSV row-by-row. A multi-GB export's comment CSV can no longer spike the worker's memory and OOM-kill the API container. The pure list-form `parse_youtube` stays (the test harness + the `PARSERS` registry now points at the streaming form).
2. **Stage checkpoints (the resume).** A new `import_events` ClickHouse table (`job_id, seq, stage, status, detail, created_at`) records each stage (`download` → `parse` → `write` → `complete` / `failed` / `stuck`) with **untruncated** detail. A re-submitted job reads `completed_stages` and skips what's done — a crash mid-`write` re-runs only the write stage (the `origin_id` idempotency pre-scan makes a partial re-write a no-op).
3. **Heartbeat + stuck sweep (the zombie fix).** The job row's `updated_at` is the heartbeat (the progress updates bump it). A `processing` job stale beyond `IMPORT_STUCK_AFTER_MINUTES` (default 10) is re-queued by a sweep at boot + every `IMPORT_STUCK_SWEEP_SECONDS` (default 300s). No job sits in `processing` forever.
4. **The durable trace (the "real dump").** A `logging.Handler` attached to the `web10-import` logger for the job's duration captures **every** log record — INFO and ERROR with **full tracebacks** — as `log` rows in `import_events`. `POST /v3/imports/trace` (owner-gated, I3) returns the whole trace; `limit` caps the raw `log` rows (default 2000), the stage checkpoints are always full. This is what gets pulled from a prod node after an import fails — durable in ClickHouse, immune to docker-log rotation.
5. **`KEEP_IMPORT_EXPORTS` (the debug switch).** Env, default **off** (the privacy promise — the node never keeps the raw export — holds in prod). When on, the `finally`-delete is a no-op: the parts stay at `imports/{user}/{job_id}/part-NNN` in MinIO so a failed import can be re-run against the exact bytes. Flip off + delete by hand after debugging.

**Why not Celery/Redis (the failure analysis, the operator's "how could it not have celery and redis, otherwise the thing would be flaky" answered directly).** The flakiness the operator feared — *the job getting lost or the work dying* — is solved by **durable queue + idempotency**, which the ClickHouse table already provides; Redis solves a *different* problem (fan-out to many workers, pub/sub) the node doesn't have. Operationally, Celery **adds** a failure domain instead of removing one: a broker that can die/OOM/fill disk (entire queue down), a third stateful service every self-hosted node operator must run + back up + secure, and Celery's own ack-window task-loss hole (`ack_late` exists because of it). The in-process worker's real edges (OOM, amputated threads, zombies) are the four items above — each closed by a durable mechanism in a store the node already runs. The escape hatch is unchanged from D44: the job interface (job row in, events out) doesn't change if a node ever outgrows in-process — a separate worker container reading the same ClickHouse queue, no Celery required.

**What it rejects.** (1) Celery + Redis/RabbitMQ for the import queue — the broker is a new failure domain + a per-node ops tax, and it doesn't fix the failure that actually exists (D66: no Redis). (2) Moving the importer out of `api/` into `marketing/` (the operator's "it's not part of web10, bundle it with the marketing stuff") — the engine **writes directly into the node's ClickHouse** and mints presigned URLs into the node's MinIO; it is node code, not a client. The *funnel* (the /import page, the export guidance) is already the marketing surface; the *engine* stays where the data is. (3) Committing a real Takeout tar to the repo for testing — the `KEEP_IMPORT_EXPORTS` path gives the same re-run ability from MinIO without a multi-GB permanent git scar. (4) docker logs as the debug surface — they rotate; the trace is in ClickHouse.

**KB:** `web10-v3/social/import.md` ("Durability: the worker is checkpointed, not hopeful" + "The trace" + "The debug kill-switch" + the trace endpoint row).

### D89 — The product is a first-class entity: the affiliate link lives on the product, ads reference it — the "ad is the superset" refinement is reversed [decided]

Operator, 11.10.2026 — "the product feature in the monetization is good! however the affiliate link should be on the product, then you can make multiple different ads for the same product" → then, on the shape (explicit entity vs. implicit grouping): "1. that is probably for the best, a little more work, but worth it" (the explicit product entity — Option C in `ads-october/needs/product-entity.md`).

**The decision.** The **product** is a **first-class entity** — a `posts` doc tagged **`product`** in the creator's followers group (the same group as the ads + albums, so one read returns all of them). It is the **stable** thing: the **affiliate `link`**, the `partner`, the `kind` (affiliate/direct/own_store), the `name`, the `price`, the `commission` (+ `commission_is_percent`), the `pics`, and the private business metrics (`actuals`, `calibration`). An **ad** is the **variable** thing — the creative (text + media + title + format) + the `cta` + the `disclosure` + a **`product_id`** ref to the product it advertises. "Make an ad off a product" = pick a product, write the angle. Change the link or the commission once, on the product, and every ad that references it is updated (a client-side sync, below).

This **reverses** the 05.10.2026 "the ad is the superset" refinement (`ads.md` "The Product Section"), which rejected the separate product entity (Option C) in favor of the product being an optional *section* on the ad. The operator's new call: the product is the stable thing the ad is *about*, and the affiliate link belongs on it — so multiple ads can share one product (one link, one commission, one set of pics) instead of repeating it per ad.

**The denormalized snapshot (the load-bearing read-path call).** The public feed's ad block (the `AdBlock` / `PostAdCard` / `AdPicker` renderers) needs the **link + partner** to render the CTA, but the product lives in the **gated** followers group (I3: owner + followers) and the node's read-time attach (D55/D57) attaches the *ad*, not the product (D60 — the node doesn't know about products). So the ad's `offer` carries a **denormalized snapshot** of the product's `link` + `partner` + `kind` (`offer.link` / `offer.partner` / `offer.kind` are copies of the product's, written when the ad is created/edited off the product). The public feed renders the CTA from the snapshot (no extra read, no node change). The **product is the master** (the single source of truth the creator manages in the Products tab); the snapshot is the ad's read-time copy for the public feed. When the creator edits the product's link/partner, the client offers to **apply to all ads** (a bulk update of the snapshots on the ads that reference it) — the "change once, all update" is a client-side sync, not an automatic node-side one.

**The shape (what moves where):**
- **Product** (a `posts` doc tagged `product`, followers group): `name`, `price`, `commission` (+ `commission_is_percent`), `pics`, **`link`**, **`partner`**, **`kind`**, `actuals`, `calibration`.
- **Ad** (a `posts` doc tagged `ad`, followers group): the creative (`text`, `media_refs`, `title`, `format`), `cta`, `disclosure`, **`product_id`** (the ref), and the `offer` snapshot (`link` / `partner` / `kind` copied from the product, + `cta` / `disclosure`).

**The surfaces:**
- **Products tab** (`/monetize?tab=products`) — the **product maker**: create/edit products (the master), each with a "make an ad" affordance.
- **The ad form** — a **product picker** (select an existing product, or create one inline) replaces the old "product section"; picking a product auto-fills the offer's `link` / `partner` / `kind` (the snapshot).
- **The storefront** (`/u/:username/store`) — shows the **products** (the master), not the product-ads.
- **The feed renderers** — unchanged (they read `ad.offer.link` / `partner` / `cta` / `disclosure`, the snapshot).

**Backward compatibility.** Existing ads carry the old `product` *section* (no `product_id`). The reader resolves the ad's product from **either** the `product_id` (the new model) or the embedded `product` section (the old model), so old ads keep rendering without a migration. New ads use the product entity.

**Rejects.** (1) **The product as a section on the ad (the 05.10.2026 refinement, now reversed)** — it repeats the link/commission/pics per ad; "make multiple ads for the same product" means re-typing the link on each. (2) **A node-side product attach (the node resolving the `product_id` in the read-time attach)** — the node learning "the ad has a product" is the D60 smell (the node stays generic; the app owns the product schema). (3) **A separate `products` service** — the product lives in the followers group (the same group as the ads), so one read returns the ads + the products (no extra group, no extra read for the owner/follower surfaces). (4) **A public product group** — the `actuals` (the operator-logged payout) would be public; the product stays in the gated followers group, and the public feed uses the denormalized snapshot.

**Gates / open.** The "apply to all ads" bulk sync is the follow-up (the MVP ships the product entity + the picker + the master surfaces; the bulk sync lands next). The storefront's per-product "current ad" (the creative overlay) is a follow-up. Full model: `ads.md` "The Product" + `monetization.md` "Products" + `ads-october/needs/product-entity.md` (the refinement, updated).

### D88 — Saved collections: a playlist is a private-by-default group on the profile, publicness is a role grant — zero node surface [decided]

Operator, 30.09.2026 — "there is no concept of a playlist, saved videos, saved shorts, saved posts, should be on your own profile, and see other peoples profiles saved collections kind of a feature" + "with being able to private your saved stuff, since that can be sensitive" + (on the surface) "profile card is the most like youtube channels, card on profile i mean, that makes a TON of sense, so A."

**The decision.** A **saved collection** (a.k.a. playlist) is a **group** the app creates for the user — the same node primitive a community, a DM, and a group chat are — with `kind: 'saved'` on its `web10-social-group-identity` face and the platform tag `web10-social-saved`. A **saved post** is a small doc in an app-named **`saved`** service that `ref_value`s the target post's `doc_id` (a pointer, not a copy). Because posts, videos, and shorts are all one `posts` doc (D84-adjacent, `shorts.md`), **one save covers all three** — there is no separate "saved videos" / "saved shorts" machinery. The feature is **entirely client-side** (web10-social): a composition of the group primitive, the D58 principal-class grants, the identity face, and a `ref_value` link. **Zero node surface** (D60) — no new table, endpoint, column, or contract.

**The privacy model (the load-bearing call, and the "sensitive" guard).** Publicness *is* a role grant to a principal class (D58, `groups/access.md`) — there is no separate "visibility" flag on the node. A collection's **membership is the privacy boundary**:

| kind | the membership rows | who reads the contents |
|---|---|---|
| **private** (the default) | `(G, owner, 'owner')` only | **only the owner** |
| **public** | `(G, owner, 'owner')` + `(G, 'anyone', 'reader')` | everyone |

A new collection is **private by default** (owner row only) — a non-owner's read of its contents 403s (I3), so a stranger on the profile sees the collection's *face* (name, cover, item count) but not what's in it. Flipping it public is the app adding the `(G, 'anyone', 'reader')` row via `addGroupMember` — the *same call* that makes a profile public. This is exactly the "make my profile public = the app adds an `anyone` read-grant row" idiom, applied to a collection. The face's `visibility` field is the app's *intent*; the node's membership rows are the *enforcement*.

**The surface (the operator's "A").** A **Saved** tab on the profile (`/u/:username?tab=saved`, the existing `Posts | Media` tabs + this one, the `?tab=` deep-link idiom) — the YouTube-channel "Playlists" shape. It lists the user's collections as **cards** (cover, name, "N items"); on the owner's profile the cards are editable, on a visitor's profile the tab shows only if there's ≥1 *public* collection and the cards open read-only. A card opens `/u/:username/saved/:collectionId` (deep-linkable) rendering the saved posts as the profile's own wall/feed. The **Save** affordance is a post action ("Save to…" → pick a collection or make a new one), owner-of-the-token only, hidden in anon mode. **Group collections (3.208.0):** a group is a profile, so the group page gets the same Saved tab — the group's playlists. A **group collection** is the same primitive with the **group** as the owner member (its group_id as a `member_key`) + an `owner_group: <group_id>` face field (the classifier, a render hint only); the by-group read is the D80 by-user read pointed at the group's group_id (no new node surface — the only node change is `_normalize_member_key` passing a group_id through, since a group_id is a legitimate member key). A group collection never surfaces on a person's profile (the personal reads skip `owner_group` collections).

**The line it does not cross (D60 / I3).** The node stays generic — the test "would a notes app, a music app, or a shop use this?" passes: a notes app wants "saved notes," a music app "saved tracks," a shop "saved products" — same group+`ref_value`+role-grant composition, different service name. A `ref_value` is **not a grant**: resolving a saved ref runs the target post's *own* read gate, so a private post from someone else stays private even inside your collection (the collection is a list of pointers, not a copy that bypasses I3). `kind: 'saved'` is a render hint, never a security boundary. Rejects: a node-side "saved" table/endpoint (app-specific, D60 reject), a flat single "watch later" list (the operator's framing is *named collections* / playlists), and public-by-default (the "sensitive" framing + the privacy model both point private-by-default).

---
---
### D87 — The creator of a group is its owner, guaranteed by the node and self-healed on load (the "dead groups" fix) [decided]

Operator, 30.09.2026 — "i dont see any way to delete groups, also some groups i created that arent letting me edit them, just dead groups. we should make some kind of healing that deletes them, you can check it out on the ubuntu deployment node."

**The problem.** A created group's id is `{provider}/groups/users/{creator}/{slug}` — the creator is baked in. But the node resolves the acting user to the **bare username** (`_user` → the JWT `username`) on every path, while the social app stored the community-group owner row under the **full form** (`web10.app/users/{username}`). The client's `owner` row was never matched by the node's permission checks, and `create_group` — not finding the bare-username creator among the passed members — added `{username} → admin`, a role **not defined** in the community contract. The creator's resolvable role granted no `manageRoles`/`deleteGroup` → the group was a member-only ghost: visible in My Groups, but the Edit pencil, kebab, and delete never appeared. A "dead group." Confirmed on the ubuntu box: dev `boxin-club` + `new-group`, prod `boxin-club` + `e-sports-grinders`.

**The decision.** The creator of a group is its `owner` — a load-bearing access rule the node now **guarantees**, not something a client must get right:

1. **At creation (node, `create_group`)** — after adding the passed member rows, the node runs `ensure_creator_owner(group_id, creator, roles)`: if the contract defines an `owner` role and the creator's bare-username row isn't already `owner`, it inserts a current `owner` row (latest-row dedup makes it win). No-op for owner-less contracts (DM groups) and when already owner. The node is correct by construction regardless of the member-key form a client sends.
2. **On load (self-heal, `POST /v3/groups/heal-owner`)** — an existing dead group is repaired the moment it's opened. Gated on **creator == caller** (only the creator can heal their group; the creator is derived from the group_id) and idempotent. The SDK exposes `healGroupOwner`; web10-social calls it on load (My Groups + group detail) when a self-created group is unmanageable, then re-reads.
3. **Root cause (client)** — `createCommunityGroup`/`ensureCommunity` now write the owner row under the **bare username** (matching `_user` + the already-working followers group), so new groups are owned from birth.
4. **The delete affordance (client)** — the My Groups list rows carry a Delete action for owners (two-tap confirm), so removing a group no longer requires group detail → kebab → Roles.

**Why the node, not just the client.** The member-key format is a node/client seam; a client-only fix (bare username) prevents *new* dead groups but can't repair *existing* ones, and a different client could reintroduce the drift. The node guarantee makes ownership correct by construction (D60-clean: creator-ownership is a universal group property the node already models via the group_id, not an app concept). The self-heal closes the loop for groups already in the bad state, consensually (creator-gated, additive, idempotent) — the same "the app heals itself" principle as the contract-drift heal (`contract-healing.md`) and the followers-group heal (D58).

**What it rejects.** (a) A client-only fix (prevents new dead groups but leaves existing ones dead, and is fragile to another client's key form). (b) A destructive heal (demoting/removing rows) — the heal only ever *elevates the creator* to `owner`, which is correct by definition; it never demotes anyone or touches a group the caller didn't create. (c) Auto-healing on every read (a write on the read path) — the heal is explicit (the app calls it on load when it detects the dead state), not a silent read-side side effect.

**The live-data note.** The 4 dead groups on the ubuntu box were healed directly in ClickHouse (an additive `creator → owner` row — the same minimal fix the code now does) before the code shipped; see `ubuntu-deployment/OPS-LOG.md`. KB: `groups/access.md` ("Ownership: the creator is the owner"), `sdk/api.md` ("Heal Group Ownership").

### D86 — Content analytics is a generic engine: impressions are two-tier (delivery server-side, viewport client-gated), keyed on the document [decided]

Operator, 28.09.2026 — after building the first-party platform telemetry (D56): "we want to add analytics to web10 social, so the users of web10 social can see how their ads are performing i.e. how many clicks and stuff, how many times their posts are getting viewed, impressions" → "web10 is generic, so needs to be an engine any app can use, social app or whatever" → "the sdk needs a way to log impressions … but kind of whack if this is super hackable, people hacking it and pumping their own stuff up" → "web10 doesnt take a cut of influencer ads it makes money from node ads so in everyones best interest to have it be honest" → "a web10 app could have inspect element changed, to spam the sdk or whatever, or someone could make an app that just abuses the sdk."

**The decision.** Per-content performance (impressions, engagement, clicks) is a **platform primitive** — a generic analytics engine in the node — not a web10-social feature. It is `app_visits` (D49) generalized from the *app* level to the *document* level, and it obeys the D60 test: a notes app wants "how many times was my note read," a music app "how many plays did my track get," a shop "how many views did my product get." Same primitive, different app, different name. The node stores the generic signal; each app interprets it (what "surface" means, the dashboard it renders).

**The three primitives (everything else is a query over these):**

| Primitive | Generic meaning | Captured where | App-specific name |
|---|---|---|---|
| **Impression** | "Doc X in service S was shown to reader R on surface Z" | **two-tier** — delivery: the node's read path (a side effect of `read()`) · viewport: the app's UI, gated on a preceding delivery | post shown / note read / track played / product viewed |
| **Engagement** | "User U reacted to doc X" | `reactions` docs (already exists) | liked / commented / reposted |
| **Click** | "User U clicked a CTA on doc X" | `trackContentEvent(docId, { type: 'click', cta_id })` — deduped + gated on a preceding impression | ad CTA tapped / "buy" / "subscribe" |

**Impressions are two-tier: delivery server-side, viewport client-gated.** The *delivery* tier is a side effect of the read — when the node's read path returns docs to a reader, it logs them in the same pass. The client does **not** call `trackImpression()`; there is no endpoint to hammer and no method to fire from devtools, so the floor is un-gameable. The *viewport* tier ("how many seconds," "did they scroll past it," watch-percentage) is inherently client-side — the server has no idea which of the 50 docs a reader stared at — so the app fires it from its own UI (`IntersectionObserver` for a feed, `<video>` `timeupdate` for shorts). But the node **drops any viewport signal for a doc it did not serve to that reader**, so a user in devtools cannot fabricate dwell on a post they were never shown. The SDK surface is tiny: `read(service, { surface })` (delivery is automatic) + `trackContentEvent(docId, { surface, type, ...payload })` (the one new method — `type` is `viewport` / `click` / app-defined) + reactions (existing).

**Anti-gaming (the D49 pattern, generalized):** the node only counts what a *verified* user's token actually did, deduped and windowed.
- **Impressions** — deduped per `(doc, reader, surface)` per window (1h/1d). A user who refreshes the feed 100× gets 50 impressions (the 50 docs), not 5000. Same as `app_visits` (1 row per (app, user) per 3h).
- **Reach** — `countDistinct(reader)` over impressions. A user is one reader; they cannot make themselves ten.
- **Viewports / clicks** — gated on a preceding delivery (you cannot report on what the node did not serve you) + deduped per `(doc, reader, surface, type)` per window.
- **Engagement** — one reaction per user per doc (mutually exclusive, self-healing; already exists).
- **The malicious app** — has to use real, verified web10 accounts. The node mints tokens (login + verified phone, D61); an app cannot mint them. Spamming means creating N real accounts with N verified phones — the bot-account problem every platform has, not an SDK-specific hole.
- **The inspect-element user** — cannot generate an impression for a doc the read path did not return to them; the node only logs what it actually served.

**Why it's honest by incentive, not just by construction.** web10 does **not** take a cut of creator/influencer ads — its revenue is **node ads** (D55/D57), which run on this same engine. So (1) the platform has no hidden incentive to inflate creator numbers (it is not on the other side of them), (2) a creator gaming their own numbers would be poisoning the data *they* pay to see ("pretty dumb to hack your own shit"), and (3) the one number that pays the platform (node-ad performance) is server-side and is the basis of the platform fee — so the platform has a *hard* incentive to keep the engine honest. This is the opposite of the ad-network model (GA4/Google), where the platform profits from the data and the user has reason to distrust it. The engine is neutral, first-party, node-owned infrastructure — the "own your data" story applied to the node's own metrics.

**The surface is a label the app passes, not a node concept.** The node records the `surface` string verbatim; it does not know what "feed" or "shorts" means. web10-social passes `feed` / `shorts` / `discover` / `profile` / `group`; a notes app passes `list` / `detail`; a shop passes `catalog` / `product`. The creator sees total impressions + a breakdown by surface (the "how is my content performing across the platform" view — the YouTube/TikTok "views by source" model).

**The line it does not cross (D56/D60):** impressions are content-free — `doc_id + reader_key + surface + seen_at`, never the doc's body. The engine lives in `api/` (the node), is D60-generic (no app-specific columns), and is first-party (the node's own ClickHouse, not a third party).

**Rejected:** client-side *delivery* logging (gameable — inspect-element, a spam app, or a script can fire it at will; the delivery floor stays server-side); a per-app analytics feature in `marketing/web10-social/` (breaks D60 — a notes/music/shop app needs the same engine); a separate `trackImpression()` SDK method (gives the client a counting lever it should not have — delivery is a read side-effect, and the only client method is the *gated* `trackContentEvent`); a fixed node-side list of surfaces (the surface is an app-owned label, so the engine stays D60-generic); tying the engine to creator-ad revenue (web10's revenue is node ads, so the engine stays neutral infrastructure).

**Sequencing (plan.md → "Content Analytics Engine (D86)"; lane `content-analytics`):** capture (log impressions in the read path — the keystone, gates everything) → query (a generic "impressions for my docs" endpoint) → dashboard (web10-social's creator surface, the first consumer) → ads (click + conversion on a doc tagged `ad`, reusing the existing affiliate/pay pipeline).

### D85 — A post's `text` is markdown; the user writes in a WYSIWYG editor and reads a rendered post, and never sees the markdown [decided]

Operator, 29.09.2026 — the post UI pass: "something about the post ui with the title and the whats on your mind looks gross … using a header font like an h3 … web10 font … oooh i am typing a title … a neat fun color for the title … partiful shit, that real partiful next level shit" + "we can ascend facebook twitter, we can make a post like some beautiful Notion, wordpress shit … beautiful fonts type things, and styling" + "would be crazy to do our own templating engine or some stupidity like that, maybe markdown is the solution? markdown renders html right? … whatever github does is pretty dope, wordpress is dope" + "people dont know markdown, not sure if there is markdown libs that you can just type and edit, and the markdown is stored under the hood, i.e. the true data for the post is markdown but never revealed to the user" + (the lightbox) "looks like some unformatted just someones first try at a social app … alignment could be better, could be a whole styling system, look at this, this facebook situation is flagship" + (WordPress) "kind of excessive, not really trying to do all that … if wordpress could do it all over again they would have done markdown making up all that shit probably shot themself in the foot with complexity."

**The decision.** A post's `text` (D82's caption) is **markdown**. The user never sees markdown: they **write in a WYSIWYG editor** (Tiptap / ProseMirror — the same engine Notion-class editors use) that looks like a rich text box, and they **read a rendered post** with real type (a display-font title, a body with headings, lists, code, links, blockquotes). The markdown is the **true data** — the source of truth stored on the wire — but an implementation detail, the way a file's wire format is an implementation detail of its contents. The editor serializes its document to markdown on save; a shared renderer parses markdown to sanitized HTML on load. They never talk to each other directly — **markdown is the interchange format** between the editor and the renderer.

**Why markdown (and the two rejects that decide it).** (1) **Not a custom templating engine** — "do our own thing" is the trap; markdown is a solved, portable, toolable format with an ecosystem, a bespoke DSL is a maintenance sink. (2) **Not the WordPress block inspector** — the per-block Typography / Color / Drop-cap / Advanced panel is the complexity that made WordPress heavy; the operator says it flatly ("shot themself in the foot with complexity"). We take WordPress' *good* part (the rendered typography) and skip its *foot* (the per-block style panel). The toolbar is the only formatting surface; the type scale is fixed by the brand, not per-post.

**The shape (all client-side — zero node surface, D60).** The node stores `{service, body}` opaquely and does not care that `body.text` is markdown (D82 added `title` the same way). Markdown is *content inside an existing field*, not a new column / table / endpoint / contract. **Zero migration:** a pre-change post has no markdown syntax, so the renderer parses it as plain text (a paragraph) and renders it exactly as today — old posts are valid markdown (the empty set of syntax). The editor is client-side only; it serializes to a string and hands it to the existing `createPost` / `updatePost`.

**The security line (the whole XSS story).** The stored markdown is inert text. The render is the **single, locked, sanitized choke point** where untrusted content becomes DOM: `react-markdown` + `remark-gfm` → `rehype-sanitize` with a locked schema (strips `<script>`, every `on*` handler, `javascript:` / `data:` URLs, and any tag/attribute not allow-listed). This is why the stored format is markdown, not raw HTML — storing HTML puts the attack surface in the data; storing markdown keeps the data inert and the render the only path to the DOM.

**The per-surface render (the "whole styling system").** One shared `<PostBody>` (markdown → sanitized HTML + the brand type scale, design.md §5) on every read surface, at two densities: **feed cards** render light markdown (inline bold/italic/code/links) and keep their `line-clamp` (a card is a teaser, not a code block); the **detail surfaces** (lightbox, watch page, permalink) render full markdown at a reading measure (`max-w-prose`). Links reconcile with the existing `TextWithLinks` / `isEmbeddable` (a YouTube link still becomes a player). The **post-detail layout** (the Facebook-grade structure the lightbox is missing) is one shared spec: identity row (avatar + name + `@handle` + timestamp + privacy), display-font title, the body, a quiet stats row, a **labeled** action bar, a `⋯` owner menu, and a content-sized modal (a text-only post gets a centered reading column, not 320px-in-896px). The **composer** is the same "what do the flagships do right" applied to the write side: a **title treatment** (Space Grotesk, the box killed, a violet caret + a `--color-glow-intense` focus halo — the "oooh I'm typing a title" moment) plus a set of **composer UX patterns** (the stage-not-a-form feel, the auto-expanding body, the quiet toolbar, the honest Post button, the media tray, the keyboard-first Cmd/Ctrl+Enter, and the **`@` mention** — the one social-specific token that makes it a *social* composer, not a document editor). The full pattern list is the checklist in `social/rich-text.md` ("The composer UX patterns").

**Ads fall out for free.** An ad *is* a `posts` doc (ads.md, D55) with the same body — an ad's `text` is markdown too and inherits the renderer with no separate ad change.

**The one node touch.** The OG / Twitter-card endpoint (`share.py`, D71) puts raw `text` in `og:description`; with markdown that leaks `**` / `#` into link previews. It gains a **markdown → plain-text strip** (a tiny generic util — "render this string as plain text," usable by any app, not a social concept — D60-clean) on `og:description` / `og:title`. The I3 / D41 privacy floor is unchanged (a non-public post still renders the generic card).

**What it rejects.** (1) A custom templating engine. (2) A per-block style panel (the WordPress inspector). (3) A node column / endpoint / contract — D60. (4) Raw HTML in the body — the stored format is inert markdown; the render is the single sanitized choke point. (5) Showing the user markdown — the editor is WYSIWYG. (6) Rich text in the `title` — a title is a headline, one plain-string line; the editor is for the `text` body only.

**The seam:** `marketing/web10-social/src/components/Feed/PostComposer.tsx` (the caption `Textarea` → the Tiptap editor + toolbar; `getMarkdown()` on save, `setContent()` on edit; the title treatment), a new shared `<PostBody>` renderer consumed by `FeedScreen.tsx` / `PostLightbox.tsx` / `WatchScreen.tsx` / the permalink route / `ProfileFeed.tsx` / the shared `HomeCard` + `DiscoverCard` (reconciling `LinkEmbed.tsx`), the post-detail layout on `PostLightbox.tsx` first, and `api/app/v3/endpoints/share.py` (the plain-text strip). Deps (social app): `@tiptap/react` + `@tiptap/starter-kit` + `@tiptap/extension-link`, `react-markdown` + `remark-gfm` + `rehype-sanitize`. Data unchanged (`PostRecord.text` is now markdown; `createPost` / `updatePost` / `fromV3DocToPost` already carry it opaquely). KB: `social/rich-text.md` (the model — the markdown, the editor, the renderer, the post-detail system), `social/post-render.md` (the presentation — the render matrix: how a post displays in every surface, at every density, the "zoom, not a reformat" model), `social/ads.md` (the body shape), `social/share-preview.md` (the node touch).

---

### D84 — Multi-node federation: one canonical principal format + the foundation [decided, in-progress]

**Phase B operator update, 03.11.2026:** choose live home-node `/certify` rather
than requiring JWKS; cache a successful answer for that exact JWT until its
expiry. This certifies identity only, never receiving-node access. Independent
per-node signing secrets remain required; the shared default is not repaired by
asking the issuer. PR #1351 is merged; its historical method gate failed and is
not waived by that merge. Phase B retains existing local
bare reader/join keys until Phase A's coordinated migration, while foreign
readers carry the exact provider-qualified principal through every read seam.

Operator, 29.09.2026 — after the profile Following-tab fix (3.179.1) exposed the member_key format drift: "this doesnt sound good, because the full provider/username should be used, what if eventually people follow two same usernames on different providers?" → "you should do it right now! make it work multi provider, this is the main hangup that stops it from doing so" → "we need to make the multi node thing possible, set the foundation, we don't need to show it working right away, but yes we should be reading the other node's feed some day, multi node feed absolutely, but there is more we need to discuss about how that would work. i.e. does one node query the other node, or does the user query both nodes (the node they're on and the node they're not on)?"

**The decision.** web10 is a **federation of nodes**, not one node. The foundation for that is two things: (1) a **single canonical principal format** across the whole identity layer, and (2) **cross-node token verification** (D7 / I1 — already in flight). This decision locks the canonical format and scopes the foundation; it does **not** build the cross-node read path yet (that is an open question, below).

**The current state (why this is the hangup).** The node is architecturally single-node, and the identity layer is **inconsistent** — the same user is stored under different keys depending on the write path:

| Surface | Key format | Example |
|---|---|---|
| `documents.author_key` | bare username | `jacoby149` |
| `group_members.member_key` — **followers** groups | bare username | `jacoby149` |
| `group_members.member_key` — **community** groups | `{provider}/users/{username}` | `web10.app/users/jacoby149` |
| `group_members.member_key` — **DM** groups | hardcoded `web10.app/users/{username}` | `web10.app/users/jacoby149` |
| reader principal (the JWT `username` claim) | bare username | `jacoby149` |

There is **no `provider` column** — the provider is either omitted (followers, author_key) or crammed into the string (community/DM, and DM even hardcodes `web10.app` regardless of the real provider). The codebase already knows this is a mess: `import_worker.py` checks **both** the bare and the `provider/users/username` form because it can't tell which a given group used. The `/by-user` Following-tab bug (3.179.1) is one symptom of this drift, not the disease.

**The canonical format (the load-bearing call).** One column, **`{provider}/users/{username}`** — chosen across the *entire* identity layer, not just `group_members`:

- **`author_key`** (the `documents` table's primary key) → `{provider}/users/{username}`.
- **`group_members.member_key`** (all three group kinds) → `{provider}/users/{username}`.
- **the reader principal** (the JWT `username` claim, as used by every `member_key = reader` / `author_key = reader` gate) → `{provider}/users/{username}`.

**Why one column, not two** (the operator asked "one column or two"): two columns is the Postgres instinct, but in ClickHouse it buys no integrity (no UNIQUE constraints — consistency is still enforced at the app layer) and it breaks the **principal classes** (`anyone` / `authenticated` / `anon` have no provider — a two-column model forces a sentinel like `provider = ''`). One column keeps the read gate a plain equality JOIN (`member_key = reader`) and makes the migration **data-only** (no `ORDER BY` change, no table rebuild). `{provider}/users/{username}` is unambiguous, self-describing, and already the format community + DM groups use.

**The phases (the foundation, in order).** Each is its own PR/lane; this decision scopes them, it does not build them. The end-state vision (reads are the business model; v2 engagement aggregation is the "unified" payoff; v3 write-unification is the wall) is in `multi-node.md`.

- **A — the canonical principal format + migration.** Rewrite `author_key`, every `group_members.member_key`, and the reader principal to `{provider}/users/{username}`. A **data migration** (insert new-format rows, tombstone the old — the ReplacingMergeTree pattern), not a schema change. The reader principal is derived from the token as `{provider}/users/{username}` (the token already carries both claims). This is the piece that dissolves the "two same usernames on different providers" collision. **Gates C, D, E.**
- **B — cross-node token verification (D7 / I1, already in flight).** HS256 → RS256/EdDSA + JWKS: per-node keypair, public keys at a well-known JWKS URL, offline verification. A node verifies *another* node's token cryptographically (I1) instead of rejecting it. The scaffolding exists but is dead (`certify_with_remote_provider` is defined, never called; `certify` isn't on the active v3 path). **Independent of A** (A is data, B is auth) but both are needed before C.
- **C — cross-node group membership.** Following someone on another node = joining *their* followers group, which lives on *their* node. The membership row + the follow relationship must be expressible across the node boundary. This is where the canonical format (A) and cross-node auth (B) meet. **Gates D, E.**
- **D — cross-node reads (the multi-node feed).** The user's feed includes posts from creators on other nodes. **Client-side fan-out + ranked merge, targeted by provider** (decided — see `multi-node.md`). **Gated on C.**
- **E — cross-node engagement aggregation (the "unified" feel, v2).** A *global* like/comment count: each node fast-scans its local engagement (ClickHouse OLAP), the API layer does the HTTP fan-out + merge (I6), the client shows an eventually-consistent unified count. The read-revenue model — the node earns from serving reads. **Gated on C.**

**Ads are not a phase** — a natural outcome of the read model: **the user is on A** (their home node / session), so **A serves the ads for the user's session and keeps the majority of their ad revenue** — not because of any content proportion, but simply because the user is on A. A foreign node (B) keeps the ad revenue from the content it serves. No settlement, no Stripe, no cut for routing. It falls out of "the user is on their home node" + "ads ride with reads" (D57). Full model + the "feel like one node" spectrum (v1/v2/v3): `multi-node.md`.

**The read model (decided, 29.09.2026): client-side fan-out for v1.** When a user's feed spans two nodes, **the user's client queries both nodes and merges** — not the home node proxying. The client holds the user's home-node token, calls each node the user follows people on (targeted, not broadcast — the KB's "targeted queries, not broadcasts"), and does a ranked merge of the result sets. Server-side proxy (the home node queries the other node and merges) is **deferred**, not banned: it imports node-to-node trust that D7 is trying to avoid, and a server-side merge that caches foreign data has a confused-deputy risk (a cache key that omits the reader principal leaks one user's read to another). Full model + the security walk-through: `multi-node.md`.

**I6 — the cross-node boundary is the HTTP API + a verified token; remote data is content, never control.** (New invariant, 29.09.2026 — the operator's "mine Node A from Node B" concern.) Two hard rules: (1) **no node ever queries another node's ClickHouse** — the boundary is the HTTP API + a JWKS-verified token (ClickHouse's `remote()`/`cluster()` are for trusted clusters and are rejected for federation); (2) **remote data is untrusted content, never query input, never a key into the local ClickHouse, never a grant** — the feed merge is a result-set *union* of independently I3-authorized reads, so a foreign node's data can't steer what the local node queries. The "mine A from B" attack fails because every read is re-authorized by the *serving* node against the *verified* token — a data reference is not a grant (the same property that stops a local user reading other posts, I3).

**What it rejects.** (1) **A `provider` column** on `group_members` / `documents` — no integrity gain in ClickHouse, breaks the principal classes, forces a table rebuild. (2) **Leaving the format drift** — the three-format member_key + bare author_key is the root of the Following-tab bug and the cross-provider collision; it must be canonicalized, not patched per-read (the 3.179.1 `/by-user` normalization is a stopgap that collapses to the bare form; it is *reversed* by Phase A, which makes the `provider/username` form the real stored form). (3) **Building the cross-node read path before the canonical format + token verification** — a read path on top of an inconsistent identity + unverifiable cross-node tokens is a house on sand. (4) **A global "one database" federation** — the nodes are separate; federation is the read/write path across them, not a shared store. (5) **Cross-ClickHouse federation** (`remote()`/`cluster()`) — a DB-level trust path that bypasses the API's auth; the boundary is the HTTP API (I6).

**The seam.** `api/app/services/auth.py` (the token verification — D7/I1, Phase B), `api/app/v3/endpoints/auth_helper.py` + the reader-principal derivation (Phase A), `api/app/v3/services/clickhouse.py` (the `author_key` + `member_key` + read-gate — Phase A), the data migration (Phase A), `sdk/src/v3.ts` (the Cross-Node Addressing seam — Phases C/D), `marketing/web10-social/src/data/` (the client-side feed merge — Phase D). KB: `security/overview.md` (I1, the Federation section), `auth/auth.md` (Cross-Node Addressing), `db/clickhouse.md` (the schema). **The "how" doc: `multi-node.md`** (the read model, the cross-node boundary, I6, the phase sequencing, the open questions). Lane: `multi-node-federation (D84)` in `parallel-execution.md`.

---

### D83 — The watch page's author is the profile, not an overlay (reversal of the 3.170.0 "stay on the train" rule) [decided]

Operator, 29.09.2026 — "you could also just have about go to their profile page, instead of this extra modal to maintain not sure though what do you think?" (after the watch page's author overlay showed a broken "J" avatar + no banner, and the Follow button read "Follow" on the operator's own video).

**The decision.** The watch page's author row (avatar + name) **navigates to `/u/:username`** — the author's full profile. The 3.170.0 `AuthorOverlay` (the "stay on the train" drawer) is **deleted**. The profile page is the canonical "About" surface: banner, avatar, name, bio, stats, follow, the full post grid — and it is already deep-linkable.

**Why the overlay was wrong (the part that tells you it's correct).** The overlay was a *second* profile surface — a redundant, lower-fidelity copy of the profile page (no banner, fewer posts, no stats). It also shipped with a real bug: it looked up the avatar at `mediaMap['avatar:'+avatar_ref]`, a key the watch page's post-media resolver (`resolvePostsMedia`) never populates — so the avatar always fell back to the initial-letter tile (the "J"), and there was no banner. A modal that is a worse version of the page it previews is friction, not a feature. And the app already had the convention: **every other surface's author click navigates to `/u/:username`** (the feed, the card, the Shorts lens, the comment thread, the search). The watch page was the lone holdout inventing its own modal.

**The self case (the "Follow" bug).** On your own video the Follow button read "Follow" — because `isFollowing` is a followers-group membership check, and you are not a member of your *own* followers group. The correct state for self is **no Follow button** (you can't follow yourself), not a forced "Following." The button is now hidden when `author === token.username`.

**What it rejects.** (1) **A second profile surface** — the overlay was a worse copy of the profile page; one canonical surface wins. (2) **The "stay on the train" rule as a hard constraint** — the original concern (a profile click yanks you off the video) is real but recoverable: the `?t=` URL still restores the exact playback position, so "off the train" is one browser-back. The cost of a clean, single author surface is worth that. (3) **A "Following" label on your own video** — self is a distinct state (no button), not a follow state.

**The seam:** `marketing/web10-social/src/components/Watch/WatchScreen.tsx` (the `AuthorOverlay` component + the `overlayOpen` state + the `readUserPublicProfile`/author-posts fetch are gone; the author button navigates to `/u/:username`; the avatar is resolved from the profile's `avatar_ref` via `resolveMediaRefs`; the Follow button is hidden for self). KB: `social/watch-page.md` (the author section + decision #5 + "What this is not").

---

### D82 — A post carries two bodies of text: an optional `title` (the headline) + `text` (the caption) — one field, app-owned, zero node surface [decided]

Operator, 29.09.2026 — "i am thinking to shorts, videos, hot gossip, the three things, posts should have title and caption, not just one. i.e. two bodies of text would be richer for all three formats. what do you think? definitely a little different from regular social media." → "definitely effects all the screens, they all have to make decisions on displaying title AND/OR caption, two text fields instead of just one. and the implications for ads too, also should fit in with posts potentially!"

**The decision.** A post's body gains an **optional `title`** alongside the existing **`text`** (the caption). Two bodies of text, not one — a deliberate break from the single-caption shape of regular social media. The `title` is the **headline** (the short, punchy line that leads a card / watch header / short overlay); `text` is the **caption** (the longer body). It is **optional everywhere**: a post with no `title` renders exactly as today (caption-only), so there is no migration and no rewrite of existing docs.

**The shape (all client-side — zero node surface, D60):** the node stores `{service, body}` opaquely and does not care what fields are in the body. Adding `title` to the `posts` body is one field the app writes and reads — no new table, no new column, no new endpoint, no contract change. The composer writes it; `fromV3DocToPost` reads it; every surface decides how to show the two fields.

**The per-format split:**

| Format | `title` | `text` (caption) |
|---|---|---|
| **Video** (the YouTube wall) | the chunky card title + the watch-page header | the description under the player |
| **Shorts** | the overlay line on the tile / lens | the expanded caption |
| **Hot Gossip** (Threads) | optional top line — a hot take is caption-only by default | the body |

The load-bearing case is **Video**: today the video wall's "title" is a *lie* — it is `text` truncated to 80 chars. A real, author-controlled `title` is what YouTube is (title + description). **Hot Gossip** is the interesting call: Threads is *just* text, so a headline would be over-structure — the card shows the title only when one exists, otherwise it is the plain text card.

**Ads fall out for free (the part that tells you it's correct).** An ad *is* a `posts` doc tagged `ad` with the same body (ads.md, D55). Add `title` to the post body and the ad creative inherits it with no separate ad change: a post-format ad's card gets a title + caption just like a post, an inline ad uses the title as its line. The `offer` object is untouched — the creative is the post, the offer is the link. That is the "an ad is a post" doctrine doing its job.

**The real work is the render matrix, not the model.** Every surface makes a show/hide/truncate decision for each of the two fields:

| Surface | Title | Caption |
|---|---|---|
| Video wall card (`HomeCard`) | chunky, ~80-char cap | hidden (or 1 line) |
| Watch page | header | full, under the player |
| Shorts tile / lens | overlay line | expanded |
| Hot Gossip card (`DiscoverCard`) | optional top line | the body |
| Ad (post format) | card title | copy |
| Ad (inline) | the line | — |
| Composer | new title input | existing text box |

**Search matches the title too** — a title is the highest-signal string to match; the `?q=` post/video/shorts filters check `title || text`.

**What it rejects.** (1) **A second required field** — `title` is optional; forcing a headline on a hot take (or a caption on a title-only clip) would be over-structure. (2) **A node column / endpoint** — D60: it is a body field the app owns, not platform surface. (3) **A per-format content type** — shorts / videos / gossip are all `posts` docs (shorts.md, D30/D58); the two fields are on the one post shape, not three shapes. (4) **A media `caption`** — the per-media `caption`/`alt_text` (accessibility, on the media doc) is a different thing and stays; the post's `title`/`text` are the post's own two bodies.

**The seam:** `marketing/web10-social/src/data/{types,posts}.ts` (`PostRecord.title`, `fromV3DocToPost`, `createPost`/`updatePost`), `marketing/shared/discover/src/{types,HomeCard,DiscoverCard}.tsx` (`DiscoverPost.title` + the two cards), `src/data/ads-catalog.ts` + `src/data/types.ts` (`AdRecord.title`, `fromV3DocToAd`), the composer (`PostComposer.tsx`), the watch / shorts / lightbox surfaces, and `src/data/search.ts`. KB: `social/ads.md` (the post body shape), `social/shorts.md` (the overlay), `social/discover-card.md` (the card title).

---

### D81 — Copyright takedowns use the "Post-It Note" DMCA rule: a designated-agent email + a manual, fast removal — no takedown queue, no node surface [decided]

Operator, 29.09.2026 — "Use the 'Post-It Note' DMCA rule: Add a simple 'Report Copyright' button and an email address (like copyright@yourapp.com) in your terms of service. If a label emails you to take a video down, you just delete it manually. As long as you act fast, you are legally protected while you are small. we need this on the app for compliance."

**The decision.** Copyright takedowns are a **legal-compliance surface**, not a platform feature. web10 follows the **"Post-It Note" rule**: a designated-agent **email address** + a **fast, manual removal**. A rights holder emails the agent with a link to the infringing content; the node operator opens the link and removes it (the existing board takedown `POST /v3/groups/hide`, or the author's own delete). Acting quickly on valid notices is what keeps a small node legally protected.

**The shape (all client-side + a doc — zero node surface, D60):**

- **The designated agent** is an email: `jacob@web10.app` for the web10 reference node / web10-social (operator correction, 06.11.2026: the previously listed copyright inbox does not exist). A self-hosted node names its **own** agent in its **own terms** — the agent is a terms-level thing, not a `node_config` column (the node stays generic).
- **The in-app affordance is a `mailto:` composer, not a write.** **Settings → About → Report copyright** opens a dialog showing the agent's email + a pre-filled message (the content's link, the author, a rights statement) and hands it to the user's mail client. It never sends anything itself — no data write, no node call.
- **The terms of service publish the address** (`marketing-ui /docs/terms`, "Copyright & DMCA") so a rights holder who doesn't use the app can still find it.

**Why a single entry point, not a per-post button.** The app has many content surfaces (video, shorts, hot gossip, profile, the post lightbox). The mechanism is an **email**, so the button does not belong scattered across every surface — it lives in **one always-reachable place** (Settings → About, next to "Report a bug"). A per-post "Report copyright" on every surface would be the over-built version of a deliberately-small rule.

**What it rejects.** (1) **A takedown queue** — no `takedowns` table, no `/v3/takedowns` endpoint, no in-app report queue. The email **is** the report; a node surface for it would violate D60 (a DMCA queue is a legal/operational concern, not a platform primitive). (2) **A per-post report button on every content surface** — the mechanism is an email, so the affordance is one entry point, not scattered. (3) **A strike system** — no counter, no account penalty. A valid notice removes the content; that's the whole mechanism. (4) **A `node_config` agent column** — the agent is terms-level, not a node-config field (the node stays app-agnostic).

**The seam:** `marketing/web10-social/src/components/shared/ReportCopyright.tsx` (the `mailto:` dialog + the `COPYRIGHT_EMAIL` constant), reached from `SettingsScreen` (the About section). The public doc is `marketing/marketing-ui/public/docs/terms.md`. The KB model is `knowledge-base/web10-v3/social/content-moderation.md` ("Copyright Takedowns").

---

### D80 — Group membership visibility is group policy: a `membership_visibility` contract field governs who can enumerate who's in a group [decided]

Operator, 23.09.2026 — after the "see following/followers on any profile" pass: "everything has to be generic with web10, so cant edit clickhouse.py, needs to be implemented using the query engine" → "this isnt some cia high privacy stuff, use signal for that" → "i actually am a fan of the groups having settings in them … `membership_is_public = true, or false`, to dictate if it shows up. so for the dms the membership shouldnt be public, people shouldnt be able to see who you dm, but people should be able to see who you follow" → "so govern whether the group membership is public in the group policy."

**The decision.** Whether *who is in a group* is publicly enumerable is a **group-policy field**, not a per-user setting and not a global rule. The group contract gains **`membership_visibility`** (`public` | `hidden`, sibling of `join_policy` + `discoverable`):

- **`public`** → the group's membership rows appear in the public reads (`by-user`, `members/list`, the `memberships` query surface). Anyone, anon included, can enumerate who's in it.
- **`hidden`** → they don't. The group still exists and you can still be in it, but *that you're in it* is not enumerable by outsiders.

**The one rule:** a membership row `(G, M)` is publicly visible **iff `G.membership_visibility == public`**. Every read surface honors that single clause — no per-user flag, no reserved service, no doc projection, no multi-clause visibility function.

**web10-social sets it per group type at creation** (app-owned semantics; the node stores a generic field):

| group | `membership_visibility` | why |
|---|---|---|
| **followers** | `public` | who you follow / who follows you is your public graph — the thesis ("your number here is real", "a real network, not a dark forest") |
| **community** | `public` | affiliations are shareable |
| **dm** | `hidden` | who you're DMing is private — not enumerable |
| **close-friends** | `hidden` | it's a private circle |

**The read surfaces (all generic, all honoring the one rule):**
1. **`POST /v3/groups/by-user`** — the primary read: "what groups is user X in?" Returns X's memberships in `public`-visibility groups only, with an optional `tag` filter (D78's `tags` column — pass `"followers"` for the following-list, nothing for the whole graph), paged, and returns the group's metadata (`tags`, `join_policy`, `discoverable`) alongside each membership so the app renders rich cards in one round-trip. Anon-readable.
2. **`memberships` query-engine CTE** — a read-only, opt-in surface over `group_members` (deduped, not-deleted) exposing `public`-visibility groups' rows: `group_id, member_key, role, joined_at`. Same category as `group_meta` (an API-built view over the contract tables, not a writable app service). Hidden-visibility groups' rows simply aren't in the view. For app composition ("users in G who are also in H", rank by role).
3. **`POST /v3/groups/members/list`** — re-gated from bare `is_group_member` to the rule: `public`-visibility groups → any reader; `hidden` → member/owner only.

**Why group policy and not a per-user setting.** The earlier turns explored a per-user `memberships_visible` flag and a doc-as-membership model (attach your membership docs to discover to share them). Both rejected: the flag needs a four-clause visibility rule (self/owner/mutual/setting) and a reserved writable service the node writes to (breaking "all writable services are app-owned"); the doc model copies the fact out of `group_members` (a sync + drift + tombstone-mirror burden) to reuse the doc-attach gate. Group policy needs **one field the node already stores per group, one clause, zero new write path** — `join`/`leave` already write `group_members`, the source of truth. The owner controls it because it's their group, and DM privacy falls out for free (DM groups are created `hidden`).

**Why public-by-default for the social graph.** The thesis is a data-*policy* platform, not a privacy platform: the node is readable by design, the network is public, searchable, above water. The social graph (who follows whom, who's in what community) is the creator's *audience* — their asset — and "your number here is real" means it's verifiable. Hiding it would be the dark-forest behavior D41 rejected. The one genuine sensitivity class — **DM relationships** — is handled by making DM groups `hidden`, honoring "use Signal for that" *within* web10: public graph, private conversations.

**I3 note.** This is a deliberate, recorded *expansion* of what's public (membership rows in `public`-visibility groups), the same class as D41 making content node-readable — not a leak. The conformance suite gains a **positive** test (anon reads `by-user` / `members/list` on a public group; DM-group memberships absent from `by-user`) rather than only anti-tests.

**Rejects.** (1) **Global "memberships table is totally public"** — leaks DM relationships; the operator's DM-privacy call rules it out. (2) **Per-user `memberships_visible` flag** — four-clause rule + reserved node-written service; group policy is strictly simpler. (3) **Doc-as-membership (attach to discover to share)** — copies the fact out of `group_members` (sync/drift/tombstone burden) and reserves a writable service name the node owns, breaking "all writable services are app-owned." (4) **A `listMembers` structural op + D58 role re-gate** — unnecessary once visibility is a contract field; the rule is one clause, not a permission-map lookup.

**Files:** `api/app/v3/services/clickhouse.py` (contract field + `by-user` read + `members/list` gate), `api/app/v3/endpoints/groups.py` (`by-user` route), `api/app/v3/services/safe_query.py` + `endpoints/query.py` (the `memberships` CTE, opt-in), `sdk/src/v3.ts` (`byUserGroups` + `withMemberships` query flag), `marketing/web10-social/src/data/groups.ts` (set `membership_visibility` at create per type), `marketing/web10-social/src/data/follows.ts` (kill the `countUserFollowing` miscount; real following read), the profile list screens (`/u/:username/followers`, `/u/:username/following`). KB: `groups/access.md` + `groups/overview.md` (the third visibility axis), `query-engine.md` (the `memberships` surface).

---

### D79 — The Messages surface is chat-only: the Mail and CRM views are deleted [decided]

Operator, 22.09.2026 — "can we hide the mail and the crm thing from the messages part, it is just distracting" → "can actually just delete those views!"

**The decision.** The Messages surface is **chat only**: DMs + group chats, one screen, no view toggle. The **Mail** and **CRM** views (shipped in 1.0.182 as the "one inbox, three apps" lens demo) are **deleted** — `MailView.tsx` / `CrmView.tsx` removed, the Chat/Mail/CRM toggle bar removed from the messages screen, and the `?view=mail` / `?view=crm` deep links retired (a stale link lands on chat).

**Why.** The lens idea proved its point in the demo video and the pitch; as a permanent fixture it costs the flagship surface a row of chrome and a split of the user's attention on every visit. The operator's call: it's distracting, the chat is the product. The "view lenses everywhere" idea stays parked in `later.md` — the *concept* (same records, different lenses) is unchanged; only the in-product Mail/CRM rendering of it is gone.

**What stays.** The **data layer is untouched**: `contacts.ts` (notes, `crm_status`, spam flags), the DM `subject` field, and the `dms`/`contacts` collections all remain — they're the substrate a future lens (or a separate app) would read, and the bugbot DM flow (D70) still writes `subject` on its reports. Only the two renderings are deleted.

**Rejects.** (1) **Hiding the toggle behind a setting** — the operator asked to delete, and a setting that nobody flips is settings-surface sprawl. (2) **Keeping the views as separate routes** (`/messages/mail`) — same distraction, worse discoverability.

**Files:** `marketing/web10-social/src/components/Chat/` (DmsScreen trimmed, MailView/CrmView deleted), `screenshots/` (harness + README), tests re-pinned; `later.md` references updated.

---

### D78 — Groups carry a platform-level `tags` column; web10-social classifies its groups by tag [decided]

Operator, 18.09.2026 — after the "followers groups showing in My Groups" bug: "is this a fundamental protocol flaw? should groups themselves have tags? … this would be an issue for any app architecture not just social media. we could add tags to the groups in clickhouse, make a clickhouse upgrade right?" Tag scheme: "web10-social-group web10-social-dm web10-social-followers."

**The decision.** `group_contracts` gains a **`tags` column** (`Array(String)`, default `[]`) — a generic, app-agnostic label set on the group primitive, symmetric with the existing `documents.tags` column + `has(tags, …)` read filter. Set at `createGroup(…, { tags })` / `updateGroup(…, { tags })`; selected server-side by a "my groups by tag" read (`group_members` ⋈ `group_contracts` WHERE `has(tags, …)`), I3-scoped to the reader's memberships. The **platform stores + matches tags; the app decides what they mean** — exactly the doc-tag model. web10-social's scheme (namespaced to avoid cross-app collision on a shared node): `web10-social-group` (a community — the Groups surface feed), `web10-social-followers` (a follow target — the following feed), `web10-social-dm` (a 2-member conversation), `web10-social-chat` (an N-member conversation — the Messages surface).

**Why a platform column, and not an identity doc "out of the gate."** The group *face* lives in an **app-named** service (`web10-social-group-identity`, D60). A universal platform can't mandate an app-named service for every group — that bakes a social concept into the protocol. A generic `tags` column is app-agnostic (a music app tags `web10-music-playlist`, a shop `web10-shop-catalog`), so it generalizes to every app, which is the point. The precedent is already in the schema: `group_contracts.discoverable` (UInt8) is a platform-level group attribute added via `ALTER TABLE … ADD COLUMN IF NOT EXISTS` — `tags` is the identical move, one type wider.

**Why it beats the client-side id-pattern blocklist.** My Groups was a blocklist of id shapes (`/followers`, `dm-`, `-{username}`, exact discover id). Blocklists are brittle: they leaked followed users' followers groups (the reported bug) and group chats (a known v1 gap), and any new infra group type leaks too. A tag **whitelist** inverts it: a group shows in a surface only if it carries that surface's tag. Infra groups are excluded by construction (tagged `…-followers` / `…-dm`), a new group type just gets a new tag, and selection is one server-side read — no client-side pattern matching, no "remember every infra shape."

**Relationship to the face `kind` (D77).** The group **tag** is the *selection* classifier (which surface a group belongs to); the face **`kind`** is a *render* hint (how to render it once selected). The tag supersedes `kind` for surface routing (a `web10-social-chat` group is a chat; a `web10-social-group` group is a community); `kind` is retained on the face for backward compatibility with pre-tag groups and as a render hint.

**Backward compatibility / migration.** New groups are tagged at creation. Legacy groups (`tags = []`) are seeded by a **one-time migration** from the current id patterns (followers / dm / discover / app-storage / community), used once, after which the tag is authoritative and the patterns retire — the same shape as the `discoverable` default-flip migration.

**Rejects.** (1) **An identity doc on every group** — the identity service is app-named; a universal platform can't mandate it, so it doesn't generalize. (2) **A group_id prefix/suffix convention** (`chat-`, `/followers`) — collides with real names and is exactly the brittleness being removed. (3) **Client-side id-pattern filtering** — the blocklist that caused the bug. (4) **A platform `kind`/`type` enum** — would bake app concepts (community/chat/followers) into the protocol; a generic `tags` column keeps the platform one size.

**Files:** `groups/overview.md` (the primitive), `groups/identity.md` (tag vs face `kind`), `social/group-chat.md` (the v1 gap is closed); the build is the `group_contracts.tags` column + `createGroup`/`updateGroup`/`getMyGroups({tags})` (API + SDK) + the social app tagging at creation + the one-time migration.

---

### D77 — Group chat is an N-member group with `kind:'chat'` on its face, rendered in Messages [decided]

Operator, 17.09.2026 — "do we have group messaging or no? group would have a name some kind of chat name. group chat is pretty major thing i feel to just basic cover then our messaging is straight up golden. straight up flagship messaging after that."

**The decision.** Group chat is **not a new primitive** — it is the existing **group**, the same one a DM is (a DM is a 2-member `dm-` group; a group chat is an N-member group), distinguished by a **`kind: 'chat'` field on the group's face** (the `web10-social-group-identity` doc, D60) and rendered in the **Messages** surface, not the Groups surface. A group chat has a **user-chosen name** (the face's `name`), a **member list** (bare-username members, invite_only), and **per-sender messages** (`posts` docs in the group, each carrying `sender_username`/`sender_provider` so every bubble says who said it). Zero node changes — groups, roles, the identity service, and `posts`-in-a-group all exist; this is a client-side composition + one new `kind` field.

**Why `kind` on the face, and not a group_id prefix.** A `chat-{slug}` prefix collides with a community someone legitimately names "Chat Room" (slug `chat-room`), and the group_id is an internal id the user never sees. The `kind` field is explicit, collision-free, and lives on the face the app already reads for the name. Classification = read the identity, check `kind`; a group with no `kind:'chat'` is a community (backward compatible — every pre-existing community has no `kind`).

**Why the two surfaces stay disjoint.** Messages = DMs + group chats (conversations). Groups = communities (content feeds). A group chat is a *conversation* (named, per-sender, invite_only); a community is a *feed* (posts with author, optionally public/discoverable). Same group primitive, different surface + `kind`. v1 finds chats via `getMyGroupChats` (an identity `kind` read); excluding them from My Groups is a small follow-up (a chat may also show in My Groups for v1).

**Real-time: CRUD-only in v1.** The DM P2P fast path is pairwise; fanning a nudge to N members (and handling offline ones) is a real design question. v1 ships CRUD-only — a group message lands when the recipient opens/refreshes (the same guarantee a DM has with P2P off). The group nudge is a follow-up. This is explicitly shippable: the message is durable in the group regardless of the nudge.

**Rejects.** (1) **A new node "group message" primitive** — unnecessary; the group + `posts`-in-group already does it. (2) **A group_id `chat-` prefix** — collides with real community names. (3) **Reusing the community feed as the group chat** — wrong surface + wrong render (a feed is not a per-sender conversation). (4) **Real-time P2P fan-out in v1** — the pairwise nudge doesn't generalize to N; ship CRUD-only, add fan-out later.

**Files:** `social/group-chat.md` (the model); the build is `src/data/groupChat.ts` + the Messages surface (create flow, list, thread view) — lane `social-v3`.

---

### D76 — Node licensing: SSPL-1.0, free core, no gate — the "next WordPress" model [decided]

Operator, 16.09.2026 — after a licensing thread that started as "put a Gumroad on the marketing page, buy a license key to activate your web10, detect active users, require a license size, warn 'upgrade your license' when the server gets too poppin" and ended at: "i get it so no gumroad! just sspl it! no gating it!"

**The decision.** The web10 node is **SSPL-1.0** (the `LICENSE` at the repo root, verbatim MongoDB SSPL v1). The core is **free to run, self-host, and extend — no license key, no tier gate, no registration cap, no "you need a license" pester.** Monetization is **not** on the software; it is on the **service** (D57): hosted nodes (usage-based tiers), node-level ads (the operator's inventory, web10 takes 10–15%), the no-ads subscription (70/30 split), and enterprise (the $999+ tier: dedicated node, SLA, DR, white-glove). The "personal / influencer / corporate" tiers the operator floated are **hosting + service tiers, not software licenses**: personal = free core (self-host or free hosted), influencer = the hosted node, corporate = enterprise/VIP.

**Why SSPL (and not a license key, and not plain MIT).**
1. **A license key / usage gate on the core is the one thing that kills the "next WordPress" play.** WordPress core is free for commercial use — no key, no cap, no banner — and that is *why* it won. The flywheel is free core → everyone builds on it → the ecosystem compounds → the money is in hosting + marketplace + enterprise. The moment a serious operator must "get a license" to run a commercial node, web10 stops being the open platform and becomes a vendor charging for the thing; the self-hosters and tinkerers (the would-be evangelists) bolt for Mastodon/Ghost/the fediverse. MongoDB's and Elastic's license moves are the cautionary tales (revolt, the Open Search fork, brand damage).
2. **SSPL is the moat around the actual revenue line.** web10's money is in *hosted nodes* — offering web10-as-a-service. SSPL §13 says: offer a *modified* web10 as a service → release the Service Source Code under the same license. That stops a fast-follower from cloning web10's modifications closed-source and undercutting on hosting — the exact AWS-DynamoDB-vs-MongoDB dynamic that made MongoDB pick SSPL. It is a moat against *closed-source service clones*, not against open-source competition (an unmodified fork can still run as a service and compete on price/support — §13 only forces them to open their *modifications*).
3. **MIT would be the wrong call.** Permissive licensing lets someone take web10, close-source it, and resell it as their own brand — the opposite of the moat. SSPL (or AGPL) is required to keep the service layer defensible. SSPL over AGPL because it is the stronger, more specific service-layer protection and is the proven choice for exactly this "free engine + paid service" shape.

**The tiers map onto services, never onto the software.**
- **Personal** — free core, self-host or free hosted. No key, no cap. *(WordPress core.)*
- **Influencer** — the hosted node ($49 / $199). They pay for *us hosting it*, not for the software. *(WordPress.com.)*
- **Corporate / Enterprise** — the $999+ tier (dedicated node, SLA, DR, white-glove). A contract/SLA is normal here because enterprise customers *want* a party to sue; it never touches the open core. *(WordPress VIP.)*

**The "soft wall," done right (replaces the rejected "pester / registration cap").** No "you need a license" banner — that is the opposite of the "no landlord" brand that *is* the product. The nudge is an **upsell to a service, not a demand for compliance**: when a self-hosted node gets big, the message is "your node's getting poppin — want us to host it and take the infra off your plate?" No registration cap on the free core — a large self-hosted node is a *lighthouse* for the "next WordPress" story (proof it scales, a case study, a recruiting ad); capping it would cap web10's own marketing.

**The line, in one sentence:** the landlord owns the *building service*, never the *software*. Free core, unlimited, no key. Money in hosting + node ads + enterprise.

**Rejects.** (1) **A Gumroad license key to activate the node** — gates the software; kills the ownership thesis + the open-platform flywheel. (2) **A usage/registration cap on the free core** — trial-ifies the core, caps the lighthouses, reads as "not really free." (3) **A "you need a license" pester banner** — sours the no-landlord brand; a demand, not an offer. (4) **Rebranding the SSPL text to "web10"** (the prior `LICENSE-Community.txt` state) — the SSPL forbids altering its text, the license text is copyrighted by MongoDB, and a tampered license is a legal nullity that undermines the §13 protection it was meant to provide; fixed in 3.99.1 (verbatim SSPL v1 restored, file renamed to `LICENSE`). (5) **MIT / permissive** — no service-layer moat; a competitor could close-source and resell.

**The honest costs + the one gray area.** SSPL is **source-available, not OSI open source** — a small loss of the "open source" halo and some reflexive adoption friction, accepted because the audience is creators (not infra devs) and the service moat is worth more. The **SDK-embedding gray area**: if web10's data layer / auth is ever embedded inside a *third party's* closed product, §13's "offering the Program as a service" gets murky (is their app offering the Program?). For the node-as-a-platform model this is a non-issue; if the embed-SDK story becomes important, get a lawyer's read on §13 scope *before* it matters — do not assume.

**Files (docs only, no code):** D76 here; the `LICENSE` fix + README License section (3.99.1); the open follow-up is a `knowledge-base/web10-v3/licensing.md` KB doc (the full model: why SSPL, what §13 protects, what it doesn't, the tier→service mapping, the soft-wall nudge, the SDK gray area) — to be written when the operator wants the KB spec locked.
---

### D75 — Monetization is app-owned: the ad catalog + onboarding move to web10-social; the node's ad mechanism is service-agnostic [decided]

Operator, 15.09.2026 — the v2-straggler audit surfaced that the node hardcodes `collection_name = 'posts'` in the ad path (`resolve_pinned_ads` D55, `get_active_node_ads` D57, `can_read_carrier_post` D68) and the KB's own open item (`ads-dissemination.md:131` — "v3 on `posts`; the universal-documents vision is later"). Operator: "this should be generalized if its not, the idea is someone else could easily make a web10 app with ads. doesnt need to be posts" → then, on the tension: "at a basic level we want to make a killer social app product, so ads as a post make tons of sense actually. but making it where you can make any data type that makes the ad catalog ridiculous kind of" → the resolution: "the solution is move the ad catalog + monetization out of the authenticator… the affiliate marketing onboarding should live in the social app. the ad catalog maker should live in the social app. all made possible with web10. this separates well, then web10 is the data layer the everything app protocol, web10 social is the proof you could make a killer app that monetizes like mad good… the ad catalog is posts, specific to web10 social, makes it clear it is web10 social ads, that is the shape" → then: "web10 social should have some kind of admin acct on the node detection where you can configure node ads if in web10 social as the node admin, you see an extra choice in the menu that is node monetization" → "ads dont have to be posts now! they can be generic, since web10 social shapes them as posts!"

**The decision.** The ad *mechanism* is a node primitive and is **service-agnostic**; the ad *catalog* + monetization *onboarding* are **app-owned**, and web10-social is the first (and for now only) app that builds them. Two separations, one move:

1. **The node stops vetting the ad's service.** The `collection_name = 'posts'` filter is dropped from `resolve_pinned_ads` (D55), `get_active_node_ads` (D57), and `can_read_carrier_post` (D68). An ad is identified by its **tag** (`ad` / `node_ad`) + the **`ad_preference` pointer** (`ad_target`) + **group membership (I3)** — not by its collection. The read path was already service-generic (`w.read('notes', …)` works; `attach_node_ads` already sprinkles node ads onto whatever docs a read returns); the collection filter was the only thing forcing `posts`. Backward-compatible: `posts` ads keep working identically; a non-social app can now pin an ad that is any doc it references.
2. **The catalog + onboarding move to web10-social.** The authenticator's Studio monetization cards (`AdsCard` the ad catalog, `AffiliateProgramsCard`, `DirectDealsCard`, `LadderCard`, `AdInventoryCard` node ads, `MembershipsCard`) are **removed** from `ui/` and **re-homed** in `web10-social` as a deep-linked **Monetization** surface. "An ad is a post tagged `ad`" is now explicitly a **web10-social shape** (the app owns its catalog), not a protocol rule. The authenticator keeps identity / contracts / groups / node-config — no monetization.
3. **Node monetization is admin-gated in the social app.** web10-social detects the node admin via the existing `POST /am_admin` (no new endpoint). When the current user is the node admin, an extra **"Node Monetization"** icon appears in the nav (a sibling of Groups — the desktop sidebar + the mobile "More" sheet) where the operator configures node ads (the `AdInventoryCard` logic: the `node_ad`-tagged docs on the discover group + the `node_ad_percentage` node-config toggle). Non-admins never see it.

**Why.** D60 — the protocol stays one size; the app owns the schema. The `posts` hardcode was the same class of leak D60 reversed for the group identity + the session oracle: the node learning "an ad is a post" is the node learning an app's specifics. But the operator's pushback is the load-bearing fact: **the killer product is social, and for social, an ad IS a post** — so the catalog being posts-shaped is *correct*, it just wasn't *labeled* as a social decision. The move makes that labeling structural: the node provides the service-agnostic mechanism (any app can monetize), and web10-social shapes the catalog as posts because that's what a social ad is. The "ridiculous generic catalog" never gets built — the catalog is social's, so it's allowed to be posts-shaped without claiming to be the protocol's. And it resolves the KB's own open item (`ads-dissemination.md:131`) to: *"the ad's creative is service-agnostic at the node (any doc can be a pinned ad target / node ad / HLS carrier); the ad catalog is app-owned, and web10-social's is posts."*

**The shape.**
- **Node (`api/app/v3/services/clickhouse.py`):** drop `collection_name = 'posts'` in the three functions. `resolve_pinned_ads` serves whatever `ad_target` references (I3-checked by the ad's group membership); `get_active_node_ads` reads `node_ad`-tagged docs in the discover group from any service; `can_read_carrier_post` checks any doc whose `media_refs` carry the media, in a group the reader can read.
- **web10-social (`marketing/web10-social/`):** a new `/monetize` surface (deep-linked, URL holds state) with two sections — **Creator** (all users: the ad catalog maker + affiliate onboarding, moved from the authenticator) and **Node** (node admin only: node ads). Node-admin detection: call `/am_admin` with the current token, cache the result, gate the "Node Monetization" nav icon (a sibling of the Groups icon in the sidebar + "More" sheet) on it.
- **Authenticator (`ui/`):** the six Studio monetization cards + their data (`ads-data.ts` / the monetization parts of `studio-data.ts`) are deleted. `MembershipsCard` (the dead `/payments/stripe/connect` caller) is deleted, not moved.

**Rejects.** (1) **Full any-doc ads with a generic node-side catalog** — the "ridiculous" option: a generic document-picker catalog the node owns. The node doesn't own a catalog at all; the app does. (2) **Leave the `posts` filter and just fix the KB framing** — it keeps the node vetting an app's specifics (the D60 smell) and leaves a non-social app unable to pin a non-post ad. (3) **Keep monetization in the authenticator** — the authenticator is the identity/consent surface; a creator's ad catalog + affiliate onboarding is product surface, and it belongs where the product (the social app) is. (4) **A new node endpoint for admin detection** — `POST /am_admin` already exists and is what the authenticator's `I.checkAdmin()` uses; the social app reuses it.

**Gates / open.** The node-ads *percentage* toggle reads/writes node config (`/config`, admin) — the social app's Node Monetization section is the first non-authenticator consumer of the admin config surface. The `ad_album` / catalog structure (D55) is unchanged — it's still posts-shaped in social, just now *owned* by social. Content moderation's separate `posts` hardcode (`documents.py:27`, D59 — only posts-on-discover auto-hide) is **out of scope** here (a different coupling, not ads). Full model: `knowledge-base/web10-v3/social/ads.md` + `ads-dissemination.md` + `node-ads.md` (the "app-owned" framing) + D68 (the carrier check). Execution: a new `monetization` lane in `parallel-execution.md`.

---

### D74 — The discover card is one shared component: `@web10/discover`, consumed by both apps [decided]

Operator, 15.09.2026 — "on the social apps discover and seeing photos in the video view… should have been only videos" + "the marketing uis video trending looks more youtubey as intended" + "i want this to be like they are both a sick discover page with great features, shared features can do everything on both, see comments on both!" (after the greyed-out-video bug: "the videos are still greyed out… on the chrome mobile app on pixel 9… in the social app the discover and the feed the videos display just fine").

**The decision.** The discover card — the ranked post card with the video, the engagement bar, the comments, the rank badge, the heat glow — is **one shared component** in a new source package, `@web10/discover` (`marketing/shared/discover/`), consumed by **both** `web10-social` and `marketing-ui`. The social app's DiscoverCard is the foundation (it's the better, working one); the marketing /trending card adopts it. One source, two apps — the discover feature is the same on both, so it can't drift.

**The greyed-out bug (the trigger).** The marketing /trending card rendered `<video src={read_url}>` — the **raw source file** (the user's original camera upload, typically HEVC/AV1). Desktop Chrome decodes HEVC/AV1; mobile Chrome on a Pixel 9 doesn't → a greyed-out tile. The social app worked because it plays the **transcoded HLS** (H.264/AAC) via `sourceFromMedia` (status `done` + `manifest_url` → hls.js). The node already mints `transcoding_settings.manifest_url` into the marketing page's resolved media refs (`/v3/read` → `_mint_hls_manifest_urls`) — the marketing-ui just ignored it. The shared `VideoPlayer`/`sourceFromMedia` fixes it: both apps now play the transcoded HLS.

**The shape.**
- **The package** (`marketing/shared/discover/`): a **source** package (no build step) — `main`/`exports` point at `src/index.ts`. It owns the presentational card + its presentational deps, all self-contained (plain HTML + the shared design tokens, no radix/cva): `DiscoverCard` (the card), `VideoPlayer`/`HlsVideoPlayer`/`MediaCarousel` (the player), `PostActions`/`CommentThread` (the engagement bar + comments), `RankBadge`/`heatTier`/`HEAT_SHADOW` (the rank + glow), and the types (`DiscoverPost`, `MediaItem`, `TranscodingSettings`, `CommentItem`).
- **The data seam is injected** (`readComments` / `createComment` / `onToggleReaction` / `onAuthorClick`). The package is presentational and knows nothing about wapi or the public ledger — the social app injects its wapi-backed data, the marketing injects its public-ledger reader. This is what lets one card run on both apps' data.
- **Two modes.** `interactive` (web10-social, logged in): full `PostActions` (like toggles, comment compose), author click navigates in-app. `remote` (marketing-ui, anon): the like is display-only (an anon visitor can't like), the comment compose is a **link-out to the post permalink**, and the author + post text are **link-outs to web10 social** — "clicking comment or post will bring you to web10 social." The read side (video, counts, the comment list, rank, glow) is **identical** — "see comments on both."
- **Consumption.** Both apps add `"@web10/discover": "file:../shared/discover"` + a Vite alias to the package source (compiled as app code, not pre-bundled). The package has **no node_modules of its own** (a second `react` would break the hooks dispatcher) — its bare imports resolve to the consuming app's deps via the Vite alias + a tsconfig `paths` mapping (for tsc). Both apps' `tsconfig`/`vite.config` carry the alias + `paths` + the `react`/`react-dom`/`lucide-react`/`clsx`/`tailwind-merge` single-instance mappings.
- **Videos-only video view.** The "Video" view (both apps) is **videos only** — competing with YouTube, photos don't belong. The filter is the render-time gate (a post is a video if it's tagged video OR its first resolved media is a video), not the client-asserted tag alone.

**Why.** The two discover surfaces had **drifted** into independent implementations (the marketing `TrendingCard`/`YouTubeCard` vs the social `DiscoverCard`/`DiscoverYouTubeCard`) — duplicated card chrome, a divergent video path (the bug), a divergent engagement bar. The greyed-out video was the drift leaking out. Copying one piece (just the `VideoPlayer`) would have added a fourth divergent copy instead of fixing the drift. A shared source package makes "the discover is the same on both" **structurally true** instead of a hope: one card, one player, one engagement bar, one comment thread — and the next change to any of them lands on both apps at once.

**Rejects.** (1) **Copy the `VideoPlayer` into marketing-ui** (the repo's old "sync, don't fork" convention) — it fixes the video but leaves the card chrome + engagement bar duplicated and drifting; the next break is the engagement bar, then the rank badge. (2) **A built shared package** (a `dist/` + build step) — the two apps are Vite + React 19; a source package consumed directly is simpler (no build, no version-skew), and the single-`react` requirement is handled by the alias, not by a build. (3) **A workspace/package-manager monorepo** (pnpm workspaces, etc.) — overkill for two apps; the `file:` dep + Vite alias is the minimal mechanism that works with the existing Bun setup. (4) **Making the social app's card a link-out** (the marketing's old behavior) — the social app is logged in and interactive; the link-out is the *remote* mode only. (5) **Keeping the video view as "video + image"** — the operator wants a YouTube competitor; photos in the video view is the exact thing that read as "not youtubey."

**Gates / open.** The social app's `DiscoverScreen` still owns its screen-level chrome (the knob rack, the suggested-users row, the profile map) — that's app-specific and stays. The shared package is the *card*, not the *screen*. Follow-up: the social app's in-app Discover and the marketing /trending could share the *screen* chrome too (the knob rack is already a verbatim copy) if the drift there becomes a problem — but the card (the high-churn surface) is now shared.

Full model: `knowledge-base/web10-v3/social/discover-card.md` (the spec). Execution: the `discover-board` lane in `parallel-execution.md`.

---

### D73 — The feed is a query, not an endpoint: the query engine gains a prepare pass (read + resolve), `POST /v3/feed` is retired [decided]

Operator, 15.09.2026 — after the "liking isn't working on discover" + "reposts should work everywhere" thread surfaced that the node's `POST /v3/feed` (`feed.py`) hardcodes the social read (power-mean ranked page of `posts` + the node reading the `profile` service + resolving the `avatar_ref`): "i dont think there should be a feed.py… breaks the kb standards" → "we added the general query engine to do something like this 267 requests in one… for any app to get this, and for the social app to do this in the general query engine? then you dont need an endpoint, that query engine is secure, and lets devs do that 267 → 1 type stuff, and the social app serves as an example" → "could you bake it into the query? the prepare step? so improve the engine?" → "i just hope it does the exact same thing but using the engine! lets write to the knowledge base how we are going to do it! then implement this!"

**Decided** — the platform exposes **no bespoke feed endpoint**. The social app's following feed is a **query the app writes** over the flexible-read engine (`POST /v3/query`, `w.query()`), and the engine gains a **prepare pass** so the one query returns **render-ready** rows. `POST /v3/feed` (`feed.py`) + the SDK's `w.feed` are **retired**.

1. **The data read is the query engine.** The feed's board base + power-mean ranking + keyset cursor + exact reaction/comment counts + the author's face are expressible as one safe `SELECT` over the service names (`posts` / `reactions` / `comments` / `profile`). The boundary CTEs (safe-query.md) are *exactly* the board base per service — the group filter + block/sharing/hidden — so the query is I3-gated by construction. The app's query names the `profile` service (the app knows its own face); the node hardcodes nothing.
2. **The prepare pass (the engine improvement).** After the SELECT, the engine optionally **mints** the result rows: `media` (presign `body.media_refs` author-scoped + per-reader HLS sigs for transcoded video), `ads` (attach pinned + node ad from `ad_mode`/`ad_target`), `face` (presign the author's face media from a caller-declared field, e.g. the JOINed profile's `avatar_ref`). It reuses the existing `resolve_media_urls_in_docs` / `_mint_hls_manifest_urls` / `attach_pinned_ads` / `attach_node_ads` verbatim — a thin orchestration over them, applied to the query's rows. One round-trip, render-ready.
3. **Safety (why a capability-minter on a query surface is OK).** The boundary CTEs already proved the reader can read every doc in the result; the prepare pass only touches docs *already in the result* (no escalation). Each pass is access-bound (author-scoped presign, per-reader HLS sig, I3-checked ads). Media/HLS/ads/face are **universal** primitives (D44/D49/D55/D57) — baking them in keeps the engine generic, not social.
4. **Engine change:** the boundary CTE's exposed columns gain `ad_mode` + `ad_target` (the ad-attach pass reads them off the row).
5. **Behavior-preserved (the bar: exact same thing, via the engine).** The query reproduces `read_feed`'s output (same ranking, cursor, counts, ads/media/HLS, face). Two places the engine is *more correct* and both match in practice for the following feed: engagement counts + the author face are now **group-scoped** (readable groups) instead of global — reactions/comments default to the discover group (D62) and the following feed's authors are followed (followers-group members), so identical in practice, and a doc/face the reader genuinely can't read no longer leaks.

**Why:** D60 — the protocol stays universal; the node exposes only universal primitives (the safe query + the prepare pass), never app-specific concepts. The moment the platform grew a `/feed` endpoint that reads the social `profile` service + resolves the `avatar_ref`, it stopped being universal (the same class of leak D60 reversed for the group identity + the session oracle). The query engine already *is* the universal "267 → 1" primitive — the social app should use it and serve as the example, not get a bespoke endpoint. The prepare pass closes the one gap (a SELECT can't mint a presigned URL / HLS sig), so the engine becomes the complete **flexible read**: safe query over your groups + optional resolve/mint.

**Rejected:** keeping `feed.py` as-is (a D60 leak — the node knows the social face); a separate `POST /v3/prepare` endpoint (two round-trips + passing doc_ids between calls — the prepare belongs on the query that produced the rows); moving the minting fully client-side (re-introduces the N+1 the feed read exists to kill — the presigner/sig-minter/ad-catalog are node capabilities); a per-app "face" table/endpoint (D60 — the face is an app-named service the app's query reads).

**Files (docs only, no code):** D73 here; `knowledge-base/web10-v3/query-engine.md` (the prepare pass + the feed-as-query reference, Phasing 4); the `query-engine` lane in `parallel-execution.md` (engine keystone → SDK → client → retire `feed.py`). **Fixes the D69 numbering collision:** the feed read was mislabeled "D69" in the changelog (D69 is Notifications); it has no decision of its own and is now subsumed by D73 (the feed-as-query pattern under the query engine). Full model: `knowledge-base/web10-v3/query-engine.md` + `safe-query.md`.


---

### D72 — web10-social is a serious PWA: a real service worker + an install prompt, at the moment of value [decided]

Operator, 14.09.2026 — "i feel like we could be at the point where the web experience could seriously lack right? with the tik tok style reel stuff, should the pwa download part be much more aggressive? on the phone?" → "yeah lets do this this sounds like firming up the pwa side of things, making it a serious pwa."

**The decision.** web10-social stops being a *technically-installable* PWA and becomes a *serious* one. D41 already made the call that the client is a PWA, not a native app ("we are making the PWA the thing") — this decision is what makes that true for the one surface where the web gap is widest, the vertical short-form feed (`/shorts`, 3.90.0). On a phone browser the reel experience genuinely lacks: the browser chrome eats the viewport, autoplay-with-audio is blocked until the first tap, the back button yanks you out of the scroll-snap feed, and there is no offline. A PWA is the closest you can get to native without an app store — but only if it is *actually installed*. Today it can't really be: `public/serviceWorker.js` is a **stub** (`const assets = []`, no real caching, no offline) and there is **no `beforeinstallprompt` handling anywhere** in the app, so the only install path is the user finding the browser's buried "Add to Home Screen" menu (a ~2% funnel). Two parts:

1. **Make install real (the enabling work).** Turn the stub service worker into a real one — app-shell precache, an offline fallback route, and an update flow — and wire `beforeinstallprompt` → a custom install surface. The browser only fires `beforeinstallprompt` when the PWA meets the installability bar (valid manifest + a *registered, functioning* service worker + served over HTTPS); the manifest is already fine (`display: standalone`, 192/512 icons), the SW is the missing tooth.
2. **Prompt at the moment of value, not on a timer.** Do *not* nag on load — that is the "aggressive" anti-pattern and it reads as jank (it fails the screenshot test, design.md §1). Prompt *contextually*: when someone opens Shorts on a phone, or after they like/follow a creator (they've just signalled "this is my place"). One tasteful, dismissible surface — "install to keep your feed + go offline" — never a modal wall. That is the Meta-grade move: aggressive about *retention*, not about *interruption*.

**Why.** The D20 test — does it make the creator platform better? Yes. A fan who installs the PWA is a fan who comes back, which is the whole "own your audience" pitch in practice (thesis.md). The reel/shorts surface is the one where the web-vs-native gap is widest, so this is where installability pays off most. It also closes the gap D47 left open ("installability, per-app, later") for the first-party killer app specifically.

**Rejects:** a native app (D41 — the client is a PWA, no app store) · an aggressive on-load install modal (jank, fails the screenshot test, trains users to dismiss) · a timer-based prompt (not tied to value, reads as an ad) · leaving the SW a stub and only adding a prompt (the browser won't fire `beforeinstallprompt` without a functioning SW — the prompt is downstream of the SW) · gating the prompt behind a consent/privacy popup (the install prompt is a UX affordance, not a data-collection event; D56's content-blind telemetry already covers the "did they install" signal via a content-free GA4 event).

**The line it does not cross (D56):** the "installed" event is a content-free GA4 action (a count + the trigger context — `shorts` / `engagement`), never the user's content. The offline cache stores the *app shell* (JS/CSS/HTML), not user content — the feed is always re-read from the node, so caching the shell never means serving a fan stale or another creator's data.

Full model: `knowledge-base/web10-v3/social/pwa.md` (the spec). Execution: `plan.md` "PWA: make web10-social a serious installable app" + the `pwa-install` lane in `parallel-execution.md`.

---

### D71 — The post permalink is rich when shared: the node renders the preview, the browser gets the SPA [decided]

**The decision.** When a post's permalink (`social.web10.app/u/:username/p/:postId`) is fetched by a **social crawler** (Facebook, iMessage/Apple, X, Slack, WhatsApp, Telegram, Discord, LinkedIn, …), the **node** answers it with an HTML document carrying the post's **Open Graph + Twitter Card** tags — title, description, and a **thumbnail** (the post's first image, or the video's D44 poster frame). When fetched by a **browser**, the SPA is served exactly as today. The split is decided at the edge: the social app's nginx proxies the post-permalink path to the node (`GET /v3/share/post/{username}/{post_id}`) **only when the User-Agent is a known crawler**; everything else gets the SPA. The node target is injected at deploy time (`API_PROXY_TARGET`), so one image serves dev and prod.

**Why.** The Share button already emits the post permalink, but web10-social is a client-rendered PWA — the permalink is a *route*, and nginx serves the static `index.html` for every path. A crawler does not run JavaScript, so it reads no post-specific meta and renders a bare link. That kills the pitch at the moment it matters most: the friend who is *being shown* the post. The preview card is the whole value proposition in miniature. The node is the right party to render it — it is the source of truth for the post and already has every primitive (read-by-doc_id, the group read gate, media resolution with fresh presigned thumbnails, author profiles). The fix is a thin, public, read-only endpoint + an edge split; no SSR framework, no build-time coupling between the API and the social bundle.

**The shape.**
- **Endpoint:** `GET /v3/share/post/{username}/{post_id}` — public, no token, no app contract. Reads the post by `doc_id` (`get_document_any_author` — the URL's `post_id`; the `username` is the display author for the canonical URL, not the read key, so a reshared link still resolves), reads its groups, and decides **public-readability**: the post previews-with-content only if *any* of its groups grants `readAll` on `posts` to the public class (`can_read_group(group, "anon", "posts", authenticated=False)`). A public post is in the discover group (public by design, D41); a followers-only / private post is not.
- **Thumbnail:** the first media item with an image — an image's presigned `read_url`, a video's presigned `thumbnail_url` (from `thumbnail_object_key`), else the author's avatar, else the web10 brand mark. Presigned fresh per request over the public MinIO host (the document-typing rule; crawlers fetch over HTTPS).
- **Tags:** `og:type`/`og:title`/`og:description`/`og:image`/`og:image:alt`/`og:url`/`og:site_name` + `twitter:card=summary_large_image` + the `twitter:*` mirror. `og:url` is the canonical permalink (`{SOCIAL_ORIGIN}/u/{username}/p/{post_id}`).
- **Edge:** nginx `location ~ ^/u/[^/]+/p/[^/]+$` with a case-insensitive User-Agent match on the standard crawler set → `proxy_pass` to the node; the default (browser) path is unchanged (`try_files … /index.html`). Browser-default: an unknown agent gets the working app, never a broken preview.

**The privacy floor (I3 / D41).** A post that is *not* publicly readable never leaks. The endpoint renders a **generic** web10 card — brand mark, `web10` site name, a neutral title/description — with **no** post text, **no** media URL, **no** author-specific data. "Readable by an authenticated member" is not "readable by anyone," and the preview respects that line. A ghost (nonexistent / tombstoned) `doc_id` → `404` (a deleted post does not preview).

**Rejects.** (1) **Server-side rendering of the app** — the node renders a *preview document* for crawlers, not the SPA; the browser keeps the client-rendered app. No SSR framework, no hydration, no API↔bundle build coupling. (2) **A dedicated preview host / a crawler-only domain** — the permalink must stay the shareable, in-app URL; the edge split keeps one canonical URL. (3) **Serving the preview for every request** (no UA split) — a logged-in user clicking their own post link would land on the preview page, not the app. (4) **Loosening the read to always show content** — that would leak followers-only / private posts to strangers via the preview; the public-readability gate is the whole point.

**Gates / open.** Group permalinks (`/groups/:id`) and profile permalinks (`/u/:username`) are natural follow-ups (same endpoint pattern; the group's face / the profile's avatar as the image). A static brand card for the app root is covered by static `index.html` tags. The crawler UA list is the standard set and is intentionally browser-default (an unmatched crawler degrades to "no card," never worse than today).

### D70 — Bug reports push to the node's admins as a DM from the `bugbot` user [decided]

**The decision.** A submitted bug report (`POST /bug_report`, public, already
durable in the `bug_reports` table) is **pushed to every node admin as a DM
from a `bugbot` user** — the same DM contract every user-to-user
conversation runs (a 2-member `dm-bugbot-{admin}` group, `posts` doc in it).
The node mints the bot's identity server-side: `bugbot` is a real node user
(lazy-provisioned, idempotent, random unguessable password, no contact), and
the report becomes a `posts` document authored by `bugbot` in the
deterministic DM group. No new table, no new endpoint, no push channel — the
report arrives in the admin's Messages app like any other DM, and the
`bug_reports` table stays the durable record (the DM is a pointer into it:
`report_id` + summary + screenshot count).

**Why.** The report pipeline existed end-to-end with a missing last mile:
submission (public, wired from web10-social + marketing-ui) and admin review
(`POST /admin/bug_reports[/{id}]`, token-gated) — but **no surface showed
the reports**, so "did anyone report a bug?" was a token ceremony or a
ClickHouse query. Push beats pull: the operator gets the report in the app
they already live in (web10-social Messages), on any device, with no login to
a console. The DM channel was validated as the right substrate by its own
architecture: DMs are plain CRUD (a group + a `posts` doc — `dms.ts`), and
WebRTC/P2P is only presence + the D69 nudge, so a server-side writer has
nothing to "be online" for. The API already mints JWTs with the node's own
private key (`/v3/login`), so acting as `bugbot` is in-protocol: the bot is a
user, the DM is a group post, and every write goes through the same
`insert_document` + group-attach path a human DM does (the D58 write gate
applies to it exactly as to anyone else).

**The shape.**
- **Provisioning:** `ensure_bugbot_user()` — idempotent; creates `bugbot`
  (random password, hashed; no phone/email) on first use. The username is
  reserved: a real user who signs up as `bugbot` gets the normal `EXISTS`
  (the bot is provisioned at the node level, not through `/v3/signup`).
- **Delivery:** on `submit_bug_report`, after the ClickHouse insert lands:
  for each `config.list_admins()` entry, ensure the `dm-bugbot-{admin}` group
  (both creator-embedded group_id shapes checked — the admin may have DM'd
  the bot first) and write one `posts` doc: the report summary (description,
  page, app version, device, browser, error, reporter username/email) +
  `report_id` + screenshot count. Screenshots stay in the table (too big for
  a DM body; the admin detail endpoint is the fetch path).
- **Best-effort, never blocking:** a delivery failure (any admin, any step)
  is logged and swallowed — the report is already durable, and a DM hiccup
  must never 500 the submitter's request. No admins configured → no delivery,
  no error (a fresh node has no one to tell yet).
- **Recipients:** the node's admin list (`config.admins` ∪ `DEFAULT_ADMINS`) —
  the same list `check_admin` gates on, so "who can review reports in the
  console" and "who gets the DM" can never drift.

**Rejects.** (1) **Email** — the node has zero email infra (recovery is
phone/Twilio, D61); adding an SMTP/Resend dependency to a self-hostable node
for one notification channel is more surface than the DM, which reuses the
protocol. Email can still be added later as a second channel without
touching this. (2) **A server push channel (WebSocket/SSE)** — D66/D69: no
fan-out infra, and the DM is already a durable, in-app, re-readable record.
(3) **A bot that writes through the HTTP endpoint with a minted token** —
same effect, one extra hop and a request-context the server already has;
the in-process service call is the same write with the same gates. (4)
**A `bug_reports` admin UI as the fix** — still pull; it stays a future
surface (the queue view), not the delivery mechanism.

**Gates / open.** The admin review queue UI (browse `bug_reports` in the
console, fetch screenshots) is a separate surface — this decision is the
delivery, not the review. Email as a second channel is open (needs a
provider decision). `bugbot`'s discover-group enrollment (from
`create_user`) is harmless noise on the board (it never posts there).

### D69 — Notifications: P2P nudge + CRUD re-read, app-owned, node stays stateless [decided]

**The decision.** Notifications are **derived events the social app owns** —
not a core protocol concept, not a node table, not a node endpoint. The push
model is the one the DMs already run: **CRUD is the source of truth, the P2P
data channel is the nudge.** A notification is "something happened that
targets me" (a reaction/comment on my post, a reply to my comment, a new DM,
a follow request, a group join). The app derives the *list* by reading the
writes it can already read (ref-counts for reactions/comments, the DM group,
the followers group's pending requests, group membership) and the *real-time
nudge* rides the existing P2P inbound bus (`onP2PInbound`, app-wide) — the
sender pushes a typed payload over the data channel, the recipient re-reads
from CRUD. Unread state is **app-owned** (a `notifications` service in the
user's own followers group, the D60 pattern — no platform table, no new
endpoint).

**Why.** The KB's original design (`notifications.md`) said "the API pushes
via WebSocket." That infra does not exist and D66 rejects it: the node has no
Redis, no pub/sub, and `api/rtc` is a PeerJS *signaling* server (it relays
handshakes, it does not fan out). Building a server push channel is a
bandwidth/infra surface we don't need at M0. The P2P nudge + CRUD re-read is
the honest, already-built model: it reaches users who are online + opted in
(the real-time cohort) instantly, and everyone else gets it on their next read
(CRUD is truth, so nothing is lost). It is exactly how DMs work, so there is
one real-time mental model, not two.

**The shape.**
- **Read side (source of truth):** the app computes notifications from reads
  it already has permission for. Reactions/comments on my posts = the
  server-side ref-count pattern (`readRefCounts`, already used by the feed's
  engagement knobs) minus what I've seen. New DMs = the DM group read minus a
  per-conversation last-read cursor. Follow requests = the followers group's
  pending requests (**needs a `getPendingRequests` read — currently unbuilt**).
  Group joins = membership diff. No new API endpoint; the generic CRUD +
  ref-count + `w.query()` (D63, for "replies to my comments") cover it.
- **Write side (the nudge):** the *actor's* app pushes a typed payload over
  P2P when it performs an action that targets someone (react → nudge the post
  author; comment → nudge the author; reply → nudge the comment author; send
  DM → nudge the recipient; request follow → nudge the follower owner). The
  payload is a nudge (`{type, from, ref_doc_id, ...}`) — the recipient
  re-reads from CRUD, it does not trust the payload's content. This is the
  same "payload is a nudge, CRUD is truth" contract as DMs.
- **Unread / history:** a `notifications` service in the user's followers
  group (D60: app concepts in app-named services + role grants, no platform
  table). Each notification is a doc `{type, from, ref_doc_id, read, created_at}`.
  The badge = unread count. Mark-read on screen open. This gives a durable
  history screen (`/notifications`) without a node table.
- **Always-on surface:** a notification store (the `p2p.ts` listener-set
  idiom — module singleton + subscriber set) holds the live unread count +
  recent items app-wide. A persistent badge lives in `Layout` (desktop
  sidebar + mobile top-header bell), and an app-wide banner (the `sessionAlert`
  precedent) surfaces "N new" without a dedicated screen. The bell →
  `/notifications` (deep-linkable, the URL-holds-state rule).

**Rejects.** (1) A server WebSocket/SSE push channel — D66 (no Redis, no
fan-out infra; the signaling server is not a push bus). (2) A node
`notifications` table or endpoint — D60 (app concepts stay app-owned; the
node stays universal + stateless w.r.t. app semantics). (3) Polling as the
primary model — wasteful; the P2P nudge is the fast path, CRUD re-read is the
fallback (polling only as a rare backstop, if ever). (4) Batching as a v1
requirement — "15 people liked your post" is a later refinement; v1 shows
one row per event.

**Gates / open.** The `getPendingRequests` read is the one missing primitive
(follow-request notifications are gated on it). "Replies to my comments"
needs `w.query()` (D63) or a client-side filter of the comment tree — the ref
filter matches `ref_value` only, not `parent_id`.

### D68 — HLS stream access tracks post access (the carrier-post check) [decided]

**The decision.** A reader may fetch the HLS manifest/segments of a media
doc if the reader is (1) the doc's author, (2) a member of a group the media
doc belongs to, **or (3) a reader of a doc that carries the media** — a doc
whose `media_refs` include the media doc's doc_id, in a group the reader can
read. Service-agnostic (D75): the node does not vet the carrier's
`collection_name` (for web10-social the carrier is a `posts` doc; the node
doesn't need to know that). The check lives in `can_view_doc` (the manifest
fetch's access re-check), so the 10-minute sig TTL re-runs it: a
removed/blocked follower loses the stream within one TTL.

**Why.** Operator: "if it isnt possible for people who should see hls
streams to see, should be possible." 3.67.0 shipped the feed player with the
gap declared: social media docs (confirmMediaUpload) are groupless, so a
follower's minted sig 403'd at the manifest fetch — only the author's own
transcoded posts streamed. The load-bearing fact: **the post read already
grants every post reader a presigned `read_url` for the raw MP4**
(`resolve_media_urls` mints it into the resolved media ref). The raw file is
strictly more data than the HLS renditions — so aligning HLS access with
post access leaks nothing new; it makes the stream consistent with access
already granted. The KB's own model says the same
(`minio-auth-bifurcated.md`: "You got the document (group membership
checked), the file URL is part of it") — for video, the post is the document.

**What it rejects.** Attaching media docs to their post's groups at post
time (option a): not retroactive (pre-existing posts' media stays 403 for
followers), needs maintenance (post update/delete desyncs the media doc's
groups), and is partial (a post's discover-group attach depends on the
author's role there). Also rejected: a separate media-read endpoint for the
client to re-resolve (an extra round trip for data the read already
carries).

**The bound.** The carrier-post lookup is scoped to the media doc's AUTHOR's
posts (a post can only carry its own author's media — resolution is
author-scoped), dedup-then-filter, `LIMIT 1`. Manifest fetches are
low-frequency (one per 10-min sig per viewer + rebuffer), so the cost is
negligible at v3 scale; if it ever matters, the `media_refs` reference is
the index to add.

### D67 — Remove v2 Mongo/FerretDB from the node [decided]

**The decision.** The node drops **Mongo + FerretDB** (and FerretDB's Postgres
backend). The v3 stack is fully ClickHouse; Mongo is v2-only. Delete the v2
Mongo code (`app/services/documentdb.py`, the Mongo functions in
`app/services/auth.py`, the v2 `/recovery_bot` endpoint, the v2 `email.py`),
carve out the no-Mongo helpers v3 still imports (`get_password_hash`,
`decode_token`, `check_admin`, `certify`), drop `pymongo` + the `DB_URL`/`DB`
settings, and remove the FerretDB/Mongo/Postgres services from the compose
files. The node becomes **ClickHouse + MinIO** (+ Redis if/when D66 lands).

**Why.** Operator: "definitely we should delete the ferretDB mongo, some of
this stuff has to go that is v2!" Verified: nothing in `app/v3/` touches Mongo.
The setup/config/admin surface is already ClickHouse (`post_setup` →
`ch.create_user`, `check_admin` → `config_svc.is_admin`). Mongo survives only
in the v2 auth flow, which v3 doesn't call (v3 login uses `ch.authenticate_user`,
not the Mongo one). Keeping FerretDB + Mongo + a Postgres-for-FerretDB in the
v3 node is three services doing nothing.

**Supersedes** D3 (DocumentDB/FerretDB as the open DB backend) for the v3 node
— D3 was the v2 call; v3 moved to ClickHouse, so FerretDB is now v2 cruft. D3
still describes the v2→v3 migration history.

**What it rejects.** Keeping FerretDB/Mongo/Postgres in the v3 node.

**Execution.** A separate branch/PR (a stack-shrink refactor, not tangled with
the rate limit). The detailed data-model doc updates land with the teardown.

### D66 — Node target: lean multi-container, not one-container; no Redis for now [decided]

**The decision.** The node target is a **lean multi-container compose fleet**,
not a single container. The `docker run … web10/node` one-container goal (plan
phase 3) is dropped as over-optimization. **Redis is not added now** — deferred
until the social real-time work (presence / DMs / notifications) that actually
needs it.

**Why.** Operator: "one container is total bullshit actually! librechat, all
these projects are multi container, it doesnt matter, one docker compose is
fine." Every serious self-hosted project (LibreChat, Nextcloud, Gitea,
Vaultwarden) ships a compose fleet; a one-container node is an over-optimization
that fights the real-world deployment model. With multi-container accepted,
adding a service is cheap (a compose line) — but cheap isn't the same as needed.
Redis's value here is real-time social (presence, pub/sub for DMs/notifications)
+ a global rate limit; rate limiting doesn't need it (D65's per-worker limit
suffices), and the social real-time work isn't next. Add Redis when that work
starts — the one-container-vs-sidecar call becomes moot (multi-container is
already accepted).

**What it rejects.** The one-container target as a hard requirement; adding
Redis now for rate limiting alone.

### D65 — Per-user rate limiting on `/v3/query` [decided]

**The decision.** `/v3/query` is rate-limited **per user**, keyed on the
**verified `user_key`** from the token (not IP, not the raw token). In-memory,
per-worker (the recovery idiom — a `_send_log` dict, a time-window, raises
`RATE_LIMIT` → 429). A user who exceeds the budget gets a 429 until the window
resets.

**Why.** Operator: "ok, rate limiting per user then." Abuse prevention: an API
(or any scripted client) can hammer `/v3/query` — origin gating doesn't stop it
(D64). Per-user means a user can't game the limit by spinning up multiple
tokens/apps (one `user_key` = one budget). Keying on the verified `user_key`
(not IP) follows D49/D64 — the node sits behind a proxy, so XFF is spoofable;
the verified token is the honest key. In-memory per-worker matches the recovery
rate limit and adds zero deployment; the per-worker weakness (N workers ≈ N×
the limit) is an accepted backstop tradeoff.

**What it rejects.** IP-based limiting (spoofable behind the proxy — D49);
per-token limiting (a user games it with multiple tokens); a Redis-backed global
limit *for now* (deferred — D66).

**Anon.** Anon has no verified `user_key` (the honest key), so anon is not
per-user-limited; a shared anon budget (or no anon limit) is a separate,
deferred concern.

<a id="d64--origin-based-approval-is-curation-not-a-security-boundary-decided"></a>

### D64 — Origin-based approval is curation, not app -> API authentication [decided]

**The decision.** A node-level origin gate (approving/denying which
websites/apps may call the node) is **curation, not app -> API authentication.** The
`Origin` header is client-controlled: a browser enforces it (a web page's JS
can't forge it — it's a forbidden header the browser sets), but a non-browser
client (curl, a backend, a mobile app) sets whatever it wants. So an origin gate
stops casual browser abuse and blesses sites for the store/UX, but a scripted
caller forges `Origin` freely.

**Why.** Operator, probing the model: "is that easy to spoof pretend they are
from website, change the html of the website that is approved?" → "yeah, so can
be abused since an api can abuse." At the app -> API boundary, authentication and permissions use the
**user's token + the user's app contract** — the user is the trust anchor who
judges the origin (the user-centric model). Origin tells you which *site* a
browser is on; it is not a proof of who's calling. This extends D49 (rejected
IP-based limiting — "the node can only honestly key on URL + verified token"):
origin is the honest key *in a browser*, but it's forgeable outside one, so it's
a curation signal, not a wall. (Controlling the approved domain — owning it, a
compromise, a lookalike, or an XSS — lets an attacker run under the real origin,
but that's a trust problem, not a protocol flaw, and forging the header is
easier still.)

**What it rejects.** Using app/origin approval as an abuse-prevention or
access-control gate. A "node allows this website to query" switch is fine for
curation (which sites are blessed), but it must not be relied on to stop a
determined caller. **Abuse prevention is rate limiting** (D65), not origin
gating.

<a id="d63--the-flexible-read-wquery--post-v3query--a-caller-writes-a-clickhouse-select-over-their-services-the-engine-is-the-boundary-decided"></a>

### D63 — The flexible read: the API authorizes app SQL before ClickHouse execution [decided]

**Current implementation, not replacement storage.** JSON/single-ref examples
retain their present API meaning; D116 and D118 are DECIDED. D117's measured
rejection retains queryable rows and document payload as the refinement. See the
[design map](../web10-v3/db/design-revolution.md).

**The decision.** An app writes a ClickHouse `SELECT` over its **service
names** (`posts`, `comments`, …); the node compiles it through the safe-query
engine and runs it. Read-only by construction — the engine rejects anything
but a single `SELECT`, raw node tables, and table functions *before* anything
executes. Each service name is rewritten to an API-built **access-filtered CTE**
(group-filtered + block/sharing/hidden), so self-joins, aggregations,
subqueries, and caller CTEs all work, and none can leak past the caller's
groups.

**Why.** v2 let an app run any Mongo query inside a user's collection — the
API restricted MongoDB reads to that authorized collection. v3 has one shared
ClickHouse table and group-based authorization; fixed group/ref reads didn't reach "do
anything." The engine restores v2's query power (flexible filters, cross-
service self-joins, aggregations). At the API -> ClickHouse boundary, the API
restricts query *inputs* (the CTEs the caller reads), not merely
the *output* — the raw tables are simply unreachable.

**The query language: a SQL subset, not a DSL, not raw passthrough.** A DSL
caps the power; raw passthrough is unsafe (the caller drops the group filter).
The rewriter enforces API -> ClickHouse authorization (raw tables are
unreachable), so the parser only has to be complete about *table references*,
not about every SQL construct. sqlglot (ClickHouse dialect) parses + validates;
the round-trip re-parse is the backstop.

**The ClickHouse 24.8 CTE-inlining fix (the load-bearing detail).** The
access-filtered CTE's block/sharing/hidden filters are `NOT IN` / tuple-`NOT IN`
subqueries, **not** `LEFT ANTI JOIN`. A ClickHouse 24.8 bug breaks CTE inlining
when the CTE body combines a `JOIN` with a `LEFT ANTI JOIN` — the CTE's output
columns become unresolvable (`UNKNOWN_IDENTIFIER`), so *any* query over the
service 400s. That bug also broke `read_docs_by_ref` (3.52.0) and
`read_ref_counts_by_ref` (3.56.0) on a real node. The `NOT IN` forms are the
anti-join `ON` clauses, transposed — semantically identical (verified live)
and they inline cleanly.

**What it rejects.** A JSON DSL (caps the power); raw SQL passthrough (unsafe);
a CTE that wraps the *output* and filters it (a membrane, not a wall — an
aggregation inside the parens bakes everyone's data in before the filter runs).

**Bounds.** An unbounded query gets `LIMIT 1000` appended (a caller `LIMIT` is
honored); `max_execution_time = 10`. The access-filtered CTE restricts returned
content to readable groups. It does not promise physical scan pruning or an
arbitrary-query performance bound (D120, PRINCIPLE).

**Anon + contract.** Anon-capable (D41 — a missing token reads the public
board). The app-contract gate: the query may only touch services the contract
grants `readAll` on (`query_services()` checks before any group work). D42
holds: an explicit group the reader can't read is a 403, not an empty result.

Spec'd in `knowledge-base/web10-v3/query-engine.md` (the discussion) +
`safe-query.md` (API -> ClickHouse authorization and its verification).

### D62 — Engagement (comments/reactions) defaults to discover; the UI can pick groups; private accounts deferred [decided]
Operator, 02.09.2026 — after the "can't comment/like my own post and have it persist" report: "comments being on discover is legit no problem, and reactions unless a private group setting! so not a big deal!" + "put a readme that to do private insta account type stuff, some thought has to go into that. but we arent implementing private yet, i.e. private accounts." + "we have a groups tab, so maybe it does apply, if you make a comment, well the comment can let you say what groups you want in the social ui you decide what groups the comment is going to! so if in a group and commenting can say discover + the group!"

**Decided** — (1) **A comment/reaction is a document in the engager's own service** (`comments` / `reactions`), authored by the person who engaged, pointing at its target post via `ref_value` (the post's `doc_id`). **Authorship ≠ visibility**: the doc lives in the engager's data (whose it is); the group decides who can see it. That split is the model — no contradiction between "the post lives in the author's group" and "the comment lives in the commenter's service." (2) **Default group is discover** (`web10.app/groups/web10/discover`) — the universal public board. Every user is a member (auto-enroll) so the engager can always write there; it's `anyone`-readable so the public surface sees it. Correct for public posts, and the default. (3) **The group-picker is a feature** — the comment/reaction UI lets the user choose which groups to attach it to (same picker as the post composer); in a community the default is `discover` + the community group. (4) **Private accounts are deferred** — Instagram-style private accounts (posts + engagement not on the public board) are not implemented and need a design pass (the per-account "private" setting that changes the default group). Not a blocker: public accounts work with the discover default.

**The concrete bug (separate from the design):** the client never sends `ref_value` to the server — `createComment`/`createReaction` set `doc.ref_value` *after* the create (client-side only), the SDK's `create` has no `ref_value` param, so the server stores `""` and the `ref_value === post_id` read filter never matches. That is why engagement "doesn't persist." Fix: the SDK's `create` accepts a `ref_value`; the client passes `ref_value = post._id`.

**Rejected:** co-locating engagement in the post's own groups as the *default* (a public post sits in 2 groups → the engager needs write access to both, and the follower role grants only `readAll` on `posts`, not `create` on comments; discover is the one group everyone can always write to); a universal engagement store with a join-and-filter read (a privacy leak for private posts, and the feed reads followers-minus-discover so it wouldn't see discover-hosted engagement).

Full model: `knowledge-base/web10-social-v3/engagement.md`.

### D61 — Contact-anchored auth: phone OR email is the account anchor; node-config-gated (D10); one contact → many accounts; sign-in and password-change are the same flow [decided]
Operator, 02.09.2026 — "we need to make phone numbers mandatory to register, everyone has to be very legit i feel like. only 63 accts on web10 have phone number" → "we need phone number easy sign in with just enter your phone number, then enter a code you were texted, and pick one of the users assigned to your phone, one of the usernames, like mad easy!" → "but then once signed in change password with phone code as well!" → "can we do the same thing with email? phone is pretty personal for alot of people. like a phone OR email system, dont need to be so privatey like this. and the verification steps too." → "for this node we should require phone OR email! if we need to change the auth ui, to make it intuitive to do phone OR email! and we NEED to do verification for it!"

**Decided** — the account is anchored on a **contact** (a phone number OR an email), verified by a 6-digit code. The contact is the front door: **enter contact → code → pick an account on that contact (or create a new username) → signed in.** Sign-up and sign-in are the **same flow** — the "pick one of the users" step handles both (pick an existing account = sign in; type a new username = create it, carrying the verified contact). A contact can carry **many usernames** (the operator's "pick one of the users assigned to your phone"). **Password change is the same flow with a new password** — verify the contact, set a new password, done (no old password required). The requirement is **node policy, not hardcode (D10)**: a `require_contact` node-config flag; web10.app turns it on (new accounts must carry a verified contact), a small self-hosted node can leave it off. The node stays **readable-by-design** (thesis) — the contact is PII the node holds under terms, not a cryptographic secret; "not so privatey" is the point.

**The three endpoints** (unauthenticated — the contact + code are the credential; the 3.47.0 UI already calls them, they were never built — the changelog's "the API is 3.37.0" was wrong, that was node ads):
- `POST /v3/recovery/request` `{contact}` → send a 6-digit code (Twilio Verify: `channel=sms` for a phone, `channel=email` for an email — **one provider for both**).
- `POST /v3/recovery/verify` `{contact, code}` → check the code, return `{accounts:[{username,email}], verify_token}`. `verify_token` is a short-lived (5-min) signed JWT `{contact, kind, purpose:"recovery", exp}` — the proof the code was right, so `complete` can't be called without it.
- `POST /v3/recovery/complete` `{verify_token, username, new_password?}` → validate `verify_token`, confirm the picked account actually carries the contact (defense in depth), create the account if new (carrying the verified contact; a random password when none is set, so the contact is the credential), optionally set the new password, mark the contact verified, mint the login JWT.

**Why:** the operator wants "everyone legit" — a verified contact is the strongest single signal of a real, reachable, accountable human, which is exactly the thesis ("a real party you can sue"). Phone is the stronger legitimacy anchor (a SIM is tied to a person); email is the reach/privacy/cost default (the operator's "phone is pretty personal"). Phone OR email, node-config-gated, handles both without a global hardcode (D10). Unifying sign-in + sign-up + password-change into one contact flow is the "mad easy" the operator asked for — there is no separate "signup" vs "login," just "which account am I on this contact?"

**Rejected:** phone-only (invasive, not universal, costs per SMS, SIM-swap attack vector — the operator's "phone is pretty personal"); email-only (the easiest contact to mass-fake, so the weakest anti-abuse signal); a global hardcoded phone requirement (D10 — node policy, not hardcode); re-checking the raw code in `complete` (depends on Twilio's re-check behavior; the server-side `verify_token` is the robust gate); a separate signup endpoint as the front door (the contact flow subsumes it).

**What stays:** username+password login (the fallback for the ~520 existing accounts with no contact — they keep working and are prompted to add a contact; reversible); the `users` table (phone/phone_verified/email/email_verified — no schema change); the D42 consent popup (the contact flow mints the same JWT the popup flow does). **Age assurance is a separate, layerable gate** (the 2024–2026 legal wave is age verification, not phone-required; neither phone nor email proves age) — designed to bolt on per region without rearchitecting the contact model.

Full model: `knowledge-base/web10-v3/auth/auth.md` (the contact-anchored flow section). Decision D10 (node policy) is the governing posture; this is its implementation for the contact/legitimacy gate.

---

### D60 — The protocol stays universal: no app-specific tables/endpoints in the platform; app concepts live in app-named services + role grants [decided]
Operator, 31.08.2026 — after the D58 Stage 0 identity work: "what hurts me is what if another app wants to define identity differently, we are locking it in to a name a description, a banner photo or whatever we are doing. it is very web10 social contexted is my point, we are making a universal role maker for the web" and "the marketing page is promoting web10 social as the frontier web10 killer app, but this is the new internet needs to be flexible not bespoke functions on the api to the social app, like this identity function that was added." On the session oracle: "is verify session even accurate function name? … keeping it generic to make any app robust / healthy! should be good enough to use in the demo apps."

**Decided** — the platform API (web10) exposes only **universal** primitives: services (documents), the per-service role model, principal classes, the read/write/management gates, groups (contract + members), the app contract, media, the app store, and the power-mean ranked read. It does **not** expose app-specific concepts. Two D58-era leaks are reversed:

1. **The group identity is a service, not a table.** The group's "face" (name, description, banner, avatar, website, tags) is **documents in an app-named service** (e.g. `web10-social-group-identity`), read/written through the **normal CRUD** path — exactly like `posts`. **Publicness is a role grant**: the group grants `anyone` `readAll` on that service → the face is public (no special read path). **Higher-role write is the per-service map**: `page-curator`/`owner` get `create` on it, `member` doesn't. The bespoke `group_identity` table, `POST /v3/groups/identity`, `can_manage_identity`, and the `get/upsert_group_identity` functions are **deleted**. The directory/detail endpoints stay **generic** (name falls back to the slug; the app renders the face from its own service). Any app can define its own `*-identity` / `*-profile` / `*-config` service with whatever schema + access level it wants.
2. **The session oracle is `verifyAccess`, generic.** `POST /v3/session/verify` (SDK `verifySession` → `verifyAccess`) checks only **universal** legs: `token` (valid/expired/invalid/missing), `user` (exists/not_found), `contract` (granted/partial/missing for the app origin). The **followers-group check is stripped** — "followers group" is a web10-social concept, not a platform one; a generic oracle shouldn't know about it (a messaging/notes app has no followers group). The social app does its own followers-group check + heal **client-side** (in its SessionGuard) — it's the one that knows what the followers group is. The oracle stays the platform's "is my access healthy?" primitive, useful to every app (the demos included).

**Why:** web10 is "the new internet" — a universal protocol with a universal role/service model. web10-social is the *frontier app* built on it, not the protocol itself. The moment the platform API grows a table/endpoint/function that only makes sense for one app (a "banner," a "followers group"), it stops being universal — another app that defines identity differently (or has no followers concept) can't use the platform without the platform knowing its specifics. The per-service role model is the universal mechanism that already does both jobs: it lets any app define any service with any access level (public via the `anyone` grant, gated-higher via a specific role). The identity and the followers-group heal both fit that mechanism with **zero** bespoke platform surface.

**Rejected:** a dedicated `group_identity` table + `POST /v3/groups/identity` endpoint (a social-app schema + endpoint inside the universal API); `can_manage_identity` (a bespoke gate for one app's concept — the per-service role check already does the job); the followers-group check in the session oracle (a social concept inside a generic primitive); the platform directory/detail rendering the social face (would make the platform know the social service — the leak in reverse).

**What stays (all generic):** the per-service role maps, the principal classes (`anyone`/`authenticated`/`member`), the effective-role union, the read/write/management gates, the role-shape backfill, the group contract + members tables (group *structure* is node infrastructure), and the power-mean ranked read (a generic utility — any app supplies its own config; it is not social-specific). Group *structure* = tables (contract/members); group *content* = documents (user-owned, portable via multi-table porting). The group is **not** a document — portability is a porting-layer concern, not a storage-model one.

Full model: `knowledge-base/web10-v3/groups/access.md` (the per-service model) + `identity.md` (the face is a service, not a table). The session-oracle genericity (`verifyAccess`) is part of this decision.

---

### D59 — Content moderation: sensitive-language detection + discover suppression, built on the existing group-hide mechanism [decided]
Operator, 30.08.2026 — "i think we need some kind of sensitive language
detection, i.e. n word, all kinds of really just not okay profanity, and then
have a setting on the web10 node to make those users undiscoverable" — then,
on the mechanism: "what is cool is this is built into groups! so the user
could be assigned a role that makes their posts hidden from discover" — then,
simplifying: "but discover is its own group, so we dont need this suppress
shit … each group has a hide permission right?" and "i would prefer to auto
down posts for profanity if enabled. then also i would like if a user is
violating, that they come up as suggested to take off from discover."

**Decided** — (1) **Detection is a whole-word, case-insensitive blocklist**
in `node_config.sensitive_words` (a JSON array, operator-curated in the Node
Config UI). It ships with a default of ~50 slurs (hate speech only — not
general profanity; the operator opts into stricter). No ML classifier, no
regex — transparent and auditable. (2) **The auto-down reuses the existing
`group_hidden_docs` mechanism** — a post attached to the discover group whose
text trips the blocklist is hidden from the board via the same
`hide_doc_from_group` call a human moderator uses. No new read-path change,
no new role, no new column on `group_members`. The board read already
anti-joins `group_hidden_docs`; the hide just adds a row. (3) **User-level
suppression is `node_config.auto_hide_users`** — a JSON array of usernames.
Once the operator confirms a user in the review queue, their *future* posts
are always auto-hidden (no blocklist match needed). Removing the username
stops future auto-hides. This is a node-level curation list, not a user
penalty. (4) **The review queue is a human-in-the-loop surface** — a
`moderation_flags` table (append-only audit log) feeds a "suggested to hide
from discover" list in the Node Config panel. The operator decides; the
machine only flags. No auto-suppression of a user from a single post (that
would be a shadow ban — the thesis says "no shadow ban, 100% delivery by
architecture"). (5) **D41 holds** — suppression is board *curation*, not
*secrecy*. A suppressed user's data is intact, their profile resolves by
username, and their followers still see their posts in the followers group.
The hide is scoped to the discover group only (I3: the read anti-join is
per-group, so a post hidden from discover is still readable in the followers
group). (6) **Three node settings** — `sensitive_words` (the list),
`auto_moderate` (on = matching posts auto-hidden; off = flagged only),
`moderation_enabled` (master switch). All in `node_config`, no DDL (the
config is a JSON blob).

**Why:** the operator's instinct — "this is built into groups" — was the
right one. The discover board is a group, and groups already have a
role-gated hide mechanism (`group_hidden_docs` + `hideAll`/node-admin). The
moderation feature is a *detection layer on top of that existing mechanism*,
not a new suppression system. The first draft invented a `suppressed` role +
a `hidden_from_discover` column; the operator correctly pointed out that the
group's existing hide permission does the job. Reusing it keeps the read path
unchanged and the feature small.

**Rejected:** a `suppressed` role in the discover group (roles grant
*permissions*; suppression is a content-filter concern — a semantic stretch);
a `hidden_from_discover` column on `group_members` (a new column for what the
existing `group_hidden_docs` table already does); an ML/LLM classifier (v4 —
the blocklist is transparent and operator-curated); auto-suppressing a user
from one post (a shadow ban — the operator always decides user-level
suppression); scanning profile name/bio on the post path (v0 is post-text
only; a bio/name match is a flag, not an auto-hide); retroactive scanning when
the blocklist changes (forward-only; a one-time admin command is a v1
consideration).

Full model: `knowledge-base/web10-v3/social/content-moderation.md`. Default
list: `knowledge-base/web10-v3/social/sensitive-words-default.md`.

**Pinned-ad clarification (07.11.2026):** the operator chose **Honor group hides**:
"A hidden attachment cannot authorize pinned-ad delivery. Another current,
readable, unhidden group attachment can still authorize it." This applies to
same-group and cross-group carriers. Never combine membership in a hidden group
with an unhidden attachment in an unreadable group. Newer unhide restores that
attachment; an unrelated hide does not suppress a visible alternative. This
extends the group-scoped curation rule to pinned enrichment without making hidden
content globally secret or changing direct-by-ID/node-inventory behavior. Target
contract: `web10-v3/social/ads-dissemination.md`; implementation remains a separate
bounded repair after policy/evidence review.

### D59a — Node-level ban (`banned_users`) + retroactive user-hide [decided]
Operator, 28.09.2026 — "the social app i tried to hide the posts from the user,
but the posts were still visible" + "no ability to ban, just to hide from
discover" + "node level ban needs a kb entry, like if user banned, the web10
query engine just filters out banned user created stuff that simple" + "hiding
for a whole user … it is currently only per post, needs work too on the backend
to let hide all happen for a user".

**Decided** — (1) **The user-hide is retroactive.** `POST /v3/moderation/auto-hide`
with `hide=true` no longer only governs *future* posts: it also sweeps the
user's **existing** discover-board docs and hides each from the board (the
existing `group_hidden_docs` mechanism); `hide=false` restores them. The sweep
is **service-agnostic** (D60 — no `posts` hardcode): a hide is "take this user
off the board", so every doc they have on the discover board is swept, whatever
service it lives in. The write-path hook still covers future posts. This fixes
"I hid the user but their posts are still visible" — the hide now takes effect
immediately, not on the user's next post. (2) **A node-level ban is
`node_config.banned_users`** — a JSON array of usernames (the same shape as
`auto_hide_users`), admin-only (`POST /v3/moderation/ban`). A banned user's
content is **filtered out of every read path**: the board read
(`_board_base_sql`) and the query engine (`_boundary_cte_sql`) both carry an
`author_key NOT IN (banned_users)` predicate, so a banned user's docs do not
surface in any read (discover, feed, profile, the D73 query engine) — for any
service, not just social. The ban is **generic** (D60 — a node-owner feature,
not scoped to social): a node operator banning a spammer's content is
app-agnostic. The ban is node-level (a node_config list, not a user property —
it does not follow the user across nodes) and reversible (remove the username
and their content returns). (3) **The ban is stronger than the hide.** A hide
(`auto_hide_users`) is *board curation* — it suppresses the user's docs from
the discover board only (their profile, followers' feed, and other groups are
intact — D41/I3 hold). A ban reaches the whole read path. A banned user is also
off the board (the ban subsumes the hide for board visibility), but the ban's
reach is broader. (4) **The Hidden Posts list returns to the UI** — the
Moderation tab lists the discover group's `group_hidden_docs`
(`POST /v3/groups/hidden`) with a per-post Unhide, restoring the surface the
authenticator's retired Board Moderation card had.

**Why:** the operator's mental model — "if user banned, the query engine just
filters out banned user created stuff" — is the right one and it's the smallest
correct mechanism: a node_config list + a read-path predicate, no new table, no
new role, no DDL. Both the ban and the retroactive sweep are **generic** (D60):
the ban filters on `author_key` in the universal read path (any service, any
app), and the sweep hides every doc the user has on the discover board (no
`posts` hardcode — "take this user off the board" is service-agnostic). The
sweep reuses the same `group_hidden_docs` mechanism the write-path hook already
uses, so "hide a user" and "hide a post" are the same primitive at two
granularities.

**Rejected:** a `banned` column on a `users` table (a user property — the ban is
a node-operator decision, node-local, like `auto_hide_users`); blocking a
banned user's *login* (the operator's model is a read-path filter — the content
isn't served — not an account lockout; a login block is a different, stronger
mechanism and not what was asked); reusing `auto_hide_users` and relabeling it
"Ban" (it's board-curation only — it doesn't filter the profile/followers'
feed, so it's not a real ban); scoping the sweep to `collection_name = 'posts'`
(a D60 leak — the node learning "a post is a social doc"; the sweep is
service-agnostic because a hide is "off the board", not "off the posts board").

Full model: `knowledge-base/web10-v3/social/content-moderation.md` ("The Ban" +
"The 'hide a user' behavior (retroactive)").

---

### D58 — Group access model: per-service role maps + principal classes (`anyone` / `authenticated` / `member`) [decided]

Operator, 30.08.2026 — out of the "make groups look like a Facebook group"
discussion (group profile photo, name, about, admin-managed). Chasing that
feature exposed that the group permission model underneath was a fiction:
the roles the KB described were not the roles the code enforced. The
operator's driving calls: "reads are always role gated"; "anon is a shit
unclear word … use a word which is exactly like it means"; "we should have
unauthorized-user, authenticated-user, and all … let people even set
permissions for people signed in or not"; "i want to bring aws level
control to the user"; and, on versioning, "lets keep it v3, v3 hasnt even
gone to prod yet … silly to release v4."

**The problem the decision solves:**

The KB described a group permission model the code never built. Five
specific gaps, found by reading the enforcement, not the docs:

1. **The `services` array on roles is decorative.** A role is
   `{name, services: [], permissions: []}` — a flat permission list applied
   to a list of services. But no enforcement path reads `services`. The only
   real role check (`_require_group_permission`) does
   `permission in role.permissions` — flat, no service scoping — and it only
   gates group-management ops. Document CRUD is gated by the **app
   contract**, not group roles. So "service-scoped roles" (the KB's load-
   bearing phrase) does not exist.
2. **`anon` is a misnomer.** It means "no token," but the grant it carries
   (the discover board's `anon` member row) actually applies to *any*
   non-member, signed in or not. A logged-in stranger is not anon, yet they
   would hold the "anon" role. The name describes the old mechanism, not the
   principal.
3. **Reads are membership-only, not role-gated.** A reader either is a
   member (sees the group's docs) or isn't (sees nothing). That can't
   express "signed-in users can read, signed-out can't," or any non-member
   partial access.
4. **The attach hole.** `create_document` checks the app contract, then
   `attach_doc_to_groups` — which validates **nothing**. Any signed-in user
   with an app contract can attach their doc to a group they're not in, and
   that group's members read it. The write side has no membership/role gate.
5. **The KB contradicts itself.** `overview.md` says "one role per member";
   `identity.md` says "a user can hold different roles for different
   services in the same group." The code is one-role-per-member (a single
   `role` column in `group_members`). `identity.md` is the outlier.

**The decision (eight parts):**

**1. Roles are per-service permission maps.** Replace
`{name, services: [], permissions: []}` with
`{name, permissions: {service: [ops]}}`. The `services` array is retired —
it was never enforced. This is the **same shape the app contract already
uses** (`permissions: {service: [ops]}`), so there is one permission language
across both contract types: the app contract says *this app* may do *these
ops* on *these services*; a group role says *this principal* may do *these
ops* on *these services*.

```
{ "name": "page-curator",
  "permissions": { "group-identity-service": ["readAll", "create", "updateOwn", "deleteOwn"] } }

{ "name": "owner",
  "permissions": {
    "*":     ["readAll", "create", "updateOwn", "updateAll", "deleteOwn", "deleteAll", "hideAll"],
    "group": ["manageRoles", "assignRoles", "revokeRoles", "deleteGroup"]
  } }
```

`'*'` is the wildcard over document services; `'group'` is the reserved key
for management ops on the group itself (part 8).

**2. One role per person.** This is already the implementation (`group_
members` has a single `role` column, upserted per (group, member)). The
per-service map makes a single role **fully expressive** — any
(principal, service, permission) matrix fits in one role's map — so the
"multiple roles per user" escape hatch is unnecessary. `identity.md`'s
"multiple roles per user" is retired; `overview.md`'s "one role per member"
was already right.

**3. Three nested principal classes: `anyone` / `authenticated` / `member`.**
Retire `anon`.

| class | who it is | nesting |
|---|---|---|
| `anyone` | every request, signed in or not | broadest |
| `authenticated` | valid token, any web10 user, member or not | ⊂ anyone |
| `member` | has a member row in this group | ⊂ authenticated |

Not `all` (collides with the `*` / all-services wildcard). Not
`unauthorized-user` (in HTTP/security that means *authenticated-but-
denied*, the opposite of the intent). `authenticated` is the model key; the
UI renders it "Signed-in users."

**4. Union semantics.** A principal's effective permissions in a group = the
**union** of the permission maps of every class they belong to:

- signed-out visitor → the `anyone` grant
- signed-in stranger → `anyone` ∪ `authenticated`
- member → `anyone` ∪ `authenticated` ∪ their member role

The nesting enforces a sane invariant for free: a member always sees *at
least* what a signed-in stranger sees. You cannot make a member see less
than a bystander — that's incoherent, and the model won't let you express it.

**5. Principal classes are reserved keys in `group_members`.** No new table.
`group_members` already stores `(group_id, member_key, role)` — and it
already stores a non-human principal (`anon`) for the discover board. Rename
that reserved key `anon` → `anyone` (one row, one group) and add
`authenticated` as a second reserved key. A "public group" is literally a
`group_members` row: `(G, 'anyone', 'reader')`. Same machinery, honest names.

**6. Reads are role-gated for content; identity stays public.** Content
(posts / comments / media docs) is read-gated by the effective role's
per-service `readAll` — this replaces the membership-only read check.
**Identity** (the `group_identity` table: name, banner, description,
website, tags) stays **public to everyone** — it is the group's face, and the
Facebook-shaped front door depends on a non-member seeing the cover, the
name, and the about. The D53 directory stays a public metadata list.
Metadata public, content role-gated.

**7. Public / private = a role grant to `anyone` / `authenticated`.** No new
flag.

- **fully public** → `readAll` on `anyone`
- **signed-in only** → on `authenticated` (members inherit — they're
  authenticated; signed-out can't get in)
- **private** → only on member roles

Join policy stays **orthogonal** — it controls how a *human* becomes a
*member* (open = instant, request = pending, invite_only = owner adds). How
you get in vs. what a bystander can see are different doors.

**8. Management ops live under the reserved `'group'` service key.** Group-
management ops (`manageRoles`, `assignRoles`, `revokeRoles`, `deleteGroup`,
the join/member ops, `hideAll` moderation) act on the group itself, not on a
document service. In the per-service map they sit under `'group'`. The
existing flat management check becomes a per-service check on that key.

**Why (the reasoning):**

- **AWS-level control, one mechanism.** Per-service maps + principal classes
  = principal → permission per resource, the IAM shape. One gate (the
  effective role) answers every access question — read, write, manage. No
  more three half-mechanisms (app contract + membership boolean + flat role
  check) that the KB pretended were one.
- **Consistency.** The app contract already uses the per-service map. Group
  roles now use the same shape. One permission language, two trust layers
  (app trust × person trust).
- **ClickHouse makes it cheap.** The role check never touches the big
  `documents` table. It runs on the small metadata tables
  (`group_members` + `group_contracts.roles`) → computes the `group_ids`
  list the reader's effective role clears, **per service** → the columnar
  scan runs exactly as it does today, just with a different input list.
  Fine-grained control lives in the relational layer (an index lookup); the
  scan stays a scan.
- **It reuses an existing precedent.** The discover board already works this
  way — `anon` is a literal member row with a read role. D58 generalizes
  that from one hardcoded board to a first-class concept and gives it honest
  names.
- **It closes the attach hole for free.** "Create in service S attached to
  group G requires your role in G to grant that op on S" — the same check
  that gates everything else.

**What it rejects:**

- The `{services: [], permissions: []}` shape (the `services` array was
  decorative / unenforced).
- The `anon` term (a misnomer — "no token," but the grant applied to any
  non-member).
- `all` as a principal name (collides with the `*` / all-services wildcard).
- Membership-only read gating (too coarse — can't express signed-in-only or
  non-member partial access).
- Multiple roles per user (the per-service map makes one role fully
  expressive; the code was already one-role-per-person).
- A v4 / MAJOR version bump (operator: v3 is pre-prod, a month in
  development; a breaking protocol change stays on the 3.x line).

**Migration / backfill (one-time, at implementation):**

- **Role shape:** fan the old flat `permissions` out across the old
  `services` list (`['*']` → the `'*'` key). One-shot over
  `group_contracts`.
- **`anon` → `anyone`:** rename the reserved `member_key` (the discover
  board's row).
- **Visibility default is conservative:** no existing group besides the
  discover group becomes `anyone`-readable; owners opt in. No silent access
  expansion.

**Open items (recommendations, not yet locked):**

- **Per-service publicness in v1, or all-or-nothing.** Recommendation:
  **all-or-nothing** in v1 — the `anyone` role grants `readAll` on
  `posts` + `comments`, or nothing. The map shape carries per-service from
  day one; the UI toggle stays one switch until someone actually wants
  "public posts, private comments."
- **The identity write path** (the original goal that started this) lands
  *on* this model: a role grant on `group-identity-service`, enforced by the
  same per-service check. See `groups/identity.md`.

**Version:** stays **v3** (3.x). Operator call — v3 has not shipped.

For the canonical model reference, see `knowledge-base/web10-v3/
groups/access.md`.

**Amendment (3.149.0, 23.09.2026) — a user's profile is public by default.**
Point 7 (public = `readAll` on `anyone`) already defined the *mechanism*; this
amendment fixes the *default* for the one group that had never adopted it: the
**followers group** (a user's profile face lives in it). The followers group's
role set granted `owner` → `*` + `member` → `posts: readAll` but **no `anyone`
grant**, so a profile was readable only by the owner + followers — a stranger
(or anon) saw a fallback initial, not the pfp (the Followers/Following tabs +
"someone else's profile" rendered faceless). The fix is **client-side (D60 — no
node surface)**: the social app expresses publicness through the node's generic
role-grant primitive — `FOLLOWER_ROLES` gains a `reader` role (`profile:
readAll`, scoped to the face, not `posts`), `ensureFollowers` creates the group
with an `anyone` → `reader` row (and heals a pre-existing private group on
mount), and `setProfilePublic` toggles the row. Public *community* groups were
never affected — they already add the `anyone` → `reader` row for the
`web10-social-group-identity` face. **Open (deferred, D62):** the private half
needs a persisted `visibility` preference so the mount-heal doesn't re-publicize
an opted-private profile; until then the heal is a one-way ratchet to public
(correct for the "public unless made private" default).

### D57 — Two-layer ad model: creator ads (D55) + node-level ads; the payment model is scoped to what the node can enforce [decided]

Operator, 30.08.2026 — after the ads lane completed (3.30.0), the business
question: "why wouldnt creator just link their patreon?" and "with the ads,
how does web10 get a cut into the ad revenue / enforce that, not totally
sure." Then: "web10 could also charge more than $199/mo. how does mongodb
make money?" Then: "the node owner has to have ads on it too! so they get
ad rev off all 500k users, so not just the influencers are doing ads, the
node owner is doing ads too." Then: "what kinds of ads? google ads? or
what? i am talking about what is feasible simple." Then: "but then there
needs to be built into the .read function natively the ads of the node,
maybe on the discover group." Then the unlock: "there are posts, and then
the ads get joined to the posts, should users posts with none as the ad get
sponsored ads put on them? so put ads on users posts that arent
monetizing, some percentage of the time." Then, on the payment split:
"great, so we are doing patreon because we can, + ads too! the node
operator should get a cut of the patreons as well." Then, the final
split: "3% goes to stripe, 10% keeps the node running, 10% keeps web10
secure, 77% goes to the creator." Then, the v3/v4 split: "should we even
do patreon? maybe we should do ONLY ads, makes migration simpler, patreon
could be v4 web10 stuff, move to the v4 knowledge base. then it is much
simpler to migrate nodes." Then, the Stripe lock-in: "my issue is i dont
think stripe connect would even necessarily make it easy to switch nodes
like that." Then, the final call: "we cut out all the stripe shit which is
hard setup, repels people, people could do their affiliate shit just
straight out the gate without the patreon stuff it will allow us to really
focus on making this an effective ads platform, which is really what we
are trying to compete with, the youtubes, etc, people could link their
patreons. people trust patreon also."

**The problem the decision solves:**

The business plan's revenue model has a load-bearing assumption that was
never stress-tested: the 3% rails revenue assumes the creator's money flows
through web10's Stripe Connect. But a creator with a working Patreon/Stripe/
Shopify setup has every incentive to route around it. The ad revenue line is
worse — the `offer.link` is a raw URL; web10 can't intercept an affiliate
link, can't force a sponsor to pay through the node, and can't verify a
conversion. The 3% on ads was aspirational, not enforced.

Separately, the node operator had no revenue model of their own. They host
creators for free (the software is free) and collect a $199/mo fee. A node
with 500k users is a media property with no mechanism to monetize that
audience. The operator is a customer, not a revenue-sharing partner.

**The decision (three parts):**

**1. Two ad layers, clearly separated.**

- **Layer 1: creator ads (D55, already built).** The creator pins an ad to
  their post. The `offer.link` is the creator's own affiliate/sponsor link.
  web10 does NOT process the payment, does NOT get a cut, and does NOT try
  to enforce it. The creator keeps 100% of the ad revenue. web10's value
  here is **delivery** (100% of followers see the ad), not payment
  processing. This is the existing D55 model, unchanged.

- **Layer 2: node-level ads (new, this decision).** The node operator sells
  ad inventory across the whole node. A node ad is a `posts` doc on the
  discover group, tagged `ad` + `node_ad`, authored by the node operator.
  The read attaches active node ads to posts at the operator's configured
  **percentage** (default 10%). The attachment is **read-time** — the
  creator's `ad_mode` column is never modified; the read simply enriches
  the response. The node ad is a **third join**: the response carries both
  `doc.ad` (the creator's pinned ad, if `ad_mode = 'pinned'`) AND
  `doc.node_ad` (the node's ad, if selected by the percentage). A post can
  have both — the creator's monetization is never suppressed by the node's.
  The operator sells this inventory to advertisers directly
  (off-platform, like a small publication sells ad space). web10's cut is
  the **10% platform fee on membership/tip revenue** (D57), NOT a direct
  cut of the ad revenue.

**Why read-time attachment, not a separate ad post:**

The first draft interleaved node ads as separate posts in the feed (like a
sponsored slot every Nth position). The operator rejected it: "there are
posts, and then the ads get joined to the posts, should users posts with
none as the ad get sponsored ads put on them?" He was right. The existing
`ad_preference` mechanism already joins an ad to a post (the pinned ad
serves inline via `doc.ad`). The node ad uses the same mechanism — the read
sees the doc, checks the node ad percentage, and if selected, attaches a
node ad to the response as `doc.node_ad`. No new interleaving logic. No
separate ad posts. The ad is part of the post response, the same way a
pinned creator ad is.

**The third join (doc + creator ad + node ad):**

The read returns the doc with up to two ad attachments:
- `doc.ad` — the creator's pinned ad (if `ad_mode = 'pinned'`)
- `doc.node_ad` — the node's ad (if selected by the percentage)

Both can be present on the same post. The creator's monetization is never
suppressed by the node's. The renderer shows both: the post content, the
creator's ad block, and the node's ad block (with the "Sponsored" label).
The operator's revenue is independent of the creator's — a post with a
creator ad still gets a node ad, so the operator's inventory isn't reduced
by the creator's monetization.

The percentage is the density control. The operator sets
`node_ad_percentage` in `node_config` (default 10, range 0-100). The read
uses a deterministic hash of (doc_id + reader_key) to select which posts
get a node ad — the same user sees the same ads on refresh, but different
users see different posts with node ads. The node ad cycles through the
operator's active node ads (round-robin).

**Why not enforce creator ad revenue through web10:**

You can't. The `offer.link` is an external URL. web10 doesn't see the
click, doesn't see the conversion, doesn't process the payment. Trying to
enforce it would require web10 to become the merchant of record for every
affiliate transaction on the platform — a payments company with sales tax
nexus in every jurisdiction, chargeback liability, and PCI compliance.
That's a different company than a social protocol. The honest model:
web10 sells delivery, the creator keeps the revenue.

**Why the node operator can enforce their ad revenue:**

The node ad is rendered by the node's code. The ad block is part of the
post's response (`doc.ad`), the same way a pinned creator ad is. The
operator can't sell ad space that isn't rendered by the node. web10's SDK
renders the ad block, so web10 can meter impressions. The operator's
revenue is real because the inventory is real — it's part of the product,
not a suggestion.

**The creator's ad is never suppressed (the non-steal principle):**

The node ad is an *additional* layer, not a replacement. If a post has
`ad_mode = 'pinned'` (the creator is monetizing it with their own ad), the
read serves the creator's ad in `doc.ad` AND the node ad in `doc.node_ad`
(if selected by the percentage). The creator's monetization is never
reduced by the node's. The pitch to a creator: "your ads are always yours.
the node's ads are an additional layer on top — they don't replace yours,
they don't compete with yours, they're a separate revenue stream for the
operator who hosts you."

**2. v3 is ads only. The payment model (memberships/tips) is v4.**

The first draft of this decision included a full payment model: Stripe
Connect for memberships/tips, a 3+10+10+77 split, the "you're supporting
an open internet" marketing frame. The operator rejected it for v3:
"we cut out all the stripe shit which is hard setup, repels people, people
could do their affiliate shit just straight out the gate without the
patreon stuff."

**Why Stripe Connect is a v3 blocker:**

- **It creates migration lock-in.** The payment relationship (fan → Stripe
  → node's Connect account → creator) is tied to the node's Stripe account.
  If the creator moves to a different node, the subscription doesn't
  transfer. "Export your patrons" becomes "ask your fans to re-enter their
  card." That's not ownership, that's a CSV.
- **It repels creators.** Stripe Connect onboarding (KYC, bank account,
  tax forms) is friction. A creator who already has a Patreon, a Shopify
  store, or an affiliate setup doesn't want to set up a second payment
  processor. The friction kills the onboarding.
- **People trust Patreon.** A fan who's been paying a creator $10/mo on
  Patreon for 3 years is not going to re-enter their card on a new
  platform. The trust is in Patreon, not in web10.

**What v3 does instead: ads only.**

The platform is an **effective ads platform** — that's what web10
competes with (YouTube's ad system, not Patreon). The ad is a link. The
payment happens off-platform, where the fan already trusts:

- **Creator ads (D55, already built):** the creator pins their affiliate
  link, sponsor deal, or Patreon to their post. `offer.link` is an external
  URL. No payment processing on the node. The creator keeps 100% of the ad
  revenue. The creator can link their Patreon directly — the fan clicks
  through to Patreon, pays there, the trust is in Patreon.

- **Node ads (this decision):** the operator's inventory. `offer.link` is
  an external URL. No payment processing on the node. The operator sells
  the inventory to advertisers directly (off-platform). The operator keeps
  the ad revenue.

Both ad layers are **link-based**, not payment-based. The node doesn't hold
the payment relationship. Migration is clean: export your posts, your ad
catalog, your settings → import into the new node. No payment relationship
to transfer. No subscriber re-subscription.

**The "why not just link Patreon" answer (v3):**

"You don't need to link Patreon for payments. You link it for your
members. But your ads run on web10, delivered to 100% of your followers,
and you keep 100% of the ad revenue. web10 doesn't process the payment,
doesn't take a cut of your ad revenue. The only thing you pay for is the
hosting (the infrastructure that delivers your content to your audience)."

**v4: the payment model (memberships/tips).**

When v4 starts, the payment model gets its own decision doc (D58?). The
questions to solve:
- How do you make payment relationships portable across nodes? (Stripe
  Connect transfer, creator-managed Stripe, or a payment abstraction
  layer)
- The 3+10+10+77 split (or whatever the final numbers are)
- The "you're supporting an open internet" marketing frame
- The patron export (the subscriber list is the key piece)

The v4 KB lives in `knowledge-base/web10-v4/`. The v3 KB
(`web10-v3/social/node-ads.md`) is ads only.

**The revenue model (v3):**

Without memberships/tips, web10's revenue is:
1. **Hosting fees** (usage-based tiers: Free / $49 / $199 / $999+)
2. **Platform fee on node ads** — web10 takes 10-15% of the node ad
   revenue (the operator sells the inventory, web10 takes a platform fee
   on the hosting invoice)

That's it. No 3% Stripe, no 10% operator cut on memberships, no 10% web10
cut on memberships. The revenue is simpler: hosting + platform fee on node
ads. The "you're supporting an open internet" framing applies to the
hosting fee, not to a payment split.

**3. The pricing model is usage-based, not flat (the MongoDB model).**

The flat $199/mo is wrong. It's a SaaS pricing model applied to an
infrastructure product. The price should scale with the value the customer
is extracting:

- **Free:** 1 node, 10GB storage, 100GB egress/mo. The funnel. No credit
  card. A creator can try it for a week.
- **Starter ($49/mo):** 100GB storage, 1TB egress/mo.
- **Creator ($199/mo):** 1TB storage, 10TB egress/mo, custom domain.
- **Scale ($999+/mo):** dedicated node, 10TB+ storage, 100TB+ egress/mo,
  SLA, DR.
- **Usage-based overages** on storage + egress beyond the tier cap.

The egress charge is the video solution: the creator who streams 4K to 10k
concurrent viewers pays for what they use. The R2-class offload keeps
web10's actual cost low; the passthrough charge keeps the margin.

The node operator's revenue is now: creator hosting fees (tiered) +
node-level ad revenue (they keep 85-90%) + 10% of the creator's
membership/tip revenue (keeps the node running). The operator is a
media company, not just a hosting customer.

**What this rejects:**

- web10 as merchant of record for creator ad revenue (the payments company
  trap — sales tax, chargebacks, PCI).
- A flat $199/mo pricing model (doesn't scale with value, subsidizes large
  creators, undercharges video-heavy workloads).
- Stripe Connect in v3 (migration lock-in, onboarding friction, repels
  creators who already have a payment setup). The payment model is v4.
- "3% of all creator revenue" as the rails model (unenforceable for
  affiliate/sponsor revenue; the v4 payment model will scope this properly).
- Google AdSense / programmatic ad networks / VAST pre-roll (not v3; the
  node ad is a first-party post, not a third-party ad tech stack).
- The node operator as a pure customer (they're a revenue-sharing partner
  with their own ad inventory).

**What it gates:**

- The node-ads lane (new) is the build path for the node-level ad layer:
  the `node_ad` tag, the `node_ad_percentage` config, the read-time
  attachment logic (the third join: `doc.ad` + `doc.node_ad`), the
  operator UI, the renderer.
- The business plan's revenue model needs revision (the pricing tiers +
  the node ad platform fee; the membership/tip revenue line moves to v4).
- The v4 payment model (memberships/tips, Stripe Connect, portable
  payment relationships, the 3+10+10+77 split, the patron export) gets its
  own decision doc (D58?) when v4 starts. The v4 KB lives in
  `knowledge-base/web10-v4/`.

### D56 — Full-platform telemetry: GA4 + Hotjar on every surface, content masked [decided]
Operator, 28.08.2026 — "ultimate privacy isnt what web10 is about, we arent
encrypting like whatsapp, we are doing analytics for influencers tracking,
we should just put on max tracking like hotjar the shit out of the whole
platform, we can blur photos and text, but so we can improve the platform,
nothing wrong about hotjaring the shit out of this, it is the wrong platform
for you if you arent ok with that" — then: "hotjar and google analytics" —
then: "we should talk about the telemetry in the kb in a good way, we do
alot of telemetry to compete with meta tik tok, to have the most competitive
user experience."

**Decided** — (1) **Every user-facing surface is tracked**: GA4 + Hotjar
on marketing-ui, web10-social, AND the authenticator (`ui/`). This
supersedes the old "platform surfaces stay recording-free" rule (the
comment that lived in the analytics modules) — the authenticator and
the social app are now recorded, masked, like everything else. (2)
**The recording is content-blind by construction**: Hotjar initialises
with `maskAllText: true` + `blockAllImages: true` — all text blurred,
all images blocked. The operator sees cursor + layout + timing, never
words or pictures. GA4 events stay content-free by convention (paths,
actions, counts — never post text, media URLs, or PII). (3) **Max
tracking, one exception**: no privacy flags on GA4 (no IP
anonymization — the operator asked for max, and the trade is stated in
the terms). The single kept flag is `advertising_id: 'OFF'`: we do not
feed Google's ad network. The manifesto's "nobody is mining you / not
fed to an ad machine" is a promise about the *ad machine*, and the only
sponsors a fan ever sees are the creator's (D50/D55). (4) **The trade
is a terms-level statement, not a consent popup**: "it is the wrong
platform for you if you arent ok with that." D41's data-policy model:
the terms say what we do with your usage; the node is readable by
design; this is usage telemetry, disclosed. (5) **Why**: web10
competes with Meta and TikTok for the same attention. Their UX is the
output of a decade of aggressive telemetry; a node that cannot see its
own usage is a blog from 2003. The telemetry exists to build the most
competitive user experience — for the fan, and for the influencer whose
audience it holds.

**Why:** the thesis already killed "privacy platform" (D41). What this
adds is the positive claim: tracking is a *feature* — the engine of UX
competitiveness. The masking is what keeps it compatible with the
manifesto: we watch the hands, never the words. Content (posts, DMs,
media) stays out of telemetry by construction (masking + the
content-free event convention), so "your data isn't scanned, sold, or
fed to an ad machine" remains true of the data that matters — the
creator's content and the fan's.

**Rejected:** recording-free platform surfaces (the old rule — the
authenticator and social app are now tracked, masked); e2e /
"we can't read it" framing (D41 — that is not the product); consent
popups / opt-in tracking (the trade is terms-level: wrong platform if
you're not ok with that); GA4 advertising features (feeds the ad
machine — the one line we don't cross); selling telemetry to third
 parties (first-party properties only).

**Addendum (3.27.0) — the IDs are runtime-configurable, not baked in.**
The GA4 measurement ID + Hotjar site ID live in `node_config`
(ClickHouse), set in the Node Config UI (authenticator, admin-only).
Each surface resolves them at page load via a public `GET /telemetry`
endpoint (no token — the IDs are public identifiers, not secrets); the
node is authoritative when reachable, the build-time env is the dev
fallback. An operator changes the IDs live; it applies on the next
page load, no rebuild. Blank = off.

Full model: `knowledge-base/web10-v3/telemetry.md`.

---

### D55 — An ad is a `posts` document tagged `ad`, not a service; the object is locked; `html_template` is v4 [decided]
Operator, 27.08.2026 — after the D54 catalog/composer plan: "ads shouldnt be
some kind of a service, they should be locked in what they are.... stuck in
their ways, inflexible, a piece of media a link to the affiliate thing, maybe
that is it? i mean, would be great to have more of an html control over the
ads, what should it be in your opinion?" — then, on the HTML question: "well
the ad object could have html_template eventually! :) but not this iteration,
that could be a v4 thing :)"

**Decided** — (1) **An ad is a `posts` document tagged `ad`, not a service.**
D50's "ads default service" framing (its own collection, its own
`ads: [readAll]` contract permission, its own provisioning) is superseded.
An ad is content + a link — that is a post with an extra field. Consequences:
the "feed + ads join" disappears (the feed read already returns ad posts —
`read_documents_in_groups` reads one collection per call, so the join was
aspirational anyway); the contract surface disappears (the social app already
reads `posts` — no new permission, no provisioning); the catalog is a
tag-filtered read of the creator's own posts (`tags ∋ 'ad'`, client-side
filter — a creator's own posts are a bounded set), not a separate collection
read. (2) **The object is locked** — the ad post body is the post's normal
fields (`text` + `media_refs`, the creative) plus a leaf-typed `offer`
(`kind` = `affiliate` | `direct` | `own_store`, `partner`, `link`, `cta`,
`disclosure`) plus a `status` (`active` | `paused`). No `stats` counters in
the doc (a counter is a write on a read path; revenue settlement + impression
verification are the v4 layer). No `creative.format` discriminator (the media
refs carry their own type). (3) **The creative is data; the HTML is the
app's.** "More HTML control over the ads" is a split, not a new protocol
type: the doc carries the content (text, media refs, offer); the app renders
the ad block (layout, CTA, partner badge, disclosure) as a designed component,
the way the feed card is for posts. There is no `html` leaf type
(`document-typing.md`: `text | minio | number | bool | datetime | ref`), and
adding one is rejected — it is protocol-wide, it puts XSS sanitization on the
node, and it breaks "the app owns the schema, the API is just a scanner."
(4) **`html_template` is the v4 escape hatch** — in the enforced-schema era
(v4's `$schema` per doc, validation at write), a creator brings their own
layout: a template the node validates and the app renders in a sandbox. Not
this iteration. (5) **Carrying an ad** (D54) is now post → post: the post's
`ref_value` = the ad post's `doc_id` (the universal link, same collection —
cleaner than the service model's cross-collection ref). A post has one
`ref_value`, so in v0 a post either carries an ad or is a reply, not both.

**Why:** the operator's instinct is the thesis made mechanical — the ads are
the creator's content, so they are the creator's *posts*, delivered by the
same architecture, read by the same feed, with no parallel namespace to
provision, contract, or reason about. The service framing had invented
machinery (a collection, a permission, a provisioning bite, a feed join) for
a distinction that does not exist: an ad is a post with a link. Locking the
object ("stuck in its ways, inflexible") keeps it portable and testable — the
"torture" surface (the catalog) exercises exactly this shape. The HTML split
keeps the node out of rendering (no XSS surface) and keeps the creative
portable (data in, HTML out).

**Rejected:** the `ads` default service (D50's framing — superseded); a
`creative` wrapper + `format` discriminator (redundant with the post's own
`text`/`media_refs`); `stats` counters in the v0 doc (write-on-read-path;
v4); an `html` leaf type in the v3 protocol (protocol-wide, node-side XSS
sanitization, breaks the schema-ownership doctrine); `html_template` in v3
(operator: v4 — the enforced-schema era is where a creator's own layout
belongs).

Full model: `knowledge-base/web10-v3/social/ads.md` (rewritten). The catalog
+ composer surfaces: `knowledge-base/web10-v3/social/ads-catalog.md` (D54,
updated to the tagged-post model). Supersedes D50's service framing; D50's
ad-object + Partner Links ingest + D51 dissemination survive.

---

### D54 — The Ad Catalog lives in the authenticator's Studio; the composer attaches ads by ref, or rotates per the D51 setting [decided]
Operator, 27.08.2026 — after the ads backend status check: "i want the ads to
work in the authenticator, i.e. torture the ads, where there is an ad catalog
kind of thing for the user, that has their ads. then in the web10 social
experience when you make a post, you can pick from your ad catalog an
ad/ads to put, or round robin your ads."

**Decided** — (1) **The Ad Catalog is a surface of the Studio**
(`ui/src/components/Studio/`), the authenticator's monetization screen —
the Partner Links card (D50) is the *ingest* (offers), the catalog is the
*inventory* (the ads built from them). The catalog is the canonical
per-viewer read of `ads` run by the owner: `w.read('ads', { groups:
[followers group] })` — no owner special-case, no new endpoint; what's in
the catalog is exactly what gets delivered. Rows: creative, offer, status
(`active` | `paused`, a `body.status` field curation filters on), numbers
(`body.stats`), attached posts (reverse `ref_value`). Actions: new (the
ingest flow), edit, pause/resume, retire (tombstone). (2) **The composer
attaches an ad by the universal link** — the post's `ref` → `ref_value` =
the ad's `doc_id` (the 3.16.2 write path). The post *carries* the ad, does
not copy it: the ad keeps its identity, its numbers, its lifecycle (pause
the ad → it stops rendering on every post that carries it, checked at
render time). The ad block (creative + offer + disclosure) renders under
the post; the disclosure is never optional. (3) **Round-robin is the D51
dissemination setting applied at render time** — the composer's "Rotate my
ads" is a per-post opt-in to the creator's `settings`-doc dissemination
(`round_robin` / `pinned` / `greedy` / `frequency_capped`), curated by the
shared `curateAds` SDK helper with app-local state. Explicit pick beats
automatic rotation. (4) **No new tables, no new endpoints, no new SDK
surface** — the only new code is UI (catalog screen, composer control,
ad block) + the `status` field on the ad object.

**Why:** the thesis is creator ownership — the ads are the creator's
documents, so the creator's own authenticator (the app they already trust
for tokens, contracts, groups) is where the inventory lives, and the
"torture" is deliberate: the catalog exercises the ad object end to end by
its owner before any third-party app renders it. The composer integration
makes the ad *useful in the product* — a post that carries its own money
link is the concrete difference vs. the paved platforms' one clunky bio
link. Both surfaces ride the existing machinery (group-scoped read, house
write path, `ref_value`, D51 curation), so the surface ships without
touching the data model.

**Rejected:** a dedicated ads endpoint or owner read path (the group read
already is the owner read — a special case is a second source of truth);
copying the ad's creative into the post (forks the identity — numbers and
lifecycle would diverge per post); making round-robin server-side (D51:
stateful curation is a shared deterministic SDK helper, not ClickHouse
logic); scheduled ads / per-ad targeting in v0 (targeting is the audience,
by architecture; scheduling is a v1 field on the same doc).

Full model: `knowledge-base/web10-v3/social/ads-catalog.md`. The ad object
+ per-viewer read + dissemination: `knowledge-base/web10-v3/social/ads.md`
(D50 + D51).

---

### D53 — Discoverable groups: a `discoverable` boolean lists a group in the directory; `anon` membership controls whether its posts are anon-readable [decided]
Operator, 27.08.2026 — "would be cool if groups were in some kind of
directory like the app store, groups have that too, where you can see groups
that are readable by anon, kind of a thing not totally sure how" — then
"this needs to be planned out better in the knowledge base, this discoverable
groups, good thing it isnt totally essential." — then, on the first draft
(which equated discoverability with `anon` membership): "idk, shouldnt the
groups discoverability be a different boolean? that it is on this groups
directory?" — then, on implementing it: "lets implement it discoverable by
default." — then, on the detail: "no 404… like you said governed by the
policy, it is just if the group is blasted is the discover. kind of like
unlisted youtube video." — then, on the directory shape: "the apps can go
crazy with it, enriching the minimal thing… the group dir could be joined
with the .query to the social group identity service stuff and then the
search could happen, making it more flexible." — then, **amending the default**
after seeing every app-backend group (notes, messages, DMs) flood the
directory: "in the group discover i am seeing all the groups. i think groups
sshould default not discover, in these demo apps like notes etc, messages,
where it is a backend thing for an app, why should that be in the discover
tab."

**Decided** —

1. **Two controls, two decisions.** Listing a group in the directory and
   letting a reader read its posts are *different* decisions, so they get
   *different* controls:
- **`discoverable`** — a boolean on `group_contracts`, owner-set.
      **Defaults to `false`** (NOT discoverable by default, per the operator's
      amendment) — a group is listed in the directory only when its owner
      explicitly opts it in (`discoverable = true`). This subsumes the earlier
      `invite_only` special-case (DMs, private circles are now out by the same
      default), and the node-default discover group is explicitly `false`
      (a board, not a directory entry). It is a **blasting** flag — it
      controls **listing only** (whether the group is advertised in the
      directory). It never gates the detail and never gates content.
   - **membership** — on `group_members`. Controls **content readability**:
     a reader with `readAll` on the service sees the group's posts.
     Independent of `discoverable`. (For the anon reader specifically, this is
     "`anon` is a member.")
2. **They are orthogonal — the discover group is the proof.** The node-default
   discover group (3.16.2) is `anon`-readable (it is the public board) yet is
   *not* a directory entry (it's a board, not a community). So it is
   `discoverable: false` + `anon` member. Equating the two would force a UI
   fudge to hide the board from the list; the boolean makes it a non-case.
3. **The directory is a minimal, canonical view.**
   `GET /v3/groups/directory` (no token) returns the `discoverable = true`
   groups as a **minimal list**: id, name (identity record, else slug), owner,
   join policy, member count, permission summary. **No tags, no banner, no
   description, no posts** in the minimal list — apps enrich it. It is a
   **view** over existing data (`group_contracts` ⋈ `group_members` ⋈
   `group-identity-service`), **not** a dedicated `group_directory` table:
   apps are external entities with a node-side lifecycle (hence the `apps`
   table); groups are core internal entities that already have their
   structures, so a directory table would duplicate the identity data.
4. **The detail is a flexible, principal-based read — unlisted-model.**
   Reading a group by ID is **not** gated by `discoverable` (like an unlisted
   YouTube video: not in the browse, but open if you have the link). It takes
   a token (optional) and reads as that principal (`user_or_anon`): metadata
   (contract, member count, identity) is always returned for an existing
   group; **posts are returned only if the *reader* is a member** (I3), else a
   "join to view posts" state. **Only a non-existent group 404s** — a
   non-discoverable group does *not*. This is the flexibility: any app can
   grab any group it has a principal for. Full model: `groups/detail.md`.
5. **Display metadata + tags live in `group-identity-service`.** One
   documents record per group — name, description, banner, avatar, website,
   **tags** (the topic). Append-only, managed by the `page-curator` role
   (designed in `groups/identity.md`). It is the single home for group display
   metadata; the directory, the detail, and every app read it from here.
   `group_contracts` carries no name/icon — the slug is the fallback.
6. **Topic search is a composition, not a node-baked filter.** The node
   provides the minimal directory + the queryable identity docs; apps join
   them (e.g. `directory` ⋈ `query('group-identity-service', {tags: …})`) to
   search by topic. A server-side `?tag=` filter is a possible future
   optimization that shortcuts — never replaces — the composition.

**Why:** "readable by anon" and "on the directory" are two decisions, and the
discover group proves they come apart. The boolean separates them cleanly:
listing is an owner choice about *visibility* (a new field, default on —
discoverable by default), readability is a *membership* permission (the
machinery that already enforces I3 for every other member). I3 still holds end
to end — the directory exposes only metadata for groups that are listed, and
the detail returns posts only to a reader who is a member. The default-off
choice (the amendment) keeps the directory a curated surface: app-backend
groups (notes, messages, DMs) are infrastructure the apps create on the user's
behalf, not communities meant to be browsed, so they stay out unless an owner
deliberately blasts them. The node stays readable-by-design (D41) — the detail
is still a principal-based read any app can use for any group (unlisted-model)
— but the *browse* surface is opt-in. The detail is deliberately *looser* than
the app store's (which 404s unapproved apps): a group's content is already
membership-gated, so the detail is a principal-based read any app can use for
any group — unlisted-model, like an unlisted video. And the directory stays
minimal (a view, not a table) so apps can enrich it and compose topic search
themselves. This is the groups analog of the app store (D47/D49/D52): a
public, anon-browsable store surface where the listed thing (a group) is
identified by its URL and read through the same permission-gated read path
everything else uses.

**Rejected:** equating discoverability with `anon` membership (the first
draft — conflates listing with readability; the discover group needs a UI
fudge; can't express "listed but content-private"); a **constrained detail**
(404 for non-discoverable groups, posts only for `anon` — the second draft:
uses a *listing* flag to gate *reachability*, and blocks a signed-in member
from reading their own group through it); listing all `open`-join groups
(leaks the existence of groups that are open-to-join but not meant to be
publicly browsed, and conflates "can join" with "is listed"); a dedicated
`group_directory` table (duplicates the identity data that belongs in
`group-identity-service` — two sources of truth; the `apps` table precedent
doesn't transfer because groups are core internal entities, not external
registrations); a node-baked `?tag=` search filter (freezes the search shape
into the node; composition keeps it flexible); a separate discovery index
(the discover group proved discovery IS a group read — D40); a dedicated
opt-in endpoint (the boolean is set through the existing group-update path).
The "List in directory" toggle is a UI convenience that sets `discoverable`
**and** adds `anon` for the common case — it is not a new primitive.

**The one honest cost:** the boolean is a second source of truth, and it can
diverge from membership (`discoverable: true` but `anon` not a member). That
divergence is not a bug — it is the "listed, join to view" state (item 4).
The only real hazard is a group that is listed but whose owner *expected* it
to be readable; the detail page's "join to view" state makes that visible
instead of silent.

**Not essential now** (operator): planned, not urgent — gated behind the
social app's community surface (the directory is the browse surface; the
join/engage flow lives in the app).

Full model: `knowledge-base/web10-v3/groups/discoverability.md` (the
directory + the flag) and `knowledge-base/web10-v3/groups/detail.md` (the
flexible by-ID read).

---

### D52 — App store product page: the detail endpoint is keyed by the app's URL; `web10apps_post_id` is retired [decided]
Operator, 26.08.2026 — "in the apps would be cool if there was a little
button that said to see more … it expands, has a deeper paragraph
description from the manifest, and then has ALL the available stats, the
90d users, the visits, the 30d users, you get what i mean, everything in
one screen, and the apps reviews comments kind of thing" — then "clicking
the tile opens this modal or whatever it is" — then "in the knowledge base
we need to talk about how the app store is going to work, it will need its
own endpoints."

**Decided** —

1. **The product page is a page, not a modal.** The existing
   `/app-store/app/:id` route (PR #426) is the surface. Tap tile → page;
   the Open button → launch. Deep-linkable and shareable — the address bar
   is part of the product. A modal with no URL state is a review rejection
   per the deep-link rule, and it is cramped for "everything in one
   screen."
2. **A new `GET /v3/apps/detail?url=` serves the page.** Public, pure
   read, one call: app + rating aggregate + rating list + the full
   five-metric breakdown + the node macro. **No visit bump** — a
   product-page view is not an app visit; `app_visits` rows come only from
   SDK pings carrying a verified token (D49). D49's item 5 assigns the
   detail page the full breakdown ("the grid card shows the headline, the
   app detail page shows the full breakdown") — this spec is what that
   line points at.
3. **The URL is the key.** D47 made the full URL the app's identity
   (canonical form, D49 hardening #4); the detail endpoint keys on it, and
   `web10apps_post_id` is retired (v2 vestige — the `#web10apps` discovery
   ledger, dropped in v3; the v3 `apps` table never had the column;
   `list_store_apps` still blanks it to `""` for the UI; the UI route
   param becomes the URL-encoded canonical URL).
4. **Reviews are a rating with words.** `app_ratings` gains a `comment`
   column; one voice per author (dedup key `(target_app_id, author)`),
   latest wins, no history. No separate reviews table.
5. **The page shows D49's metric set, not an invention.** Per app:
   `visits`, `users_1d`, `users_30d`, `users_90d`, `users_1y` — the same
   realtime queries over `app_visits` the grid uses (`get_app_metrics`,
   exact `countDistinct`). Node context: the `/v3/stats` macro (users,
   app_count, active_users, storage). No consent-based user count
   (`app_contracts` holders) — D49's metric set is the store's number, and
   consent is a separate trust surface, not a store metric.

**Why:** the product page was built (PR #426) against a phantom endpoint
(`PATCH /discover/app/{id}` — no such route in the API, so every page 404s
into "App not found") and a blanked ID (`list_store_apps` sets
`web10apps_post_id: ""`, so the card never takes the internal-Link path
and the tile opens the site directly). The root cause is an identity gap:
the UI wanted a short ID for the route, but the store's identity is
already the URL. Keying on the URL deletes the gap instead of papering
over it with a second ID system.

**Rejected:** a modal (no URL state — review rejection; cramped for the
full stats + reviews layout); a "see more" expander on the card (a third
tap target on a small tile; inline expansion breaks grid row alignment); a
parallel ID for the route (post_id / slug / numeric — D47: the URL is the
identity, a second ID system is drift by construction); a separate
`app_reviews` table (duplicates `app_ratings`' dedup semantics); a
consent-based user count on the page (muddies D49's metric set — consent
≠ usage).

Full model: `knowledge-base/web10-v3/app-store/endpoints.md`.

---

### D51 — Ad dissemination is a per-creator setting; curation is a shared SDK helper [decided]
Operator, 26.08.2026 — building on D50: "i am pulling feed, or something, you can use
clickhouse join feed with arbitrary ads per user, so you pull posts per your feed,
with the ads from your users. OR posts in the feed can directly reference an ad";
"can have ad algorithms, round robin, greedy, idk maybe all kinds of different ad
things. in the settings for ads for creators on how their ads get disseminated";
"the pick happens per creator! each creator chooses! their ads are curated
accordingly."

**Decided** — (1) How a creator's ads get mixed into a viewer's feed is a
**per-creator choice**, not a platform decision. Each creator sets how *their
own* ads rotate to *their own* audience (ownership, not an ad network). No
global algorithm, no per-viewer logic: for each followed creator, the feed
curates that creator's ads per that creator's setting. (2) **The setting** is a
field on the creator's `settings` doc: `dissemination` = `round_robin` |
`greedy` | `pinned` | `frequency_capped` (+ params like `cap`), chosen in the
Partner Links card. (3) **The feed + ads join** is one ClickHouse query — the
feed read with `collection_name IN ('posts','ads')` over the viewer's groups
(ads and posts are the same table, same group delivery). A post can also `ref`
an ad directly (`ref_value`), so a post can be the ad, carry one, or link to
one. (4) **The curation is a shared SDK helper** (`curateAds(creatorAds,
creatorSetting)`), not SQL — the stateful algorithms (round-robin's "last
shown," greedy's performance weighting) don't belong in a query. The server
serves the per-creator ads + setting (a plain read); the helper deterministically
orders the subset to show, so every app curates a creator's ads identically.

**Why:** the pick being per-creator keeps it thesis-aligned — the creator
controls their own ad mix, the platform never injects or auctions. And because
ads + posts are the same table with the same delivery, "feed with ads" is a
query filter, not a new subsystem. The SDK-helper split (server serves, helper
curates) gives cross-app consistency without stateful ClickHouse logic.

**Rejected:** a platform-side ad auction/injection (that's the v4 exchange
layer, the paved model — D50's two-layer note); encoding the curation
algorithms in the feed query (stateful round-robin/greedy is awkward in SQL and
couples curation to the read); a per-viewer dissemination (the setting is the
creator's, applied to their ads — not the viewer's).

Full model: `knowledge-base/web10-v3/social/ads.md` (the Dissemination section).

---

### D50 — Ads are a v3 default service, creator-owned; the rung-0 card is "Partner Links" [decided]
Operator, 26.08.2026 — the Studio's rung-0 monetization screen showed
"Memberships & Tips" + "Amazon Associates" (+ a Direct Deals card).
Operator: "direct deals and affiliate link are the same kind of right?" —
collapse them; "people should upload HLS videos, photographs, some kind of
web10 social style content, with a custom affiliate link, doesnt need to be
amazon affiliate link"; "there needs to be a standards ad object that holds
ad data that is in the web10 docs, then the social app or any app can pick
up the ads per user to display them! clickhouse is great for this"; "ads
would be a default service, web10 users manage that they put their ads
into! scoped to them!"

**Decided** — (1) The rung-0 card "Amazon Associates" + "Direct Deals"
collapses into one card: **Partner Links**. They are the same primitive — a
link that pays the creator when someone clicks and buys. The counterparty
(Amazon, a brand the creator DM'd, the creator's own store) does not change
the shape, so one card, one object, `offer.kind` = `affiliate` | `direct` |
`own_store`. (2) **An ad is a document in the `ads` default service** —
`collection_name = 'ads'`, `author_key` = the creator. It is content (a
video, a photo, a post) that carries a monetizable link (the offer). The
creator owns it, scopes it to their followers group, and it is delivered by
architecture (100% of followers) — the same delivery as a post. (3) **Any
app** that holds `ads: [readAll]` in its contract picks up the ads per
viewer with the same multi-group read the feed uses, and renders creative +
offer + disclosure. (4) The **Partner Links UI** (the Studio card) is the
ingest: the creator sets up their offers and attaches one to content.

**Why:** the thesis is creator ownership + no ad network ("the only
sponsors you'll ever see are ones the creator chose" — `manifesto.md`). An
ad as a creator-owned document in a default service is the mechanical
expression of that: no exchange, no bidding, no third-party targeting, the
creator's link is the link. It ships on v3 with zero new tables (it is a
document), rides the existing delivery + media + read machinery, and is the
concrete, demonstrable difference vs. the paved platforms — every piece of
content carries its own money link, not one clunky bio link.

**Rejected:** a separate `partner_links` + `ads` table pair (over-engineered
— the offer embeds in the ad doc); building the v4 ad-network tables
(`ad_campaigns`, `ad_targeting`, `ad_partners` with dsp/ssp/exchange,
bidding) to serve creator ads (that is the paved exchange layer, a later
M3 milestone — the wrong layer for creator-owned ads); making the ad a
`posts` document with an ad flag (a separate `ads` service lets apps query
ads specifically and keeps the feed's `posts` read clean).

Full model: `knowledge-base/web10-v3/social/ads.md`. The v4 ad-network
layer (the separate concern): `knowledge-base/web10-v4/db/clickhouse-v4.md`.

---

### D49 — App store metrics: real-user activity, windowed at ingest, computed realtime [decided]
Operator, 26.08.2026 — after the app store shipped (D47), the operator
stress-tested the visit model: "what if an approved app changes its
manifest," "it could rename itself on the next ping," "put on a cautious
hat, think about stupid things," then specified the replacement metric
set. The raw ping-count `visits` column is retired as a store metric.

**Decided** — the store measures **real web10 user activity**, not page
pings:

1. **One usage table, `app_visits (app_url, username, seen_at)`.** A row
   is appended per *counted* ping. **Anon pings are dropped at ingest** —
   only a ping carrying a *verified* token (I2: signature checked, never
   an unsigned decode) produces a row, keyed by the token's username. An
   app can only grow its numbers by getting real logged-in users; its own
   server pings are anon and count for nothing.
2. **The ingest gate (operator's words): "if > 3h, insert."** Per
   `(app_url, username)`: append a row only if there is no prior row or
   the latest `seen_at` is > 3h old. 100 navigations in an hour = 1 row.
   The table is bounded at ≤ 8 rows/user/app/day regardless of traffic —
   this is the "doesn't pile on ClickHouse" property.
3. **`apps` stops appending per ping.** It is a stable registration
   record: a row is appended on first registration or a real metadata
   change only. The v2-parity visit-increment-append (and the `visits`
   counter column as a store metric) is retired — `apps` stays ~1 row per
   app. Usage and registration are separate tables with separate growth
   rules.
4. **The metric set, all realtime queries over `app_visits`** (metric-as-
   query, not a maintained counter — no increment races, no stale state):
   - `visits` — `count()` of rows (each row is already a 3h-windowed,
     anon-free counted session)
   - `users_1d` / `users_30d` / `users_90d` / `users_1y` — distinct real
     users with a row in the trailing window
5. **Headline + sort = `users_30d`** — stable, fair to new apps, not spiky
   like 1d, not tombstone-like like 1y. `users_1y` is a detail stat only,
   never a headline or sort key. All five metrics are returned per app;
   the grid card shows the headline, the app detail page shows the full
   breakdown.
6. **The store paginates** — `limit`/`offset` (sorted by `users_30d`
   desc, `visits` tiebreak); the grid pages through instead of rendering
   every app.
7. **Required piece — the sign-in re-ping.** The auto-register ping fires
   at `createV3Client()` (page load, often pre-sign-in → anon → dropped).
   The SDK re-fires the ping on the sign-in transition so a user's usage
   starts counting the moment they authenticate. Without this the metric
   silently means "returning users," not "users."

**Why:** a raw ping count is gameable (an app can loop its own
registration) and means nothing concrete to a visitor. Distinct real
users in a trailing window is un-gameable *by construction* (only the node
mints tokens), is the number a visitor actually wants ("people are using
this"), and is on-brand: the store prints "1,284 web10 users · last 30
days," not a vague visit total. ClickHouse makes the whole set realtime-
trivial (windowed `count`/`countDistinct` over one small table), so there
is no counter to maintain, sync, or race.

**Rejected:** IP-based rate-limiting (the node sits behind NPM —
`request.client.host` is the proxy, and XFF is spoofable in a
token-in-body, origin-untrusted model — the node can only honestly key on
what it sees: the URL + the verified token); per-URL global windowing
(every popular app saturates the same ceiling — the ranking loses its
meaning at the top); lifetime `num_users` (tombstone metric — only goes
up, a dead app outranks a hot one); maintaining counters in `apps`
(append-per-ping piles on ClickHouse and races under concurrency);
`users_1y` as a headline (drifts toward tombstone — a user idle 11 months
still counts).

Full model: `knowledge-base/web10-v3/app-store/overview.md` (metrics
section); schema in `knowledge-base/web10-v3/db/clickhouse.md`.

---

### D48 — Node config lives in ClickHouse: v3 stacks run no Mongo [decided]
Operator, 26.08.2026 — "I am not seeing the admin panel … confirm I am
admin … auth.dev.web10.app is broken, we need to fix the code so I see the
admin panel + configuration."

**Decided** — the node config (the admins list, setup state, JWT key
records) moves to ClickHouse. The v2 config lived in the Mongo
`web10.config` / `web10.jwt_keys` collections, but the v3 ecosystem stack
runs **no Mongo** (removed in #526) — so on dev/prod every config read
blocked ~30s on a dead pymongo server-selection timeout, then raised.
`check_admin` 500'd, the auth UI's `checkAdmin` set `isAdmin=false`, and
the Node Config panel never rendered for the node's admin. `/setup` status
and `/setup/configure` were broken the same way. e2e never caught it
because the e2e compose still runs FerretDB.

New `node_config` table (ReplacingMergeTree, the house pattern):
`config_id='node'` holds the node config JSON; `config_id='jwt:<kid>'`
holds JWT key records. Reads dedup to the latest row; saves append.
`config.py` keeps its interface and now delegates to ClickHouse. The auth
UI's `checkAdmin` switches to the purpose-built `POST /am_admin`
(returns `{admin: bool}`, never errors) instead of the app-store admin
list. Pre-existing volumes get the table via the boot-time schema
self-heal (idempotent `CREATE TABLE IF NOT EXISTS`, alongside the
`apps.visits` ALTER).

**Why:** ClickHouse is the only store in v3 (`faq/olap-only.md`); a config
document that reads a database the stack doesn't run is a time bomb that
only detonates off the e2e stack. Admin-ness stays the config `admins`
list (unioned with `settings.DEFAULT_ADMINS` as the lockout-proof
baseline) — the v3 users table has no admin flag.

**Rejected:** re-adding a Mongo/FerretDB service to the v3 stack (defeats
the one-store simplification); env-only config (no persistence — setup
would be lost on redeploy); an admin flag on the users table (admin-ness
is node-global operator config, not a user attribute).

Full model: `knowledge-base/web10-v3/setup/node-config.md`; schema in
`knowledge-base/web10-v3/db/clickhouse.md`.

---

### D47 — App registration: a path is an app; the demos register as first-party apps [decided]
Operator, 25.08.2026 — the v3 app store was bricked (stats hung 30s, apps
never showed) and the operator asked: "if that is really a web10 app it
should be able to register, if it has all the pwa jazz, make all the demo
apps register."

**Decided** — the store's identity for an app is its **full URL, path
included.** `www.web10.app/docs/notes/` is a different app from
`www.web10.app/`. Consequences:

1. **Registration is the visit tracker (v2 parity, restored).** The SDK
   auto-registers on every `createV3Client()` — anonymous, fire-and-forget,
   `POST /v3/apps/register {url: location.href minus query}`. First
   registration → `visits: 1, pending`; every repeat → `visits + 1`. The
   store sorts by visits. The v3 migration had dropped both the auto-
   register ping and the visit counter (hardcoded 0) — that is why the
   store looked dead. Both are back.
2. **A known host with a path is an app; a known host at its root is
   infrastructure.** The store's `KNOWN_HOSTS` filter (social/auth/api/www)
   applies only to root URLs — those map to the curated plug slots. A path
   on a known host (`/docs/notes/`) renders in the grid. `.localhost`
   hosts stay filtered (dev hygiene — the store is a public surface).
3. **The PWA manifest is the store's identity source.** Each app ships
   `manifest.json` at its own path; the node proxies it via
   `GET /pwa_listing?url=...` (manifest URL = `{url without trailing
   slash}/manifest.json`, so paths with or without a trailing slash
   resolve). The store renders the manifest's name + 192/512 icon, falling
   back to the registered name, then the host. A service worker is NOT
   required for listing — that is installability, per-app, later.
4. **The demos are first-party apps.** All eight (`hello`, `notes`,
   `messages`, `groups`, `media`, `feed`, `sharing`, `tasks`) ship a PWA
   manifest and register like any other app — no hardcoded store entries,
   no special-casing. Real visit counts, real grid presence.

**Why:** the v3 store bricked on two independent drops from v2 — (a)
`/v3/stats` still called the v2 Mongo `total_s3_size()` scan, but the v3
stack runs no Mongo, so every stats call blocked ~30s on a dead
`serverSelectionTimeout` (the marketing front page + store hung on load);
(b) the registration/visit machinery was gutted (no auto-register, visits
hardcoded 0, no `visits` column). Fixing (a) is a bugfix; (b) is a model
call, and the model call is D47: registration identity is the full URL,
so the demos — which live under the marketing host, one per path — are
individually registrable, countable, and showable. The alternative
(host-only identity) collapses all path apps on one host into one entry
and makes the demos invisible; hardcoding each first-party app into the
catalog means every new first-party app needs a code change.

**Rejected:** host-only registration identity (collapses path apps);
hardcoded first-party catalog entries for the demos (registration is the
mechanism); browser-side manifest fetch (CORS — the node proxies, v2
parity); requiring a service worker for store listing (installability ≠
identity); porting v2's `pending_on_change` review state machine (the
operator's approve/reject is the review — small node, operator's call).

Full model: `knowledge-base/web10-v3/app-store/overview.md`.

---

### D46 — web10-social converges on the SDK: retire the v1 auth seam and the hand-rolled v3 client [decided]
Operator, 25.08.2026, during Phase 3 scoping (3.9.1) — after confirming the
demos run the new SDK for BOTH auth and data.

**Decided** — web10-social converges on the SDK the demos already run. Both
legacy seams are retired: (1) **auth** — `web10-npm@^1.0.8`'s v1 `wapiInit`
(via `Web10SocialAdapter`) → the SDK's D42 flow (`openAuthPortal` +
`contractRequest` + `authListen`, with D45's dedupe); (2) **data** — the
hand-rolled `src/data/v3.ts` (raw fetch to `/v3/*`) → the SDK's
`createV3Client`. The dependency follows the pattern `ui/` already uses: a
local `file:` reference to `sdk/` (v2.0.0), not a registry pin. The data
modules (posts, feed, dms, comments, reactions, contacts, profile) keep
their API — the swap is inside the `getV3Client()` seam. The demos
(`docs/hello/script.js` et al.) are the reference implementation.

**Why:** the app predates the current SDK. When v3 landed, the npm package
was still v1-only (`wapiInit` is the v1 API — 3.1.3: "v2 SDK can't be used
yet"), so the app kept the old SDK for auth and hand-rolled a v3 data
client. The SDK has since caught up fully (v3 API + D42 consent flow + D45),
and all seven demos prove it for both auth and data. Two clients means two
places where token handling, the distinguishable-403 shape (app-contract vs
group — D42), and media resolution can drift — and the drift already
happened once: a v1 door on a v3 body. The D42 consent flow is not a feature
you bolt on; it IS the v3 auth model (lazy group contracts, zero-UI
auto-complete, identity check). Re-implementing it per app is exactly how
this divergence happened in the first place. D20 test — does it make the
creator platform better? Yes: the M0 gate requires the slice to stand on its
own, and the auth door is the first thing a real user touches.

**Rejects:** keeping the hand-rolled `v3.ts` client (no dep churn, but the
consent flow gets re-implemented per app; the drift already happened once) ·
staying on a registry pin and waiting for a v2 publish (the repo's
established consumption path for the current SDK is `file:` — `ui/` does
this; a registry pin on the v1 line is the divergence itself) · a thin
"adapter forever" (the current `Web10SocialAdapter` spreads the v1 `wapi`
instance and patches methods onto it — that is the seam that rotted; it goes
away and the app talks to the SDK directly).

### D45 — `authListen` dedupes redundant same-user token deliveries [decided]
Operator, 24.08.2026, after the sharing demo (#666) printed "sharing group
ready" twice on a normal login.

**Decided** — the SDK's `authListen` (browser.ts) no longer re-fires the
signed-in callback when the delivered token decodes to the SAME user already
in the cookie. It still refreshes the cookie (a same-user token can carry a
newer expiry), but the "signed in" signal fires only on a real transition:
first login (no current token). A user switch is still rejected by the D42
identity check before the dedupe is even reached. The sharing demo's
`initApp` is also idempotent (an `appInitialized` flag) as defense-in-depth.

**Why:** the consent popup hands back the token on every "return to app"
(`goToApp` → `postMessage({type:'auth'})`), and a normal D42 flow opens TWO
popups (login + lazy group), so the same user's token is delivered twice.
Every delivery re-fired the callback, so the app re-ran `initApp` and
re-appended its "ready" line — user-visible duplicate UI state. The re-fire
served no purpose: by the time a same-user token arrives, the cookie already
proves the app is acting as that user, and every demo (and the documented
`if (isSignedIn()) initApp() else authListen(initApp)` pattern) restores the
session from the cookie on page load, so the app has already initialized. The
one imagined benefit (re-init to pick up a refreshed token) is broken anyway:
`v3Post` resolves `state.token ?? readTokenCookie()`, and `state.token` is
frozen at client creation, so a re-init re-renders the UI (cookie-first
`readToken()`) while API calls keep using the stale in-memory token.

**Rejects:** per-demo guards as the only fix (the same latent bug is in every
demo — hello/notes/messages/groups/media/tasks — a shared-component bug
belongs in the shared component) · token-string-equality dedupe (would not
suppress a same-user *refreshed* token, so it wouldn't guarantee the fix) ·
changing `v3Post`'s `state.token ?? cookie` precedence to fix the refresh case
(bigger behavior change, pinned by `v3.test.ts`; the refresh-reinit case is
rare and already broken, so it's out of scope here).

**Note (known wart, not fixed here):** `state.token` shadows the cookie in
`v3Post`, so a same-user token *refresh* updates the cookie but not the
in-memory token API calls use. Tracked for a follow-up; out of scope for this
bug fix.

### D44 — HLS is v3; P2P delivery stays v4 [decided]
Operator, 23.08.2026, after the media demo (#661) landed: "we should do hls in
v3, that is like the one feature that makes this legit legit youtube vs bs" ·
"fuck the peertube stuff! too complicated" · "also creates security questions,
what if people send bullshit shards" · "we NEED to have 'a' platform!!!!" ·
"can leave that p2p one in v4 folder"

**Decided** — HLS transcoding is a v3 feature, not a v4 one. The pipeline:
video upload → in-process ffmpeg worker (dedicated thread, bounded
concurrency) → HLS renditions (360p/720p/1080p) + master manifest +
thumbnails → MinIO → signed manifest + JWT on every segment (bifurcated auth)
→ hls.js playback (Safari native). The document shape is
`transcoding_settings.enabled: true` + variants + thumbnails on the `minio`
type (the v3 schema that already existed, now actually used). P2P delivery
(PeerTube's WebTorrent + P2P Media Loader stack) stays v4. The KB was
reorganized to match: `web10-v3/media/` now holds the full pipeline
(transcoding, streaming, minio-auth-bifurcated, streaming-tension,
why-minio-not-file-types, client-side-transcoding, transcoding-foundation);
`web10-v4/media/` holds only the scale layers (streaming-at-scale,
peertube-p2p-stack). `mobile-transcoding.md` deleted (pre-D41 — the client is
a PWA, not a native app).

**Why:** adaptive bitrate is the difference between "video works" and "video
is legit" — it's the YouTube bar, and it's user-visible at *every* scale (a
3G phone, café Wi-Fi, a desktop on fiber). P2P is the opposite shape: an
*economics* optimization (bandwidth cost scales sub-linearly with concurrent
viewers), not a capability. At v3 audience size there are no concurrent
viewers, so P2P saves nothing and ships a real security surface (untrusted
peer shards — torrent piece-hashing makes corruption detectable, but the
channel is still untrusted input from arbitrary peers) plus NAT/TURN
operational pain, for zero demo value. D20 test — does it make the creator
platform better? HLS: yes, it's the feature that makes the platform a real
video platform. P2P: not until M2+ scale makes bandwidth cost a felt problem.

**Rejects:** client-side-only transcoding as the whole story (ffmpeg.wasm is
a cost optimization — the server always segments to HLS; pre-encoding just
makes the server job cheaper, it's not a free-tier gate) · P2P in v3 (scale
+ security surface + ops pain, no user-visible capability) · native mobile
transcoding (D41: PWA, not a native app) · Celery/Redis as the v3 transcoding
queue (the node targets a one-container deploy; an in-process worker with a
bounded ffmpeg subprocess is simpler and the job interface — in, manifest out
— doesn't change if a node ever outgrows it).

**Supersedes:** the "v3 — No Transcoding" position in the old
`transcoding-foundation.md` (the field existed but was `false`; now video
uploads are transcoded by default).

### D43 — The API runs DB endpoints in a thread pool with a thread-local ClickHouse client [decided]
Operator, 23.08.2026, after the auth popup's "Checking node status..." hung for
seconds on login and login felt "inconsistent — sometimes instant, sometimes 5s,
like ClickHouse is flaky" (it wasn't):

**Decided** — the v3 API endpoints (and the `/ready` health check) are `def`
(sync), so FastAPI runs them in a worker-thread pool, and the ClickHouse client
is a **thread-local** (each worker thread gets its own `clickhouse_connect`
connection, created once on first use). A burst of concurrent DB requests
occupies worker threads, not the event loop.

**Why:** the endpoints used to be `async def` doing a *blocking*
`clickhouse_connect` call. On a single-threaded asyncio loop, each request held
the loop for the duration of its ClickHouse round-trip, so a burst of concurrent
requests (the auth popup fires ~6 on load) **serialized**: total time ≈ the *sum*
of the round-trips, not the max. The `/ready` probe the popup waits on was stuck
in that queue → the multi-second "Checking node status..." hang, and the
"sometimes instant, sometimes 5s" feel (the sum varied with the network). Making
the endpoints sync moves the blocking work off the loop into the thread pool; the
thread-local client means concurrent requests run in parallel without racing on a
shared single connection (a shared `clickhouse_connect` client is not
thread-safe).

**Rejects:** `async def` endpoints calling a blocking client (blocks the loop);
a shared global ClickHouse client (data race under concurrency); an async
ClickHouse client (`get_async_client`) — not needed once the work is off the loop
in a thread, and it'd touch every call site.

**Scale note:** at 100k users the bottleneck moves to ClickHouse itself (and the
HTTP ~6-connections-per-host limit), not the event loop — so a *timing* test
("parallel is faster than serialized") is not a robust local assertion (measured
0.9–1.2× speedup at N=20–60). The concurrency anti-test asserts *correctness*
under a burst (all requests succeed, no cross-user data leak), not speed. See
`e2e/tests/concurrency-torture.spec.ts`.

### D42 — The consent popup is an automatic handshake, not a tap-fest; group contracts are lazy [decided]
Operator, 21.08.2026, after watching the notes demo re-prompt on every return run:
"your all set just doesn't exist anymore, it sends the token and closes the popup,
for you" · "each time there is a request is a distinct popup open" · "the app can
tell if it gets an access denied it's pulling from a group it should have but
doesn't… then the app gives a button to prompt the user to open the popup to
approve the group contract" · "in limitations breed simplicity" · "the success of
the request confirms the group" · "in a social media context, you start doing
stuff to your groups only after you are logged in… the flows better suit the
contracts themselves now."

**Decided** — the return run is zero-friction, by four rules:

1. **One popup per contract, each self-contained** (open → decide → close). The
   single popup holding itself open in a "waiting for more contracts" limbo
   between the app contract and the group contract is deleted. No more one window
   doing two jobs.
2. **"All set" as a *screen* is deleted.** The *detection* ("this contract needs
   no approval") stays — expressed as **auto-complete**: the popup hands back the
   token and closes itself, zero UI. No Close-window button. The button asked the
   user to tap the one thing the popup already knew how to do.
3. **Group contracts are lazy, not proactive.** The app does *not* send the group
   contract on login. It just reads. **A successful read is the confirmation** —
   no popup, no contract. A 403 ("a group I should have but don't") shows a
   button; the click opens a second popup for the group contract. The click is a
   user gesture → `window.open` is never blocked.
4. **The app tells the two 403s apart** — app-contract-missing (→ re-request the
   app contract) vs. group-missing (→ request the group contract) — and shows the
   right button.

**Return-run default:** one zero-UI popup (login/token) → read works → done.
**Zero taps.** First-time setup is two popups (login/app-consent, then
group-consent via the button) — two taps paid *once* to buy zero taps forever
after, and it suits the contracts: the app contract (infrastructure trust, a
one-time grant) is decided at login; the group contract (a social action on your
groups) is decided only once you're logged in and actually touching a group.

**Why:** the one-popup limbo (the popup can't know whether a group contract is
coming, so it stays open waiting) is the root of the all-set dead-end, the
Close-window tap, the messaging hell, *and* the group re-prompt. Self-contained
popups + a lazy group contract delete the limbo and the re-prompt **by
construction** — we never ask for the group unless a read fails. The browser's
popup-blocker rule (a `window.open` must be a user gesture) stops being a
limitation and becomes the design: the group popup is only ever opened from a
button click.

**Rejects:** the stay-open-waiting-for-more-contracts state · "all set" as a
tappable screen · proactive group `contractRequest` on every login (the actual
cause of the re-prompt) · no-op group-contract filtering as the *primary* fix
(band-aid — it is demoted to a nice-to-have edge case inside the group popup,
not the load-bearing wall). The postMessage handshake itself is kept unchanged —
what changes is that each contract gets its own clean window instead of one
window doing two jobs.

**Separate, not subsumed:** D42 fixes *friction*. The *identity* bugs (the popup
acting for its own cookie's user — the red cookie-torture e2e tests: identity
hijack + the "all set" *lie*) are a distinct security fix: the popup must know
who the app is acting for (the opener passes `?as=<username>`) and the SDK must
verify the returned token's user before storing it. D42 + that check together =
a reliable notes app.

### D41 — web10 is a data-policy platform, not a privacy platform; no default E2E [decided]
Reverses D6, D16, D17, D18, D19 and the e2e half of D27. The node is
readable by design. Full reasoning: `thesis.md`.

The old plan treated I4 as "the node operator cannot read your data" and
built toward e2e encryption (phone-as-keychain, wrapped keys, CP-ABE,
MLS). That was the wrong bet for this product, for three reasons:
(1) **discovery** — feeds, trending, search, moderation — requires the
node to read content, so "discoverable" and "hidden from the node" are
mutually exclusive; (2) the real threat to a creator is the platform
*owning* the audience/relationship/revenue and revoking it, not the
platform *reading* public posts (YouTube reads your "private" videos —
that's the norm); (3) **trust here is legal, not cryptographic** — a node
operator who mishandles data can be sued, and you can't sue math.

So: the node stores readable, searchable, auditable data. Access is
controlled by the terms/permission model (I3), not by cryptography. The
value prop is ownership + control + portability + no-shadow-ban, not
operator-blindness. The mobile encryptor app (`mobile/encryptor/`) is
deleted; the client is a PWA.

E2E is not banned — it is not the default and not our job. A user or
third party may build their own e2e layer on the SDK + WebRTC. If a real
creator asks for "my DMs must be cryptographically blind to the node,"
that becomes an **opt-in tier, never the default.**

Rejects: e2e-by-default, phone-as-keychain, CP-ABE/MLS group crypto as a
product feature, "the node can't read your data" as the trust story, and a
native mobile app. The full "what this is / is not" statement lives in
`thesis.md`.

### D40 — Feed + profile PULL directly; discovery board is Discover-only [decided]
Operator, 31.07.2026: "it doesnt have to be on the discovery for me to see
it… if i am on his page, it should hit his service directly. likewise on
the feed, it should hit all the friends directly with get requests. the
thing that should be public discover is only the discover page." And on
the feed architecture: "the feed will have a more solid architecture,
this is the v0! :) kind of whatsappy or something." **Decided:** (1) the
profile wall reads the author's `public_posts` DIRECTLY from their
collection (anon-read whitelisted by the canonical term) — shipped in
1.0.297 (#477, `readUserPublicPosts`); (2) the friends feed PULLS — your
own posts + one direct read per active followee's `public_posts`
(`readPullFeed`, 1.0.298) — replacing the inbox fan-out read path for the
feed v0; (3) the discovery board serves ONLY the Discover/trending/
search surfaces (per D39 it remains the one public cross-user
projection). Consequences: a board-moderated post stays on the author's
profile and in friends' feeds (moderation is discover-only by design);
the inbox fan-out write path (D-post-delivery) is now vestigial for the
feed — left in place, retirement is a later cleanup; "100% delivery" is
told as pull ("they are pulling from their friends"), the marketing page
already dropped fan-out language (1.0.289). Rejects: feed-via-inbox
(fan-out copies drift from the source of truth and break when follows
don't persist); profile-via-discovery (a discover-only takedown ripped
posts off profiles).

---

### D39 — Discovery board is a general projection; READERS pass `services` [decided]
Operator, 31.07.2026: "the discovery board should take an input of the
services, so the frontend can actually ask the discovery board what it
wants… fallout avatar could post its services there — that way apps all
benefit. That is the only means to have trending shit for the public,
right?" Trigger: prod fallout-avatar records ghosted into the social
trending feed as empty posts (30.07). First fix attempt gated the WRITE
side to an allowlist; the operator overrode it — the index is the one
public cross-user read path, so every app must be able to use it.
**Decided:** WRITE side indexes ANY anon-readable service (unchanged);
READ side — all four board endpoints (`/discover/posts`, `/search`,
`/topics`, `/users`) take a `services` filter (comma-separated, URL or
body `query.services`); omitted → default set `("public_posts",
"web10_apps")` so legacy callers keep the posts-only board. web10-social
and marketing-ui pass `services=public_posts`. Moderation (`removed`)
applies per service on top. Rejects: write-side service allowlist (would
have locked non-social apps out of the only public trending mechanism);
per-app discovery indexes (one index, filtered reads, is simpler).
Related: moderation is board-scoped only — profile walls and inbox
fan-out are moderation-immune (1.0.292, #477).

### D38 — Hotjar SaaS for marketing-ui session analytics (override self-hosted) [decided]
Operator, 30.07 rant: "if we havent set up hotjar on the marketing page, we
NEED to!" The standing plan.txt decision was self-hosted PostHog/OpenReplay
(marketing traffic never feeds a third-party SaaS). **Override: Hotjar the
SaaS ships first** because the operator needs it this week and self-hosted
infrastructure cannot be provisioned in the same timeframe. Hotjar is scoped
to `marketing/marketing-ui` ONLY — the platform surfaces (`ui/` +
`marketing/web10-social`) remain recording-free (RADIOACTIVE, unchanged).
The Hotjar snippet loads dynamically from `analytics.ts` via
`VITE_HOTJAR_SITE_ID` / `VITE_HOTJAR_VERSION` env vars; without the site ID,
it is a no-op (dev-safe). The self-hosted PostHog path remains the aspirational
target for later if the operator wants to migrate away from Hotjar — it is
not blocked, just deferred. Rejects: self-hosted PostHog/OpenReplay this sprint
(operational urgency trumps the self-hosted principle for marketing-only traffic).

### D37 — App Store v2 Registration Record Shape & #web10apps Social Projection [decided]
Full spec: `.context/appstore-v2-registration-spec.md`. Summary: the `web10.apps`
collection gains `review_state` (state machine: pending → approved/rejected,
approved → pending_on_change on listing edit), `metadata_version` (monotonic),
`web10apps_post_id` (stable anchor for social projection), and node-hosted
listing metadata (`description`, `icon_url`, `screenshots` — never hot-linked
from app origin). Every approved app projects as a synthetic discovery entry
with `tags: ["#web10apps"]` so the social feed discovers apps as posts. The
product page comment panel and the `#web10apps` thread read the SAME ledger
entries targeting `system/web10_apps/{web10apps_post_id}` — one conversation,
two lenses. Star ratings are `AppRating` schema ledger entries (1-5, per-user
upsert). Gates v2 bite a (product page), v2 bite b (comments + ratings), and
the v2 rewire build.

### D36 — The "your algorithm" knobs belong IN the app's Discover (D20 revisited) [decided]
Operator, 29.07 (screenshot of /trending's knob rack): "the trending page on
the marketing site is amazing! the discover should borrow much more heavily
from it, the knobs to tune your algorithm should be on discover." This is the
D20-revisit sign-off that D-inapp-discover-knobs was gated on. The nuance
that makes it NOT a D20 reversal: D20's chronological guardrail governs the
FEED (the follower inbox — "no algorithm" is the delivery pitch, untouched);
Discover is already a ranked, ranked-by-definition surface, so client-side
knobs there extend "the algorithm is yours" into the app without touching
the delivery story. The feed stays chronological, full stop. What ships:
the /trending card language + controls (presets, KnobRack/RotaryKnob,
powerMean — copied per the verbatim-copies rule, not shared) ported to
web10-social's DiscoverScreen. Rejects: knobs on the chronological feed
(still rejected); a shared knobs package (premature).

**Amendment (30.08.2026, 3.38.0):** the operator lifted the feed reject —
"the feed could have the same sorting knobs as the trending page right? also
the social app should save your feed settings in a web10 service, in the
backend, so it remembers how you tuned your feed." The feed now carries the
same D36 rack (presets + rotary knobs, power-mean re-ranking, client-side —
zero network calls per twist). Two guardrails keep the delivery story intact:
(1) the feed's DEFAULT is the **Newest** preset (pure chronological — the
feed is chronological until the user tunes it; "no algorithm" remains the
out-of-the-box experience, the knobs are opt-in); (2) the knob state is
**deep-linkable** (`?knobs=`, the same encoding as Discover) AND **persisted
to the user's own web10 `settings` service** (a `feedKnobs` field on the
settings doc in the followers group — the same pattern as the existing
settings persistence, 3.25.3). Precedence: URL > saved settings > Newest
default, so a shared link carries its own ranking while the saved tuning is
the remembered one. The engagement signal for the likes/comments knobs is
the ref pattern (one read of reactions + comments over the feed's groups,
counted client-side by `ref_value` — the same pattern DiscoverScreen runs).
The shared-knobs-package reject stands (the rack is still a verbatim copy).

**Amendment (07.09.2026, 3.71.0):** two operator calls — "i have to scroll
sideways, what is the character control? i dont even know what that means"
and "the feed should re rank on api call, not client side." (1) **The
Character knob is removed.** It was the power-mean exponent `p` (Strict→
Extreme) — math wearing a costume with no plain-English concept, and the 5th
knob forcing the mobile sideways scroll. The exponent is now **fixed at the
middle (p = 0, the weighted geometric mean)**: no signal dominates, a post is
scored on the balance of its signals. `character` stays in `KnobState` so the
`?knobs=` encoding + the persisted settings doc keep their 5-field shape (old
deep links + saved tunings still parse); the rack is 4 knobs. (2) **Ranking
moves server-side.** A knob twist is now a **debounced (400ms) re-read**
carrying the D36 power-mean `sort` config — the node (which has computed the
power-mean score in SQL since 3.18.2/3.21.1) ranks across the **full group
membership** and returns pre-sorted results. This is strictly better than the
client-side shuffle: "Most loved · all time" can now surface an old post the
top-50 chronological read never fetched. The Newest preset maps to `sort =
null` (the plain chronological default read — the out-of-the-box feed costs
nothing extra, the delivery pitch survives). A re-read keeps the previous feed
on screen (no skeleton flash per twist). The SDK's `read()` gains the `sort`
option (the API already accepted it). The "feed stays chronological by
default" guardrail is unchanged — only the *tuned* feed is ranked, and now by
the node, not a client shuffle.

**Amendment (11.09.2026, 3.83.0):** operator: "the tune your own feed and
discover should be just recency likes, and comments! the time knob is too
complex… we should just set that to something sensible for the user!" **The
Time knob (the recency half-life) is removed** — the same move as the
Character knob (3.71.0): it was the obfuscated math dial with no plain-English
concept (1h / 4h / 12h / 1d / 7d / ∞). The half-life is now **fixed at the
middle detent — 1 day** (`FIXED_HALF_LIFE_DETEENT` / `FIXED_HALF_LIFE_MS`):
recent posts are weighted but not exclusively, the sensible default for a
social feed. `halfLife` stays in `KnobState` so the `?knobs=` encoding + the
persisted settings doc keep their 5-field shape (old deep links + saved
tunings still parse); the ranking just ignores it (both the client's
`scorePost` and `knobStateToSort` pin it to the fixed value — the same
pattern as `FIXED_CHARACTER_P`). The rack is now the **three signals a user
actually understands: Recency, Likes, Comments** (no mobile sideways scroll).
"Most loved · all time" is unaffected: "all time" is achieved by the recency
**weight** being 0 (no recency signal), not by the half-life — so fixing the
half-life changes nothing for that preset. The node's `PowerMeanSort`
contract is unchanged (`half_life_ms` is still sent, now always 1 day); the
server-side `_power_mean_score` / `_power_mean_score_sql` are untouched.

**Amendment (09.11.2026, 5.13.2):** operator: "in the feed tuner, recency
needs to be much more potent … when i crank it up and have likes and comments
just a little bit it gets dominated by likes and comments. when recency is
cranked up, should prioritize things from today, even the last hour." The
complaint was the math, not the UI: in the weighted geometric mean the
weights are RELATIVE, and a dead weighted signal was floored at 1e-12 —
ln(1e-12) ≈ 27.6 log points, a near-veto — so a fresh zero-engagement post
lost to an old post with a little engagement at ANY recency weight, and the
top recency detent (1.0) was only half the default log-score share anyway
(likes 0.6 + comments 0.4). Two changes, in all five copies of the shared
ranking math (both `powerMean.ts` apps, the shared `feedQuery.ts` detent map +
SQL mirror, the social D73 `feed.ts` SQL mirror, the node's
`_power_mean_score` / `_power_mean_score_sql`): **(1) the Recency detents run
their own steeper scale `[0, 0.5, 1, 2, 4, 8]`** (`RECENCY_WEIGHTS`) — each
step doubles recency's pull; the top detent (8.0) outweighs likes + comments
at their combined max (2.0) four-fold, so a cranked Recency prioritizes
today's posts over a little engagement on older ones, while at the low
detents genuinely viral old posts still win (the knob keeps resolution across
its range; the rack's Recency readout shows that knob's own scale).
**(2) the dead-signal floor is 0.05** (`SIGNAL_FLOOR`), not 1e-12 — a zeroed
weighted signal costs ln(0.05) ≈ 3 log points instead of 27.6: it still ranks
below a real signal, without annihilating the post. Unchanged: detent
indices (0..5), the four presets, `?knobs=` / `#mix=` / persisted-settings
shapes, the fixed 1-day half-life, p = 0, and the node's `PowerMeanSort`
contract (the node consumes whatever non-negative weights it is sent — D60:
the app owns the tuning). The Balanced default is now recency-forward
(recency 2.0 vs likes 0.6 / comments 0.4) — today's posts lead the default
feed.

### D35 — Public media is a COLLECTION (`public_media`), not a flag or a blanket whitelist [decided]
Cross-user media reads are dead today: the `media` service ships with no read
whitelist (web10-social serviceTerms.ts — owner-only), and both
`POST /{user}/read` and the media-records list gate on
`is_permitted(token, user, "media", "read")` (api/app/endpoints/media.py:83,
:101). So a follower can never presign an author's photo, another user's
avatar dies at issue time, and on dev's private bucket (D23) every cross-user
image 403s. D19 Phase C predicted this ("publishing grants audience media
read — public media needs an explicit path"). The explicit path is D30
applied to media: a second service, **`public_media`**, carrying the same
anon-read whitelist `public_posts` and `profile` already carry.

- Upload-confirm accepts a target service (`media` default | `public_media`),
  validated against exactly that two-value allowlist — the body must never
  name an arbitrary collection.
- `POST /{user}/read` (and the records list) accept the same optional
  service and permission-check against the REQUESTED service.
- Public content's attachments (a public post's media, the avatar/banner a
  public profile references) confirm into `public_media`; DM and private-post
  media stay in `media`, owner-only.
- Publishing staged content moves the media records with the post records —
  the same create-in-target + delete-from-source move as D30.

The collection stays the security boundary (I3); the panic button stays one
terms flip. API half is lane item A12; client half (serviceTerms entry,
uploadMedia targeting, resolveMediaRefs passing service) is
D-public-media-client.

Rejects: a blanket read whitelist on `media` (leaks DM/private-post
attachments — D30's media note keeps private media owner-only); a
`public: true` field inspected at presign time (per-record inspection, the
exact mistake D30 kills); proxying public media reads through the API (D14
already rejected the proxy for bandwidth cost).

### D34 — Follows are PUBLIC by default; the follow graph mirrors to the public ledger [decided]
This extends D32 to the follow graph. `followUser` (follows.ts) mirrors to
`/public/entries` with `payload.action='follow'` targeting the followed user —
the exact D32 pattern reactions/comments already use (unconditional; collection-
level terms is the lock; unfollow deletes the entry like `deleteComment`). The
follower count of any user reads from the ledger, not from cross-collection
reads (I3 forbids those). The `Follow` schema is registered alongside
`Reaction`/`Comment` in `feed.ts` DEFAULT_SCHEMAS. The persona seed script
backfills existing cross-follows into the ledger (idempotent, like 1.0.145).

WHY public: follower count is social proof — "a creator page without follower
count is not a creator page" (gauntlet step 6). The alternative (a dedicated
API endpoint aggregating across collections) would require changing the
discovery aggregation in `documentdb.py` to query every user's `follows`
collection, which is O(N) across users and defeats the purpose of the
inbox-pattern read model. The ledger is already O(1) per user.

The panic button is one terms flip: flip the `follows` service to owner-only in
the authenticator's terms editor, or stop mirroring new follows (the ledger
entries are coarse — they only carry username, not private metadata). The
collection-level boundary holds: the `follows` service itself remains
owner-only; only the aggregated follow event is public.

Rejects: a dedicated follower-count endpoint (O(N) across collections);
per-user follower counters on the star record (stale without write-through);
and keeping follows private (the gauntlet bar requires social proof).
The D-number namespace collided: "D21" meant three different things
(quotas, media polish, the studio M0 slice), lane D skipped "D20" to dodge
this file's D20, and D24/D26 mean different things here vs. the lane
queues. Parallel agents resolve references by grep — this was going to
cause a wrong-item pickup eventually. The call: decisions.md keeps the
bare D-nn numbers (32 entries, referenced throughout plan.txt — renaming
them breaks every live pointer); lane/board items use the slug convention
that already existed (D-comments-ledger, D-trending-*, now D-url-routing).
Legacy ticked lane items D21-D25 stay as history; the one-day-old lane
items "D26"/"D27" (23.07) were renamed D-profile-media-refresh /
D-url-routing before anything else referenced them. Never mint a new bare
D-nn lane item (parallel execution.txt rule 4). Rejects: renaming the
decisions (dozens of live references); a DEC- prefix (same churn, and the
short form is the heavily-cited namespace, so the short form goes to the
citations).

### D32 — Interactions (comments, reactions, reposts) are PUBLIC by default; collection-level terms is the lock [decided]
Comments are NOT DMs — they are public discourse attached to a post, not
private correspondence. So the `comments` service ships anon-readable (the
same anon-read whitelist `public_posts` already carries,
serviceTerms.ts:71), and `createComment` mirrors to the public ledger
(`/public/entries`) **unconditionally** — matching `createReaction`
(reactions.ts:35, already unconditional). The public ledger is anon-
queryable (`PATCH /public/entries` is anon-OK, public.py:42), so any web
visitor (the default anon user on any page) reads comments; the trending
feed's comment count (currently always 0 — see D-comments-ledger) goes
live. A second tap removes your reaction; a comment is owned by its
author (delete is author-only per public.py:82).

WHY collection-level, not per-post: this is D30 applied to interactions.
D30 rejected per-record visibility fields because "the permission layer
never looks inside the record" (decisions.md:55-59) — a `private` flag on
a comment cannot be enforced by terms, which key on the COLLECTION. The
earlier draft of D-trending-comments proposed gating the comment mirror
on the PARENT POST's visibility ("mirror only if the post is public") —
that is the same per-record-inspection mistake D30 already killed. If
`comments` is a public collection, the mirror is unconditional; the
lock-down is ONE terms change in the authenticator (flip `comments` to
owner-only), not a per-post branch in the write path.

Per-record permissions is a FUTURE decision, explicitly deferred. The
layered model the operator named (23.07): collection-level = authoritative
but lenient (public by default — one place to lock it all down); individual
POSTS can be configured more privately (public_posts/private_posts/
staging_posts collections, D30); comments/reactions/reposts ride their own
collection's default ("public") and do NOT inherit the parent post's
visibility. The panic button is the authenticator's terms editor — flip
the `comments`/`reactions` service to owner-only and the whole interaction
surface goes dark, server-side, for every post on the node at once.

Rejects the per-post-visibility-gate-on-comments draft I proposed. The
"reactions on private posts leak to the anon ledger" framing I raised is
NOT a bug under this decision — it is the design: interactions are public,
the collection terms is the boundary, and if you don't want interactions
on a private post to be public, you lock the `comments`/`reactions`
collection (one change), not each comment.

### D31 — App Store curation is ALLOWLIST, not takedown [decided]
D16's status note (parallel execution.txt, written 1.0.84) recorded the
operator choosing *takedown* ("a `removed` flag") over *allowlist* ("hide-
until-approved is the stricter optional mode — the operator wants takedown,
not allowlisting"). On 23.07.2026 the operator reversed that: "any app can
register, but i should be able to approve." So:

- `documentdb.register_app` now inserts new entries as `approved: false`
  via `$setOnInsert` (repeat visits bump visits without resetting the
  approval state).
- `db["web10"]["apps"]` records gain an `approved` boolean. Historical
  apps that predate the field arrive as pending (the field is absent) so
  the operator curates them once on first launch — no migration script,
  no auto-approval of legacy rows.
- `get_apps` filters `{"approved": True}`, so `POST /stats` (and the
  marketing-ui AppStore that reads it) only surface approved apps.
- Two new admin-only endpoints reuse `check_admin`: `POST /apps/admin`
  (lists all with a pending count) and `POST /apps/approve` (toggles).
  No `/apps/remove`/`/apps/restore` takedown verbs — unapproving IS the
  takedown. The authenticator's Node Config panel gained an "App Store
  Approvals" card next to the rest of the node's variables.

Rejects the "takedown over allowlist" half of the D16 status note. The
earlier D20 reversal (empty-catalog-would-read-jank → restore-the-store,
since A7 reconnected 208 real users + real apps) still stands; this is
the curation-model sub-decision one level below it. The Node Config panel
also gained the missing config vars (db_url, db_name, algorithm [read-
only, I1], Stripe subscription IDs, s3_use_ssl, logo paths) — and a
diff-based Save so untouched/stripped secret fields are never overwritten
with empty strings (closes the pre-existing "Save wipes secrets" bug).

### D30 — Content lifecycle is a COLLECTION, not a status field [decided]
A post's visibility/lifecycle is expressed by WHICH collection it lives in —
never a `needs_review`/`imported`/`draft` flag on the record. Three tiers,
each a service with its own terms: `staging_posts` (owner-only — imported or
drafted content awaiting triage, discovery ignores it), `private_posts`
(owner-only — deliberately private), `public_posts` (anon-read — public,
discovery-indexed). Publishing / changing visibility = MOVE the record between
collections (create-in-target + delete-from-source, body preserved); safe
because staged/private content is owner-only and unpublished, so no comment or
reaction points at it and the `_id` change breaks nothing. This extends the
existing public/private split (plan.txt:836) by one tier — not a new pattern.

WHY not a field: web10 gates access per-SERVICE. Terms records key on the
collection and cannot read a record's body, so a `needs_review` boolean
CANNOT enforce "only the creator can see this" — the permission layer never
looks inside the record. To make the boundary real you'd need a separate
collection anyway (for terms to bite), at which point the flag is redundant.
The collection IS the security boundary (I3). Bonus: no query pollution (no
surface filters `needs_review != true`), and bulk ops stay instant — "make
everything private" = change one terms record.

Media: blob access is real access control, not URL-secrecy — `POST
/{user}/read` runs `is_permitted(token, user, "media", "read")` then mints a
short-lived presigned GET (api/app/endpoints/media.py:74). `media` is a single
owner-only service, so staged/private media is creator-only, enforced
server-side. The corollary is a real task: because the gate is per-service and
coarse, PUBLISHING a post must also grant its audience read access to the
post's media (public media needs an explicit path — a public-media grant/tier
or a discovery-minted link); it is not automatic.

friends/unlisted deferred honestly: there is no friends graph to gate on yet,
so imported `friends`/`unlisted` content stages as private (safe default —
never auto-expose). `friends_posts` (graph-predicate terms) and `unlisted_posts`
(anon-read terms but excluded from the discovery index = "anyone with the link,
not discoverable" — the correct home for YouTube unlisted, which today
mis-maps to friends) are future tiers this model absorbs by adding a collection.

Rejects: `needs_review`/`imported`/`draft`/`staging` boolean fields on records
(can't gate access, pollute every query, mix triage state with real private
content — the "yucky" option). Prompted by web10-social shipping the
visibility split half-built: the composer sets no visibility (native posts
trap in private_posts, never reach the wall or public), while imports write to
the legacy anon-readable `posts` service (import auto-publishes your whole
history — the opposite of staging). D19 repairs the foundation then builds the
management layer on it.

### D29 — Product pride gates the board: the killer app first, infra parks [decided]
Operator call (22.07.2026): the deployed product is still a shell — the
pieces exist but the whole doesn't hold — while the board kept surfacing
infrastructure-company work (SDK rewrite, MCP, ux telemetry, provisioning).
Reprioritization: web10-social IS the product until further notice. Every
task is judged by one question: "does this make the social app something
the operator opens on his phone, in front of someone, and is proud of?"
The bar is THE GAUNTLET (plan.txt top): 8 end-to-end steps run from a
phone against dev, each encoded as a playwright journey as it passes.
Explicitly PARKED until the gauntlet passes: C2 SDK rewrite, C3 MCP,
C3.5 create-web10, D11 ux telemetry, E4 provisioning, E8 store submission,
docs/knowledge prose beyond fixes. This is D20 (platform first, protocol
second) enforced on the task board, and Priority Zero's successor — its
baseline chain (A7/B6/D16.1/D17) merged, but baseline was never the real
bar; pride is. Rejects: breadth-first lane rotation ("pull the top of any
unblocked lane"), which produced motion without a demoable product.

### D28 — Schema-registry public ledger for flexible interactions [decided]
A shared system collection `web10.public` holds structured public interactions
(reactions, ratings, endorsements, custom events). Any authenticated user can
write; anon can read. Entries reference a **schema** defined in `web10.schemas`.
Schema IDs are `provider.uuid6` — globally unique across federated nodes.
Schema authors can CRUD their own schemas; anyone can read and use them.
Payloads are validated against the schema on write. This gives infinite
flexibility (no hardcoded types) with structure (no schemaless chaos). The
social app caches schemas locally and registers defaults (Reaction, etc.) on
boot. Engagement counts are schema-agnostic: the discovery index aggregates
public ledger entries by `schema_id` and attaches them to post previews.
Rejects: hardcoded interaction types (limits flexibility), schemaless public
data (dev nightmare), blockchain/append-only (no utility for this use case),
and per-record visibility fields (terms + separate collections give bulk
control and per-app permissions for free).

### D27 — Posts are plaintext; visibility via separate collections [decided; e2e-DMs half superseded by D41]
Posts and comments are plaintext on the node by design. They are discoverable,
searchable, and sortable — the node reads content to power discovery feeds,
trending, and search. The `encrypted` field on posts/comments/reactions schemas
is dead weight for those services. (D41 extends this: there is no default e2e at
all — the node is readable by design, and the mobile encryptor that was to back
the DMs-only e2e tier is deleted. "Posts plaintext" here stands and is
reinforced.) The node is the honest broker: it enforces terms, never leaks.

Visibility is controlled by **separate collections**, not per-record flags:
`public_posts` (terms whitelist anon reads, discovery indexes it),
`private_posts` (terms block anon, discovery ignores it). Each collection is
a separate service with its own terms record. This gives bulk control
("make all posts private" = change 1 terms record, instant), per-app
permissions (App A reads public, App B reads both), and zero API filtering
overhead. The social app abstracts this from the user — a visibility toggle
routes to the right collection.

Discovery surfaces only what terms allow anon to read. Rejects: E2E encryption
for posts (blocks discovery by construction), per-record visibility fields
(requires updating N records for bulk changes, adds API filtering complexity),
and treating all data as equally private (the creator thesis requires
discoverability).

### D26 — SDK npm publish stays tag-gated; no auto-publish on merge [decided]
`cd.yml` publishes `web10-npm` to npm on a `v*` tag push (the `npm` job,
gated on `startsWith(github.ref, 'refs/tags/v')`). The operator asked whether
a version bump on merge to `dev`/`main` should auto-publish so the SDK stays
fresh. Decision: keep it tag-gated. Reasons: (1) the SDK is legacy wapi.js
(axios + peerjs, untyped) — the C2 typed rewrite is in flight; auto-publishing
the legacy surface at every merge would drown npm with versions nobody should
install; (2) npm provenance + `--access public` already works; the gate is a
feature, not a bug — it forces a deliberate release decision; (3) the SDK
package.json version (1.0.8) is decoupled from the repo's CHANGELOG versioning
(1.0.x) — auto-publish needs a version-bump step that currently doesn't exist.
When C2 lands, the typed SDK should either bump the major version (breaking
change: drop axios, drop peerjs from core) or publish as a new package name.
Until then, a `v*` tag is the right friction: publish when the SDK is actually
worth installing. Rejects: auto-publish on merge (drowns npm, publishes legacy
surface), and a version-bump-on-merge script (premature for a package about to
be rewritten).

### D25 — DB backend is per-env config, not baked; prod bootstraps on the host mongo [decided]
The node's DB is a config item (`db_url`/`db_name` in `NodeConfig`,
default `mongodb://ferretdb:27017`), and the backend is wire-protocol
compatible either way (documentdb.py speaks to real Mongo OR
FerretDB/DocumentDB — D3). So the DB hookup is chosen PER ENVIRONMENT,
never hardcoded:
- **dev = all-in-one.** The containerized FerretDB/DocumentDB inside
  the stack. Self-contained: one Portainer stack, its own volume,
  clean wipe+reseed (pairs with the C6 persona seed), dev/prod
  parity for everything except the data source. `docker compose up`
  works out of the box on the defaults — the local dev experience.
- **prod = bootstrap on the existing HOST mongo (A7).** It already
  holds the ~208 real users + the original app-store apps and runs
  natively on the box (not a container). Point prod's `db_url` at it
  (host gateway / LAN ip) to go live on real data with zero migration
  risk. This is a config change, not code.
- **eventual: migrate prod into the containerized documentdb** so
  prod is ALSO self-contained + license-clean. Two reasons it
  shouldn't stay on host mongo forever: (1) SSPL — the whole point of
  D3 was that MongoDB's license is a problem for the node-operator
  model; the flagship prod node running real Mongo re-introduces it;
  (2) the host mongo is outside the stack lifecycle (separate backup,
  no compose record). Path: `mongodump` host → `mongorestore` into the
  container (plan.txt already lists the mongo→ferretdb migration),
  then flip `db_url`. Data-only, no app change.

Where config lives: IN THE DB, WordPress-style (wp_options in mysql).
`web10.config` holds the node config doc (`_id:"node"`, `{body:{...}}`),
`web10.jwt_keys` holds the signing keys — `api/app/services/config.py`.
Not a flat file on the data volume (older plan wording said "data
volume"; the real store is the db collection).

The ONE exception, by necessity: **`db_url` itself can't live in the
db** — chicken-and-egg, you need the connection string to reach the db
that would hold it. So `db_url` is bootstrapped from env/stack config
(compose `DB_URL` → `settings.DB_URL` → the pymongo client), and
everything else (provider, policy, S3, stripe/twilio, branding) lives
in `web10.config` and is editable in the panel. This is exactly why
`ConfigUpdate` omits `db_url`/`db_name` and `SetupRequest` takes them
as a bootstrap input — it's architecturally correct, not just a
guardedness choice (and it happens to also be the safe default, since
repointing a live node's DB swaps its whole data identity).

Corollary — the WordPress-style first-run: a node boots into a setup
wizard + config panel where an operator CAN set everything (provider,
DB, S3, policy, stripe/twilio, branding — `NodeConfig` already models
all of it) but sane DEFAULTS mean `docker compose up` just works for a
dev.

### D24 — design.md §3 correction: `web10-social/public/alternative.png` was never the keys mark [decided]
D12 (web10-social level-up) and D13 (marketing-ui rebuild) independently
discovered the same bug while paying the asset debt design.md §3 queued:
`marketing/web10-social/public/alternative.png` — the file design.md's
canonical table names as "the keys mark alone, white on transparent" — is
actually an unrelated line-art illustration of a person playing guitar.
White-on-transparent on a white background renders blank, which is why it
went unnoticed. Decision: derive the real square mark from the existing
lockup (`marketing-ui/public/brand/logo-lockup.png`, formerly
`layouts/images/logo_white.png`) by cropping the keys glyph to its bounding
box and padding to a square — "from existing files," not a redrawn
approximation. D13 generated `.context/brand-assets/` (keys-mark-source-
transparent.png, icon-192/512.png and favicon.ico composited on `#09090b`,
apple-touch-icon.png) for B5 and D12 to apply inside their own directories;
D12 applied them in `marketing/web10-social/public/` (replacing
`alternative.png`, `logo192.png`, `logo512.png`, `favicon.ico`, adding
`apple-touch-icon.png`). design.md §3's table still names `alternative.png`
as the canonical square mark — that entry is now correct again in content,
but the file's provenance (derived crop, not vectorized) should be updated
there by whoever next touches design.md's asset section. SVG vectorization
remains unpaid debt (no bitmap-tracing tool was available in-sandbox).
Rejects: shipping the guitar illustration knowingly mislabeled, and
inventing a new mark from scratch (design.md explicitly forbids this).

### D23 — One design language, dark-first violet, design.md is the law [decided]
The three frontends had drifted into three styling worlds (ui/: light-first
blue Tailwind + inline styles; web10-social: dark shadcn violet; marketing-ui:
Bulma with hardcoded hex), the "shared tokens" existed only as a comment, and
the repo shipped boilerplate as brand — the React atom as logo512.png and
Apple's App Store glyph as hub.png (a trademark problem, not a taste problem).
Decision: a single binding standard, `design.md` at the repo root, that every
agent must read before touching any user-facing surface (gated in CLAUDE.md +
AGENTS.md). Its calls: dark-first everywhere (the only real logos are
white-on-transparent; the creator world — Kick/Twitch/OBS/Discord — lives
dark; D20's bar is Kick/Twitch-grade slick); brand accent is the violet
already in web10-social (#8b5cf6 on zinc #09090b); canonical marks are the
keys lockup (`marketing-ui/.../logo_white.png`) and square keys mark
(`web10-social/public/alternative.png`) — files named `logo*.png` are NOT
logos and get purged; type is self-hosted Inter (UI) + Space Grotesk
(display) + JetBrains Mono (code), never Google-CDN'd; tokens are one
Tailwind v4 @theme block (design.md §13) copied verbatim per app; marketing-ui
migrates off Bulma entirely (already rejected in D22); quality is enforced by
the screenshot test + PR screenshots (desktop + 375px) in design.md §12.
Rejects: per-app palettes, light-first defaults, a shared npm package for
tokens (premature — verbatim copies with a sync header), FontAwesome (CDN
kit = privacy leak; Lucide only), and treating brand assets as "just images"
— shipping someone else's trademark is a legal bug.

### D22 — UI stack: Tailwind CSS + shadcn/ui, replacing rectangles-npm [decided]
rectangles-npm is a homemade layout framework only one person understands;
uis built on it read as engineering prototypes, not products. The replacement
must be boring and mainstream so any frontend dev can contribute, and it must
be themeable from day one because creator nodes wear their brand (phase 4
white-label). Tailwind CSS + shadcn/ui is the pick: native to our Vite +
React 19 + TypeScript toolchain, huge ecosystem, accessible Radix primitives,
CSS variable–based theming (creator branding = swapping CSS vars), and the
design-token layer maps directly to Tailwind's `tailwind.config.css`. The
shared tokens (type scale, spacing, color, radius, dark mode) live in
`ui/src/styles/tokens.css` as CSS custom properties consumed by both the
node's `ui/` and `marketing/web10-social/` (D2.5). Rejects: CSS-in-JS
(emotion/styled-components — runtime cost, SSR headaches, another abstraction),
Bulma (the old vendor we're already ripping out), and any framework that
requires a build-step for theming (creator themes must be hot-swappable CSS
vars, not rebuilds).

### D2.5-stack — web10-social: tailwind v4 + Radix UI + Lucide icons [decided]
B2.5 had not merged when D2.5 started, so the stack pick was made independently
in web10-social. Tailwind CSS v4 (native PostCSS-free, @theme directives),
Radix UI primitives (react-slot, react-avatar, react-dropdown-menu, react-label),
Lucide React icons, class-variance-authority for component variants, clsx +
tailwind-merge for className composition. Dark-first design tokens matching
the existing dark theme. rectangles-npm and @chatscope/chat-ui-kit retired
from web10-social. When B2.5 merged, web10-social was already on the same
stack (tailwind + shadcn was the named default in plan.txt). Rejects: keeping
rectangles-npm (one-person framework, reads as engineering tool not product),
keeping @chatscope (heavy, opinionated, incompatible with the new design
language), waiting on B2.5 (M0 timeline doesn't allow it).

### D21 — User billing is stripped; metering survives as operator-set quotas (anti-abuse), and the money screen is in M0 [decided]
Users are never charged (D5: accounts free, paid by the operator's revenue),
so the legacy per-user billing surface (plans, user subscriptions, per-account
Stripe) is stripped from the product. The metering machinery it rode on
(credits/space, `charge()`, the star-record ledger) is NOT deleted — it is
repurposed as node policy: operator-set per-user quotas, where credits =
rate/abuse throttle and space = storage caps (which also solves the
import-storage-lands-on-the-creator gap). Stripe remains for the creator
economy only (memberships, rails, marketplace). Second half of the decision:
the Studio's monetization-menu screen (the rung-0 cards — memberships,
Amazon tag, direct deals) is an M0 deliverable, because the pitch to
creators is money and the demo video must SHOW the money screen, not
describe it. Rejects: charging end users anything, deleting the metering
code (it's the quota system), and shipping an M0 demo whose economics are
a slide instead of a screen.

### D20 — The proposition is creator ownership + no shadow ban; the killer app stands on its own; lens/customizability cut to later.md [decided]
This is a product for influencers, and largely a story business. The pitch
("THE STORY" in plan.txt) has to land as "oh shit... this is the only way":
(1) you already don't own your audience — 1M subs and the video does 300k;
subs are not delivery, and the reach gap IS the shadow ban, visible in your
own analytics; (2) urgency — AI influencers are arriving in volume and the
algorithm has no loyalty to humans; own your persona and channel NOW;
(3) ownership is the only structural defense: the inbox pattern (fan-out on
write) delivers to 100% of followers BY ARCHITECTURE — it can't be quietly
revoked because it isn't a policy; (4) it's a hedge, not an exodus — the home
base is owned, platforms become distribution; (5) it must be THE COOL THING:
Kick/Twitch-grade slick, never fediverse jank (PeerTube, even Mastodon) — if
it looks like a protest app, the pitch dies on the first screenshot.
Consequences: the killer app must stand on its own as a plain good social app
(post, feed, DMs, media); the feed is chronological + a sort dropdown — "no
algorithm" IS the feed feature and costs zero code beyond the inbox pattern.
Feed customizability, preset lenses, the lens record, and the LLM chatbox are
cut from the roadmap to later.md (<5% of users touch settings; retention
comes from defaults; "the customizable social network" was Ello/Vero's pitch
and it doesn't travel). M0's kill test becomes twenty creator pitches, not a
viral consumer video. D19's BYOK architecture stands ready if the chatbox
earns its way back (promotion bar in later.md). Rejects: "own your algorithm"
as the lead pitch, feed customizability as a launch feature, the
consumer-demo wedge as primary distribution, and fediverse-adjacent
positioning/aesthetics.

### D19 — Chatbox LLM is BYOK-only; the key is a wallet secret the phone beams to chosen apps [superseded by D41]
The phase-8 lens chatbox never runs on operator-paid inference by default: a
free-signup node exposing a server-side LLM endpoint is a free API proxy, and
the abuse lands on the operator's bill — exactly the surprise cost that kills
hobbyist self-hosting. v1 is bring-your-own-key, held client-side
(localStorage) and calling the provider directly from the browser, so the
node never sees the key or the conversation. Presets (chronological, detox,
close-friends) need zero LLM, so the "own your algorithm" pitch works without
a key. Phase 11 graduates the key into the phone wallet: an e2e-encrypted
record (ciphertext on the node, portable like everything else) that the phone
beams only to the web10 apps the user picks at provisioning — the keyring's
`agent:lens-llm` naming already anticipates this (D18). True revocation is
rotating the key at the provider; device revocation only stops future
provisioning. Node-provided inference may return later as an operator OPT-IN
with hard per-user caps, never the default. The LLM's web10 token stays
scoped to the lens service regardless (I5) — who pays for inference is
independent of what the token can touch. Rejects: operator-pays-by-default,
proxying chat through the node, storing the key as a plaintext record, and
routing every chat call through the phone (D15: the phone is the root of
trust, not a proxy).

### D18 — The keyring is generic like the record model: named keys, a small closed verb set [superseded by D41]
The same discipline that made `{service, body}` survive: no hardcoded schema.
Audiences are user-named keys (any string — a circle, a single record, an LLM
agent, an HLS stream), minting is one cheap call (HKDF from the master seed),
and principals are **public keys, not usernames** (humans bind on top via the
key manifest + signatures), so grantees can be friends, devices, agents, or
things that don't exist yet. One composability rule does the heavy lifting:
wrap targets are pubkeys OR other named keys — which makes membership, nested
circles, and backup (seed wrapped under a passphrase key) the *same verb*.
The verb set is small and closed: mint / rotate / wrap / unwrap / encrypt /
decrypt / sign / verify / list / handout; revoke is a **composition**
(terms-drop + rotate + rewrap), not a primitive. Everything the keyring
persists is an ordinary `{service:"keys"}` record, so terms/CRUD/portability
apply unchanged and the node grows zero key-specific endpoints. Every wrapped
blob carries `{v, suite}` ids for crypto agility. Scope guard: keys do keys,
not policy — no roles or ACL language inside grants; authorization stays
terms (node) + possession (crypto). A futureproof checklist in plan.txt
phase 11 gates the design review. Rejects: enum'd circle types,
username-bound grants, a backup-specific subsystem, unversioned wire formats,
and a policy DSL inside the keyring.

### D17 — Crypto suite is pinned to boring standards; no blockchain, no invented crypto [superseded by D41]
E2E encryption (phase 11) assembles existing, audited primitives: X25519 +
Ed25519 (identity/devices, HKDF-derived from one master seed), HPKE (RFC 9180)
for wrapping keys to people, XChaCha20-Poly1305 for content, Argon2id for
passphrase-wrapped backups, and Signal-style QR safety numbers for optional
verification. MLS (RFC 9420) is the pre-chosen graduation path when group
size/churn outgrows pairwise wraps. Explicitly rejected: anything web3-shaped
(chains, tokens, "decentralized key registries"), hand-rolled ECDH (the
secp256k1 experiments in `sdk/src/wapiencrypt.js` are a seed, not a
direction), and cryptographically self-expiring keys (without trusted
hardware on every reader they don't exist — timed access is the node's job,
see D16).

### D16 — Revocation is layered: node gating (instant) + epoch rotation (forward) [superseded by D41]
Sharing is by **audience keys with epochs** — a symmetric key per circle per
epoch, HPKE-wrapped to each member's public key and stored as a signed,
terms-gated **grant** record in the owner's collection. Revoking someone is
two enforced layers plus an optional third: (1) node layer, instant — terms
drop them, so they can't fetch ciphertext or presigned URLs anymore; (2)
crypto layer, forward — bump the epoch, rewrap to everyone-but-them, so all
future content is unreadable to them even if they obtain ciphertext; (3)
optional lazy re-encryption of history. Epochs are independent random keys
(a derivable hash chain would let old epochs compute new ones). Timed access
= an `expires` field on the grant, enforced by the node's `is_permitted`
machinery + 30–60s presigned URLs (D14); the sensitive tier (live handout
from the phone) gives true real-time control. Honestly stated limit: no
system can make someone un-know a key or unsee content they already
downloaded — Signal/WhatsApp/MLS rotate forward rather than pretend, and so
do we. Rejects: per-friend-per-post wrapping (no revocation unit), DRM-style
expiring keys, and re-encrypt-everything-on-every-unfriend as a requirement.

### D15 — Multi-device: phone is root of trust, companions are linked, traffic never proxies through the phone [decided]
The WhatsApp Desktop model. The phone (wallet) holds the master seed and
identity key; a laptop generates its own device keypair and is provisioned
ONCE over a P2P WebRTC channel (QR pairing secret so the rtc signaling
server can't MITM; rtc stays untrusted by construction). The phone signs a
**device cert** {device pubkey, id, expires} with the identity key and syncs
current audience keys — after linking, the companion encrypts/decrypts alone.
Day-to-day reads/writes on a laptop never route through the phone; the phone
is only in the loop for root operations (link, revoke a device, epoch bumps,
live-handout tier). Device revocation = signed revocation in the key
manifest + epoch bump; any linked device can bless a replacement phone, so
lost phone ≠ lost life. Rejects: phone-as-proxy for all traffic (kills
availability and battery, the original phase-11 sketch implied it), and
server-side device provisioning (node could insert readers).

### D14 — Media reads use per-request presigned URLs with tight expiry [decided]
S3-class stores can't express the terms model per object (bucket policies are
bucket-level, object ACLs are coarse and deprecated). Rather than proxy every
media read through the API to get live terms enforcement, the media service
checks `is_permitted` **at issue time** and returns a presigned URL that is
issued fresh on every read, expires in 30–60 seconds, and is logged on
issuance. This consciously accepts a gap: a presigned URL is
check-once-then-open until expiry — terms revocation inside that window is
not enforced. The window is the safety net, and it's tiny. Rejects: streaming
all blobs through the API (node becomes a media proxy — bandwidth and scaling
cost); a per-request auth proxy in front of S3 (rebuilds the media CRUD
surface we're avoiding). If a real threat model demands live revocation
later, the proxy option remains open as a tightening, not a redesign.

### D13 — Media fits the record abstraction; "service" stays the namespace [decided]
`/{user}/{service}` keeps meaning "a data namespace in the user's collection"
— it is not a running service, and media does not change that. The media
service (a literal running service) gets no new URL hierarchy: uploads and
reads are gated by the same `is_permitted` machinery against
`service="media"`, and each blob's metadata is an ordinary
`{service:"media", body}` record in the owner's collection, so terms/ACLs,
portability, and the user-owns-the-policies story apply to media with zero
new concepts. Rejects: restructuring URLs to `/{user}/{service}/{collection}`
(breaks every existing route and app for a naming itch); renaming "service"
(same churn, no capability gained). If the namespace word still grates later,
that's a docs/glossary fix, not an API fix.

### D12 — Repo trio: api / ui / marketing/marketing-ui; docs live in marketing/marketing-ui [decided]
`home/` + `docs/` merge into **`marketing/marketing-ui/`** — web10 Inc's website as one
site (landing + dev docs, one build), because docs are a key part of a SaaS
marketing site. With phase 2's auth2→`ui` rename, the repo reads clean:
`api` (the node), `ui` (the node's admin/consent surface), `marketing/marketing-ui`
(Inc's site). Everything stays in this monorepo by choice — one dev, atomic
commits — multi-repo is a later option, not a goal. Doc surfaces split three
ways: generated OpenAPI ships with the api (every node self-documents),
protocol spec + conventions stay in-repo as versioned markdown/JSON Schema
(the conformance suite tests those files), the rendered docs site is
presentation inside marketing/marketing-ui (js-native framework: Starlight or
Docusaurus). Rejects: docs inside the node's `ui` (ships Inc's content with
every node); hosted SaaS docs (off-message for a self-hosting product);
separate marketing/docs repos now.

### D11 — Killer app is first-party, in this repo (not a separate repo) [decided]
The social app is the **default lens**: it ships with every node, renders the
operator's ad slots, and embodies the conventions doc. Building it is how the
protocol (aggregate, inbox, lens record) gets discovered, so schema+api+sdk+app
need atomic commits. Lives in `social/`. Demo apps (crm/mail) → `examples/`,
kept in-repo but out of the default compose. Third-party apps stay external —
that's the protocol working. Rejects: apps-in-a-separate-repo (breaks atomic
protocol changes and denies the node a built-in experience).

### D10 — Anti-abuse (phone requirement etc.) is node policy, not hardcode [decided]
Hardcoded phone-required signup is extreme for a small node, reasonable for a
huge one. Signup gates (open/invite/approval/beta/email/captcha/phone) become
a per-node config in the setup wizard + admin panel. Recovery must not assume
SMS. Rejects: one global abuse posture baked into the code.

### D9 — Developers get sandboxed aggregation, not just 4 CRUD verbs [decided]
4 CRUD ops is too weak to build real apps on. Mongo queries are structured
JSON (not string-injectable), so allow (nearly) the full query language and
make it safe by: prepending `$match{service}`+`$replaceRoot` so pipelines
can't escape scope, allowlisting stages, denylisting JS-exec and
cross-collection stages, and capping resources. Rejects: staying at 4 verbs
(bottleneck), and raw unrestricted queries (injection/scope-escape risk).

### D8 — Security invariants are end-to-end and machine-enforced [decided]
Five invariants (I1–I5 in the v3 KB) must hold every phase; the conformance
suite tests them so they can't silently rot. Prompted by finding the
federation bug (D7). Rejects: security as a one-time checklist.

### D7 — Federation switches HS256 → RS256/EdDSA + JWKS [decided, in-progress]
CONFIRMED BUG: with symmetric HS256, providers can't verify each other's
tokens, so the code trusts a token's own unsigned `provider` claim + a bare
remote 200 (spoofing + SSRF). Fix: asymmetric signing, per-node keypair,
public keys published at a well-known JWKS URL, offline verification — the
OIDC model. Dual-verify during migration, then drop HS256. Rejects: the
call-the-remote-and-trust-200 scheme.

### D6 — E2E encryption: phone is the keychain, two modes [superseded by D41]
Node stores ciphertext; keys live on the user's phone (secure enclave).
Default **wrapped-key mode** (keys wrapped to each friend's pubkey, stored;
friends decrypt without your phone online — scales to thousands of friends).
**Live-handout mode** (key handed out P2P per read) for the sensitive tier.
Key backup is passphrase-wrapped and escrowed with a party separate from the
node (**trust splitting**). Rejects: server-side key custody; phone-online-
required-for-every-read as the only mode.

### D5 — Monetization: influencer nodes, free accounts, 3% rail [decided]
Creators run nodes and monetize (sponsorships/routing); marketing revenue
subsidizes free user accounts; web10 takes ~3% of revenue flowing through its
rails (Square-like, in-the-flow-of-funds, not a self-reported license). Ads
are operator-owned records — curated by architecture; works at audiences of
100 (affiliate/direct) before any ad network. Rejects: user subscriptions as
the primary model; programmatic ad networks as the foundation.

### D4 — Positioning: "WordPress for social media/streaming" [decided]
Open self-hostable software + a managed-hosting/rails company (the Automattic
shape). The customer is the creator/publisher, not the end user — sovereignty
rides along invisibly. Rejects: leading the pitch with crypto comparisons
(early web10 framing).

### D3 — DocumentDB/FerretDB as the open DB backend [decided]
Keep the Mongo document model + wire protocol (load-bearing: web10's API IS
Mongo query syntax), but support FerretDB/DocumentDB so nodes aren't tied to
MongoDB's SSPL (a real risk for the node-operator business). pymongo connects
unchanged; mostly a `DB_URL` change. Atlas stays a supported option. Audit
`collstats`/`dbstats` (metering) on FerretDB. Rejects: relational stores
(force a central schema — impossible here); Mongo-only (license risk).

### D2 — Modernize the toolchain first (phase 0) [decided]
Stack is ~2019 (FastAPI 0.68, pydantic 1, PyJWT 1.7, React 16/CRA, no TS,
913 dependabot alerts). Move to uv (python) + Bun/Vite/TypeScript (js) before
building features, so everything lands on modern ground. Rejects: building
new features on the old stack.

### D1 — Parallelize execution into 4 lanes for Conductor [decided]
Work splits into api / ui / greenfield-services / docs-apps-mobile lanes with
directory ownership, fed by a wave-0 test seatbelt. See `parallel
execution.txt`. Rejects: linear single-branch execution (too slow for the
scope).
