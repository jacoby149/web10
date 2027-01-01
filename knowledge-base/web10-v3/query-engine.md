# The Flexible Read (Query Engine)

[implemented, current v3] · **the API -> ClickHouse authorization boundary is wired** — see
`safe-query.md` (how API-generated access-filtered CTEs + AST redirection work and why the
guarantee holds; code in `api/app/v3/services/safe_query.py`). The caller
writes a ClickHouse `SELECT` over service names; the node compiles it through
the engine and runs it. Exposed as `POST /v3/query` + the SDK's `w.query()`.
This doc is the wider discussion: how far to take the power (joins,
aggregations, raw SQL), the query-language fork (resolved: SQL subset), and
the phasing.

**Read the tense.** The JSON documents and `ref_value` column below are current
implementation, not a shipped replacement. D116 is DECIDED; D117 is MEASURED
and rejects maximal payload decomposition. Their [canonical decision map](db/design-revolution.md)
does not claim a production migration. Earlier design alternatives remain
labelled discussion, not a second description of the implemented SQL interface.

**Making queries fast** is [fast indexes](indexes.md): tables such as `posts.newest`
that any app can query here.

How far do we let an app query the node? v2 let an app run any Mongo query
inside a user's collection. v3 has one shared ClickHouse table and group-based
authorization. This doc discusses how to restore v2's query power —
flexible filters, **self-joins across services**, aggregations — without
breaking group authorization at the API -> ClickHouse boundary.

## The Problem

**v2 (Mongo):** each user had their own collection. The app ran any Mongo query
inside it — `db.posts.find({ ref: X, tags: Y })`, projections, aggregations.
The API authorized app access per user collection before querying MongoDB.

**v3 (ClickHouse):** one shared `documents` table. API -> ClickHouse reads are authorized by **groups**
(`doc_groups` + `group_members` + roles). The current read is a fixed shape:

```
documents JOIN doc_groups WHERE group_id IN (readable groups)
```

No arbitrary filters, no joins, no aggregation beyond the power-mean ranked
read. The `ReadDocuments` model even has a `match: dict` field that is **never
wired** — the filter layer was intended and stopped.

The gap: v2 apps queried their data flexibly; v3 apps can't. We want that power
back — "let people do anything" — but secure: a caller only sees docs in the
groups they can read.

## The API -> ClickHouse authorization boundary (the invariant)

The API -> ClickHouse authorization boundary applies the **group-membership JOIN**, not merely a column predicate:

```
documents d
  JOIN doc_groups dg   ON d.doc_id = dg.doc_id
  JOIN group_members gm ON dg.group_id = gm.group_id
WHERE gm.member_key = <reader>
  AND gm.role grants readAll on <service>
```

It is **dynamic** (membership changes over time) and **JOIN-based** (not a
simple `WHERE col = x`). That one fact drives the design:

- **ClickHouse RLS / account permissions don't fit.** RLS is for static row
  predicates. "Docs in the groups I'm *currently* a member of with readAll on
  this service" is a moving JOIN a per-user ClickHouse role can't express. The
  API -> ClickHouse authorization cannot be delegated to that static account model.
- **Raw SQL passthrough is unsafe.** Give an app raw ClickHouse and it drops
  the group JOIN and reads everyone, bypassing API -> ClickHouse authorization.

**The API supplies the API -> ClickHouse authorization restrictions; the app cannot write or remove them.**
The API is the gatekeeper; ClickHouse is the execution engine (run as one
service account with full table access).

## The Design: a Constrained Query Compilation Layer

The read endpoint accepts a **structured query spec** (not raw SQL). The API
validates it against a schema, compiles it to parameterized ClickHouse SQL, and
**always injects the group-membership filter on every table, alias, and
subquery the query touches.** The caller controls the shape; the API controls
authorization of the SQL sent to ClickHouse.

**What the caller (app) can specify:**
- **service(s)** — which collections to read (gated by the app contract:
  `readAll` on each).
- **filters** — `ref_value = X`, `ref_value IN (…)`, `body.text LIKE …`,
  `tags ∋ Y`, `created_at > T`, …
- **joins** — self-joins on `documents` across services. Each joined alias gets
  its **own** group filter (a join can't be used to reach a group the caller
  can't read).
- **aggregations** — `count()`, `group by ref_value`, `sum`, … (the
  `get_ref_counts` shape, generalized).
- **sort / limit / offset** — bounded (max limit, query timeout).

**What the caller cannot do:**
- Remove or override the group-membership filter (always injected).
- Read a service the app contract doesn't grant `readAll` on.
- Touch a table other than `documents` + the bridge tables (`doc_groups`,
  `group_members`, `group_contracts`).
- Run DDL/DML (read-only).
- Run an unbounded query (limit + timeout enforced).

**The self-join power is the payoff.** An app joins `documents` (service
`posts`) to `documents` (service `comments`) on `ref_value = doc_id`, and to
`documents` (service `media`) on the media ref — all with API -> ClickHouse group authorization.
"Join documents of one service to documents of another" is exactly what
ClickHouse is for, and it stays safe because every alias carries its own group
filter.

## Why Not the Alternatives

- **ClickHouse account permissions / RLS** — doesn't fit a dynamic JOIN-based
  authorization rule (above). The API's compiler controls SQL sent to ClickHouse.
- **Raw SQL passthrough** — unsafe (the caller drops the group filter).
- **Fixed read shapes only** (the current model, one shape at a time) — safe
  but doesn't reach "do anything"; every new shape is a new endpoint. The
  compilation layer generalizes it.

## Phasing

1. **Done — the `ref_value` filter.** `ref_value` / `ref_value IN (…)` on the
   group read, routed through the engine. Fixed the social-app + trending-page
   engagement reads.
2. **Done — the full engine.** The caller writes a ClickHouse `SELECT` over
   service names; the engine compiles it (access-filtered CTEs + block/sharing/hidden)
   and runs it. Exposed as `POST /v3/query` + `w.query()`. Filters, joins,
   aggregations, subqueries, and caller CTEs all work — the "do anything"
   power, safe because the raw tables are unreachable.
3. **Done — joins + aggregations.** The self-join power (the payoff): an app
   joins `posts` to `comments` on `ref_value = doc_id`, aggregates, sorts — all
   with group authorization on the API -> ClickHouse query.
4. **The prepare pass (read + resolve).** The engine optionally **mints** the
   result rows after the SELECT — presigned media URLs, per-reader HLS sigs,
   ad attachment, and the author's face — so a single `w.query()` returns
   **render-ready** rows, not raw docs. This is what lets an app express its
   whole feed as *one* query (the 267-requests-in-one) with **no bespoke
   endpoint** (D73: the social feed retires `POST /v3/feed`). See
   [The Prepare Pass](#the-prepare-pass-read--resolve) and
   [The Feed as a Query](#the-feed-as-a-query-the-reference-example).

## Performance bounds (enforced)

- **Max rows.** An unbounded query gets `LIMIT 1000` appended server-side
  (`build_safe_query(max_limit=…)`); a caller-supplied `LIMIT` is honored as-is.
- **Query timeout.** `max_execution_time = 10` is passed to ClickHouse.
- **The access-filtered CTE defines the readable data set.** It restricts returned
  content to the caller's readable groups. This logical authorization rule does
  not guarantee physical scan pruning or arbitrary-query speed (D120, PRINCIPLE).
- **Per-user rate limiting (D65, v1).** `/v3/query` is rate-limited per user,
  keyed on the verified `user_key` from the token (not IP — the node sits behind
  a proxy, so XFF is spoofable; D49). In-memory, per-worker (the recovery
  idiom); a user over budget gets a 429. This is the abuse-prevention bound —
  **origin/app approval is curation, not app -> API authentication** (D64): a scripted
  caller forges `Origin` freely, so the node can't rely on it to stop abuse. The
  app -> API authentication uses the user's token and app contract (user-centric).

## Readable-set resolution: the per-group vs. batched cost (the access layer's scaling)

The D58 read gate (`readable_groups`, the `readable` phase in the query
telemetry) is the part of the engine whose cost scales with **K = the number
of candidate group contracts** in the reader's readable set for the query —
not with node size. Two implementations exist with identical semantics
(order-preserving; a group is readable iff the principal is a member, or — for
a real principal — the group's `anyone`/`authenticated` grant allows `readAll`
on the service):

- **Per-group** (`readable_groups`, `clickhouse.py`): a Python loop, one
  `can_read_group` per candidate group. Each `can_read_group` is a membership
  lookup **plus**, for non-members, an `effective_role_perms` lookup — so the
  phase is **O(K) ClickHouse round-trips from Python**. Correct first; the
  docstring names the batched variant as the fast-follow for high-fanout feed
   reads. Kept as `readable_groups_per_group` for explicit rollback/reference.
- **Batched** (`readable_groups_batched`, `clickhouse.py`): resolves the whole
  candidate set in **three batched queries** (the principal's active
  memberships among the candidates; the reserved public-class member rows
  among the candidates; the role definitions for the candidate groups) and
  merges them in Python. Same dedup rule as the read path (latest row per
  (group, member) wins, tombstones included, then `deleted = 0`); unknown
   non-members need a live role contract. Existing active memberships grant reads
   before contract lookup, including the existing orphan-membership case. At most
   **three round-trips per byte-bounded chunk per service**, not constant database
   work regardless of K. Chunks conservatively budget escaped UTF-8 literals
   below ClickHouse's default query-size limit; one exceptionally large ID uses
   the scalar reference and retains its pre-existing server limit. Candidate
   order/duplicates are restored after chunk results are combined.

**Production selection:** `readable_groups` uses `READABLE_RESOLUTION_MODE`,
`batched` by default or `per-group` for explicit rollback. This shared helper
covers generic document reads, content views and the ordinary query path; the
People directory's explicit batched call remains explicit. Invalid settings fail
startup without printing their values. When all candidates have current principal
memberships, batching returns after **one** membership query per chunk (also K=1); empty
input executes none. This avoids inventing a small-K cutoff or caching grants.
Non-members still go through the current class/service role checks. App contracts,
authentication, document scoping and fresh permission checks are unchanged.
These source defaults are not evidence of a production deployment.

**The cost that matters is round-trips, not language.** The phase is
I/O-bound (waiting on ClickHouse metadata), so the per-group vs. batched
choice — an *algorithm* decision — dominates any language constant. The
batched variant is the fix for high-K personal feeds (K = the reader's
following count); the discover feed is K=1 (one board group, `feed.ts`
`readDiscoverFeed`) so its readable cost is flat by design, not by engine
speed.

**Measurement seam (the paper's evaluation).** The query telemetry
(`[query] … timing_ms …` in `run_query`) already times the `readable` phase
separately from `compile` and `execute`, which is what the access-control cost
function experiment needs. The experiment (see
`research/digital-ocean-thinking.md`, the three-line ablation) measures the
policy layer (auth → app_contract → candidates → readable → group_meta →
compile → serialize) with `execute` held out, and plots the **per-group vs.
batched** `readable` cost against K so the figure shows the bottleneck and the
fix on one chart.

**The three evaluation flags (landed, test-mode, default OFF).** The seams the
experiment drives are env flags in `settings.py`, read by `run_query`; all
default OFF so production behavior is unchanged unless one is set:
- `QUERY_EVAL_STUB_EXECUTE` (+ `QUERY_EVAL_STUB_ROWS`, default 20) — **line C**:
  return a fixed N-row synthetic result instead of running the compiled SQL,
  isolating the policy layer from the engine.
- `QUERY_EVAL_NO_POLICY` — **line A**: skip readable-set resolution + the
  access-filtered CTE scoping (run the caller's SQL unscoped) — the credited
  ClickHouse baseline the causal overhead (B−A) is computed against. It also
  exempts the D42 explicit-group membership 403 (the baseline is unscoped by
  definition).
- `QUERY_EVAL_READABLE_MODE` (empty by default; explicit `per-group` or `batched`)
   — query-only research override of the production resolver selection. An unset
   override follows production; explicit per-group always calls the reference
   loop, not the now-configurable production helper.

These are **test-mode only**: A bypasses API -> ClickHouse read authorization (I3), and C returns
synthetic rows, so neither may be enabled on a public node. The production
algorithm setting never enables either flag. Tests pin ordinary default batching,
explicit rollback and research precedence; the read-gate parity record is
`knowledge-base/security/scans/2026-11/readable-resolution-default.md`.

## Group scoping (deferred)

How a caller scopes *which* groups a read touches. Today: explicit group IDs,
or the client computes the set (the feed is "my groups minus discover"). The
`ref` filter works with that — no schema change needed.

**Deferred: server-side categorical scoping** (`groups: 'communities'`,
`groups: 'followers'`). When a real app asks for "my communities, not my
DMs," the node must resolve a category to group IDs. Two mechanisms, both
parked until an app needs it:

- **`kind` enum on the group contract** — closed, node-known, set at creation
  (`discover` / `followers` / `dm` / `community`). For *scoping*: exact and
  non-gameable (`WHERE kind = 'community'`). D60-compliant if the platform
  stores the app's label without interpreting it. Retires the fragile
  ID-convention parsing (`isFollowersGroup`, `isDmGroup`, …) when it lands.
- **A `group_tags` table** — open, user-set, for *discoverable-by-tag*
  ("groups tagged #chess"). Not for scoping: an open set is fuzzy and
  gameable (a user could tag their own group `community` to match a filter).

Neither is needed for the `ref` filter. Build the `kind` enum only when the
first app asks for categorical scoping; add tags only when an app needs
discoverable-by-tag.

## The Prepare Pass (read + resolve)

The engine runs a **SELECT** — it returns raw rows. But a rendered feed needs
more than rows: each post's media needs a **fresh presigned URL**, each
transcoded video needs a **per-reader HLS sig**, each doc may carry a **pinned
ad + node ad**, and the author needs a **face** (profile + avatar URL). Today
those minting passes live on the read endpoints (`/read`, and the now-retired
`/feed`) as post-query transforms. The prepare pass moves them **into the
engine**, so a single `w.query()` returns render-ready rows.

**Query-result -> capability-minter authority (currently incomplete).** The prepare pass mints
*capabilities* (a presigned URL grants access to the media; an HLS sig grants
access to the stream). A capability-minter on a query surface is only as safe
as the API -> ClickHouse authorization and canonical provenance checks that feed it:

- Access-filtered CTEs authorize input documents, not arbitrary output projections.
  Literal/expression aliases can fabricate `posted_by`, `author_key` and `body`.
   The previous prepare pass treated these fields as canonical documents. An
   offline real-compiler/HTTP/signer reproduction issued a synthetic foreign-key
  capability, including without a token; SQLite substitutes for the table-free
  SQL execution. Actual ClickHouse execution remains unverified. See
  [H01 prepared-owner evidence](../security/scans/2026-10/h01-query-owner-proof.md).
- Namespace checks constrain keys against their supplied owner; they cannot
  establish that owner's provenance. Before claiming no escalation, preparation
  must bind capability-bearing fields to canonical documents through the current
  reader/service/app/group/visibility gates. Checking only an output doc ID while
  retaining caller-selected owner/body is insufficient. Face/ad authority needs
   its own binding. The local carrier repair now re-reads document-shaped rows
   through server-written safe queries over the original readable service/group
   sets. Canonical body/uploader/ad preferences replace projections before minting;
   supplied inline ads are dropped. Missing or ambiguous canonical identity denies
    the request. Face requests now have independent local canonical binding;
    attached-ad loader authorization and connected verification remain OPEN.
   Ordinary unprepared SQL, joins, aggregates, public reads and cross-user media
   remain intended behavior. See the [repair receipt](../security/scans/2026-10/repair-h01-query-carrier.md).
- Media / HLS / ads / face are **universal** primitives (D44 / D49 / D55 /
  D57), not social. Baking them in keeps the engine generic — a messaging app
  rendering media, or a notes app with attachments, gets the same pass.

**The shape.** `w.query(sql, { groups, prepare })`. `prepare` is an optional
spec of which passes to run on the result rows:

```
prepare?: {
  media?: true,   // presign the row's body.media_refs (author-scoped) + mint
                  // per-reader HLS sigs for transcoded video
  ads?:   true,   // attach the pinned ad (ad_mode/ad_target) + the node ad
  face?:  { bodyField, mediaField, authorColumn?, urlField? }
          // mint the author's face: presign <bodyField>.<mediaField>,
          // author-scoped to <authorColumn>, set <urlField> (default
          // 'avatar_url'). For a query that JOINs the author's profile
          // service, this is the avatar.
}
```

**Shape coupling — how the engine knows what to mint.** A query can return any
shape, but the passes need to find the doc's `body.media_refs` + `author_key`
(+ `ad_mode`/`ad_target` for ads). Two rules, in order:

1. **Duck-type default.** If a row carries `doc_id` + `author_key` + `body`,
   the `media`/`ads` passes first re-read its canonical capability-bearing fields,
   then mint `body.media_refs` / `ad_mode` / `ad_target`. This is the common case (the feed: `SELECT p.*, …counts…`) and
   needs zero config. A row without those keys (an aggregate, a non-doc join
   column) is skipped — the pass no-ops on it.
2. **Explicit `face` spec.** The author's face lives in a *different* body
   (the JOINed profile), not the row's `body`. The caller declares where:
   `face: { bodyField: 'profile_body', mediaField: 'avatar_ref', … }`. Generic
    (any app's face service) and explicit (no magic).

   Face preparation treats the projected author/ref only as a lookup request.
   Before minting, fresh safe-query reads over the original readable services
   and groups establish that an authorized canonical body contains the exact
   requested media-field/ref pair for that author. Derive the media uploader from
   that canonical document (`posted_by or author_key`), never from projections.
   Grouped canonical uploader sets are combined across services before signing;
   an ambiguous uploader yields no face. Exact tuple matching and UTF-8 hex
   literals keep opaque field/author/ref values intact through SQL round trips.
   This does not require a face doc_id or infer one from the carrier post ID;
   standalone people/group faces and joined profiles keep their current shapes.
   Missing, ambiguous or failed authority degrades to no face, not owner-only
   reads or unrestricted profile lookup. `urlField` must be a new output column:
   source/existing-column collisions return 400 from face preparation rather than
   deleting data or retaining projected output URLs. The original SELECT and any
   carrier preparation precede this check. No app service/face field is hardcoded.
   [Local repair evidence](../security/scans/2026-10/repair-h01-query-face.md)
   uses DB doubles; actual ClickHouse tuple/aggregate execution and connected
   person/group rendering remain unverified.

**Engine change:** the access-filtered CTE's exposed columns include `posted_by`
(the uploader for group-authored documents), `ad_mode` +
`ad_target` (the ad-attach pass reads them off the row) and `group_id` (the
group the doc row belongs to — the join key for group metadata; a doc in N
readable groups surfaces N rows, one per group, each carrying that
`group_id` — the multi-group shape is inherent to the doc_groups JOIN, and
every exposed group is one the reader can already read, so no I3 leak).
Everything else —
`resolve_media_urls_in_docs`, `_mint_hls_manifest_urls`, `attach_pinned_ads`,
`attach_node_ads` — is reused verbatim; the prepare pass is a thin orchestration
over the existing functions, applied to the query's rows.

**What it is not.** Not a second HTTP request: SELECT, canonical reads and mint
remain one API call. Canonical reads add one database query per nonempty readable
service; connected multi-service latency remains unmeasured. Document-shaped
prepared projections receive canonical fields, not caller-transformed body/owner
values. A concurrent hide/deletion can fail the entire request closed. Not
social-specific (the passes are universal; the `face` spec is caller-supplied).

**Exact-ID preparation optimization.** Canonical media/ad reads may supply an
internal per-service document-ID restriction to the safe compiler. Apply it to
both document and attachment histories before ranking: `doc_id` belongs to both
partition keys, so every version of each requested identity remains eligible.
Keep the outer exact-ID predicate, current readable groups, post-rank deletion,
visibility filters and ambiguous-author/service denial. IDs request a lookup;
they never authorize one. This is not a new request field or arbitrary caller
predicate pushdown. Ordinary queries and face preparation retain their existing
compilation path. Empty restrictions mean no rows, not an unrestricted read.
For large canonical requests, a 128-KiB UTF-8 hinted-query budget selects the
existing unhinted lookup instead; supported result sizes are not reduced.
Same-engine parity and rows/bytes diagnostics precede any speedup claim; local
synthetic evidence does not close the failed million-author concurrency gate.

**Rejected experiment, not implementation (Q02).** Readable-ID semijoins and
joining attachments before document ranking produced sparse gains but broad/
dense regressions, including historical-version amplification with overlapping
groups. Both unrestricted and single-group prototypes were removed; no new
compiler flag or execution path ships. Existing API -> ClickHouse read authorization and
Q01 exact-ID preparation remain unchanged. [Findings and limits](../security/scans/2026-11/query-readable-join.md).

## Group metadata (QE-A)

The engine now supports an opt-in `group_meta` access-filtered CTE that exposes group
metadata — `member_count`, `join_policy`, `discoverable` — alongside content.
The caller references `group_meta` in its SQL (e.g. `JOIN group_meta gm ON
p.group_id = gm.group_id`) and sets `withGroupMeta: true` on the request.

**Visibility.** The endpoint computes the reader's readable set via the
existing D58 gate (`readable_groups` / `can_read_group`) and passes it to the
CTE builder. The CTE full-scans all candidate groups and CASE-NULLs the
metadata of unreadable ones (NULL-out-and-sort-last). This is the I3 pattern:
unreadable groups are present as NULLs, so they sort to the bottom and reveal
nothing beyond their existence. The raw tables (`group_members`,
`group_contracts`) remain in the blocklist — the wall extends, it does not
weaken.

**Opt-in.** Without `withGroupMeta`, `group_meta` is an unknown table and the
query is rejected. The flag is a bare boolean for now; the follow-up (QE-6)
replaces it with an app-contract grant so group-metadata access is
contract-governed.

**Join key.** The content CTEs expose `group_id` (QE-A0), so a doc in N
readable groups surfaces N rows, each joining the metadata of its own group.

Full design: `strategy/engine-group-metadata.md`.

## The Feed as a Query (the reference example)

The social app's following feed is the reference for "an app's whole feed as
one query." It used to be a bespoke `POST /v3/feed` endpoint (`feed.py`) that
hardcoded the social read: a power-mean ranked, keyset-cursor-paged page of
`posts`, LEFT JOINed to exact reaction + comment counts, with the node reading
the author's `profile` service + resolving the `avatar_ref` (a D60 leak — the
platform knowing the social face). D73 retires it: the feed is a **query** the
**app** writes, run through the engine, with the **prepare** pass minting the
result. The node hardcodes nothing — the app's query names the `profile`
service (the app knows its own face).

**The query** (the app's; the engine wraps `posts` / `reactions` / `comments`
/ `profile` in access-filtered CTEs). It is the feed SQL with the board base replaced
by the `posts` access-filtered CTE and the engagement subqueries reading the
`reactions` / `comments` service CTEs:

```sql
SELECT p.doc_id, p.author_key, p.body, p.tags, p.created_at, p.ref_value,
       p.ad_mode, p.ad_target,
       coalesce(eng.reaction_count, 0) AS likes,
       coalesce(cmt.comment_count, 0)  AS comments,
       (<power-mean score over p.created_at, eng.reaction_count, cmt.comment_count>) AS score,
       pr.body AS profile_body
FROM posts p
LEFT JOIN (SELECT ref_value, count() AS reaction_count
           FROM reactions WHERE ref_value != '' GROUP BY ref_value) eng
       ON eng.ref_value = p.doc_id
LEFT JOIN (SELECT ref_value, count() AS comment_count
           FROM comments WHERE ref_value != '' GROUP BY ref_value) cmt
       ON cmt.ref_value = p.doc_id
LEFT JOIN profile pr ON pr.author_key = p.author_key
WHERE <keyset cursor: created_at < :last (Newest) | score < :last (tuned)>
ORDER BY <toUnixTimestamp64Milli(p.created_at) DESC | score DESC>
LIMIT <page + 1>          -- +1 → the client drops the trailing row → has_more
```

`prepare: { media: true, ads: true, face: { bodyField: 'profile_body',
mediaField: 'avatar_ref', authorColumn: 'author_key', urlField: 'avatar_url' } }`
mints the media + HLS + ads + the author's avatar. The client maps the rows to
`PostRecord` (the profile body → `profile`, `avatar_url` → the resolved face)
exactly as it does today.

**Behavior-preserved (the bar: exact same thing, via the engine).** The query
reproduces `read_feed`'s output: same ranking (the power-mean score inlined),
same keyset cursor, same exact engagement counts, same ads/media/HLS, same
author face. Two places the engine is *more correct*, not less, and both match
in practice for the following feed:

- **Engagement counts are group-scoped.** The old SQL counted reactions/comments
  across *all* groups; the query counts them in the reader's *readable* groups
  (the API-generated access-filtered CTE). Reactions/comments default to the discover group (D62,
  readable by all), so the count is identical in practice — and a reaction
  attached only to a group the reader can't read no longer over-counts for them.
- **The author face is group-scoped.** The old `get_author_profiles` read the
  `profile` service across all groups; the query JOINs the `profile` access-filtered
  CTE (readable groups). The following feed shows posts from users the reader
  *follows* — following = a membership in the author's followers group — so the
  reader can read the author's profile and the JOIN returns it. Identical in
  practice; a face the reader genuinely can't read no longer leaks.

**Why this is the D60-conformant shape.** The node exposes only universal
primitives: the safe query (the 267→1 data read) + the prepare pass (resolve +
mint). The *social* composition — which services to join, the ranking knobs,
the face field — lives in the **app's query**, not the node. Any app writes its
own feed query the same way; the social app is the example. `feed.py` is gone;
the node knows no "feed," no "profile," no "avatar."

**The column-name contract (alias every selected column).** The row→client
contract is the *result column names*: the prepare pass and the client
duck-type on `body` / `author_key` / `ad_mode` / `ad_target` (a row without a
`body` key is a non-doc row — the passes skip it). ClickHouse names a result
column after the qualified expression — `p.body` — **whenever any other table
in the join scope exposes a same-named column** (the feed's count subqueries
expose `ref_value`; a JOINed profile subquery exposes `author_key` + `body`).
With no name clash the unqualified name comes through (`doc_id`, `tags`,
`created_at`), which is what makes the failure *partial* and silent: some keys
mangle, some don't, and nothing errors — the feed just renders empty. The rule
is therefore: **a caller query that SELECTs table-qualified columns must alias
them** (`p.body AS body`, `p.author_key AS author_key`, …). The feed query does
this for every column; `query-engine.spec.ts` pins it end to end (a JOINed
same-named-column shape must return unqualified keys). The endpoint logs the
result column names (`[query] … columns=[…]`) so a mangled contract is visible
at the source, not as an empty feed downstream.

## Resolved (the decisions that landed)

- **Query language: a SQL subset.** The caller writes ClickHouse `SELECT`; the
  engine parses it (sqlglot), validates every table reference, and rewrites the
  services to access-filtered CTEs. Not a DSL (caps the power), not raw passthrough
  (unsafe) — the rewriting layer enforces the API -> ClickHouse authorization boundary (the raw
  tables are unreachable), so the parser only has to be complete about table
  refs, not about every SQL construct.
- **Join validation: any join, each alias carries its own filter.** A join is
  just a reference to one or more service CTEs, and each CTE is independently
  group-filtered. A join can't reach a group the caller can't read because each
  side of the join is already bounded. Cross-service self-joins on `ref_value`
  are the common case.
- **App contract interaction:** the query may only touch services the contract
  grants `readAll` on. `query_services()` checks this before any group work —
  an ungranted service is a 403.
- **The "do anything" ceiling:** full ClickHouse `SELECT` (read-only). The
  ceiling is "any read over your groups" — DML/DDL/table-functions/raw-tables
  are rejected. The API -> ClickHouse authorization boundary is structural, not a caller-supplied filter.

## The One Assumption

The API must **always supply** group authorization at the API -> ClickHouse
boundary. Every choice above flows from that: the more query power the caller
has, the more the compiler must retain those checks on every table, join and
subquery. Caller-authored SQL cannot replace those authorization checks.
