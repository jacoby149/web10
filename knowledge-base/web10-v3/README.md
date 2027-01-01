# web10 v3 — Core Architecture

This folder maps the current v3 implementation and separately labelled design directions.

**Status convention:** individual design entries may describe chosen but unproved
directions, not current implementation. The [19 November D115–D120 map](db/design-revolution.md)
labels those explicitly: billboard/N-ref design is DECIDED, row-model/typed API
work is DIRECTION with cells pending. No replacement storage has shipped by
recording it here; the current schema below remains the implementation map.

v3 is the core architecture switch: ClickHouse, groups as the primitive, CRUD with groups, auth, social app. Everything here is what we build first.

`../web10-v4/` retains earlier next-version planning. It is not a competing
current storage target; use the decision ledger for the chosen direction.

## Brainstorm

Work-in-progress ideas, alternatives, and explorations live in `web10-v3-brainstorm/`. When a direction is picked and finalized, it moves here.

## Structure

```
web10-v3/
├── README.md              ← you are here
├── auth/                ← authentication, tokens, consent
│   ├── auth.md            ← JWT auth flow, token structure, ACR
│   └── consent.md         ← the consent experience: two contract types, return run, ideal UX
├── security/              ← security model, invariants, access control
│   └── overview.md        ← invariants I1–I5, two-contract model, blocking
├── sdk/                   ← the JavaScript/TypeScript SDK
│   ├── api.md             ← surface: CRUD, groups, $sort, $match
│   ├── implementation.md  ← ClickHouse SQL behind every SDK call
│   ├── contracts.md       ← service contracts, group contracts, blacklists
│   └── document-typing.md ← leaf-level type convention
├── indexes.md             ← fast indexes: the performance toolkit for any app (D131)
├── rankings.md            ← rankings: a formula the app writes, kept sorted by the node (D132)
├── db/                    ← ClickHouse implementation & setup
│   ├── clickhouse.md      ← current JSON/ref_value implementation: tables, indexes, patterns
│   ├── design-revolution.md ← D115–D120 status map and canonical evidence links
│   ├── tallies.md         ← D114 research contract; paired acceptance OPEN
│   ├── service-names.md   ← current identifier/permission-key contract
│   ├── attachments.md     ← generic document/group link contract
│   └── group-delivery.md  ← D113 planned delivery contract, not deployed replacement
├── setup/                 ← node setup & operator config
│   ├── node-config.md     ← the node_config table, admins model, setup flow, /am_admin gate
│   └── custom-domain.md   ← claiming your web10 identity on your own domain via a DNS TXT record (Njalla recommended, the DKIM pattern for user identity)
├── app-store/             ← the node's public storefront
│   ├── overview.md        ← registration (a path is an app), visits, PWA manifests, store UI
│   └── endpoints.md       ← the store's endpoint surface: the product page, ratings, stats
├── analytics/             ← the generic content-analytics engine (D86)
│   └── overview.md        ← per-content performance: the three primitives, the two-tier impression (delivery server-side, viewport client-gated), what a "surface" is, the `trackContentEvent` SDK surface, anti-gaming
├── identity/              ← domain identity: the DNS TXT claim, the user column, the alias-not-principal rule
│   └── domain-identity.md ← how a user claims a domain, the TXT record format, the users.domain column, why the domain is an alias not a principal (no backfill)
├── groups/                ← groups as a platform primitive
│   ├── overview.md        ← policy containers, roles, join policies
│   ├── access.md          ← who can do what in a group (the D58 read/write gate)
│   ├── identity.md        ← profiles, URLs, service-scoped roles
│   ├── requests.md        ← app→user group consent (GCR), auto-approve, bundling
│   ├── reviews.md         ← approval before publishing (D133): `submit` op + per-group review queue
│   ├── contract-healing.md ← the app owns its own contracts: diff a group contract against its canonical spec + the consensual (additive, non-clobbering) self-heal
│   └── social-contracts.md ← the exact group contracts the social app creates
├── social/                ← web10-social implementation
│   ├── overview.md        ← how social uses groups: discover, follows, communities
│   ├── cross-app-sharing.md ← mailer pattern, DMs, comments
│   ├── group-policy-example.json.md ← concrete role/permission examples
│   ├── ads.md             ← the creator-owned ads: a post tagged `ad` (the locked object, feed read, dissemination)
│   ├── ads-catalog.md     ← the Ad Catalog (web10-social Monetization) + the composer integration (attach by ref, round-robin)
│   ├── ads-dissemination.md ← how a document's ad gets chosen (the `ad_preference` pointer on the doc, the read-path attach)
│   ├── monetization.md    ← the app-owned ad surface (D75): the ad catalog + affiliate onboarding + node-ad inventory, all in web10-social; node-admin detection
│   ├── monetization-bootcamp.md ← the creator's working guide to earning on web10 (ads, affiliates, the programs)
│   ├── node-ads.md        ← the node operator's ad inventory (the `node_ad` tag, density, the read-path attach)
│   ├── video-player.md    ← the client's one shared video surface: <VideoPlayer>, two modalities (inline vs modal), the source union
│   ├── shorts.md          ← vertical short-form feed, rendering checks and app -> API permissions
│   ├── post-actions.md    ← the client's one shared engagement bar: <PostActions>, the like/dislike pair (one reaction per user), the repost axis, the comment thread mount
│   ├── comments.md        ← the comment thread: threaded replies (ref_value = the post, parent_id in the body, one read builds the tree) + comment likes (a reactions doc on the comment)
│   ├── reposts.md         ← the repost: a type:'repost' reaction (independent of like/dislike), the real count, the tappable repeat icon — NOT a boost
│   ├── group-chat.md      ← N-person messaging in the Messages surface: a group with kind:'chat' on its face, a name + members, per-sender bubbles (CRUD-only real-time in v1)
│   ├── discover-card.md   ← the shared discover card (D74): one component, two apps (web10-social + marketing-ui), interactive vs remote modes
│   ├── pwa.md             ← making web10-social a serious installable app: the real service worker (the keystone) + the install prompt at the moment of value (D72)
│   ├── share-preview.md   ← the post permalink, rich when shared: the social app's preview server renders OG/Twitter tags for crawlers, the browser gets the SPA
│   ├── link-unfurl.md     ← a pasted link, rich when read: the preview server's SSRF-guarded unfurl (the provider players + the OG card), the SPA renders it, the plain link is the floor (D60)
│   ├── content-moderation.md ← sensitive-language detection + Discover suppression (D59): the flag, the auto-hide, the review queue
│   └── bug-reports.md     ← the bugbot (D70): a submitted bug report DMs the node's admins
  ├── telemetry.md           ← why web10 tracks hard (GA4 + masked Hotjar, platform-wide) and the line it doesn't cross
   ├── p2p-relay.md           ← P2P connectivity for WebRTC: STUN-only, POST /ice, why no TURN relay
  ├── licensing.md           ← why web10 is SSPL with a free, ungated core: the §13 moat, tiers-as-services, the no-gate line (D75)
  ├── migration/             ← the v2 → v3 production cutover
  │   └── v2-to-v3-accounts.md ← the 580-account migration: one-day runbook, bcrypt carry-over, phone-recovery flow
  ├── media/                 ← the media pipeline: HLS transcoding, streaming, auth
│   ├── transcoding-foundation.md ← the model: source doc, transcoding_settings, variants
│   ├── transcoding.md         ← ffmpeg pipeline, HLS segments, storage, player
│   ├── streaming.md           ← the layers: range requests (day 1) + HLS transcoding
│   ├── minio-auth-bifurcated.md ← presigned URLs everywhere except video (JWT + middleware)
│   ├── streaming-tension.md   ← why streaming is infrastructure, not a type
 │   ├── why-minio-not-file-types.md ← why one media type, not video/audio/image
 │   ├── thumbnailing.md          ← the generic "picture for this doc": pickThumbnail (pure) + the access-checked endpoint
 │   └── client-side-transcoding.md ← optional ffmpeg.wasm pre-encode (cost optimization)
└── faq/                   ← common questions, skeptical points
    ├── skeptical-points-addressed.md ← real concerns from the v2→v3 transition
    ├── oltp-to-olap-patterns.md ← how every OLTP operation works with OLAP
    └── olap-only.md       ← why ClickHouse for everything, no Postgres
```

## Quick Links

- **SDK** — `sdk/api.md` (surface), `sdk/implementation.md` (SQL), `sdk/contracts.md` (contracts)
- **Auth & Consent** — `auth/auth.md` (token flow), `auth/consent.md` (consent experience, ideal UX)
- **DB** — `db/clickhouse.md` (tables, indexes, patterns)
- **Group delivery (pre-build, D113)** — [db/group-delivery.md](db/group-delivery.md): built-in fanout/seek lanes, canonical tombstone resolution, lifecycle, evidence gates and unresolved design decisions; not a deployed schema.
- **Setup & Config** — `setup/node-config.md` (node_config table, admins, /am_admin)
- **App Store** — `app-store/overview.md` (registration, visits, PWA manifests), `app-store/endpoints.md` (the endpoint surface: product page, ratings, stats)
- **Content Analytics** — `analytics/overview.md` (the generic per-content engine, D86: the three primitives, the two-tier impression — delivery server-side + viewport client-gated, what a "surface" is, the `trackContentEvent` SDK surface, the D49-pattern anti-gaming, the "crazy metrics are queries" note)
- **Security** — `security/overview.md` (invariants I1–I5, two-contract model, blocking)
- **Query Engine** — `query-engine.md` (the flexible read), `safe-query.md` (API -> ClickHouse authorization; `w.query()` / `POST /v3/query`)
- **Research source versus proof** — [row-model runbook](../../research/experiments/costfn/ROW-MODEL-RUN.md), [directive precedence](../../research/experiments/costfn/README.md#directive-precedence-index); no native model verdict is implied.
- **Groups** — `groups/overview.md` (primitive), `groups/access.md` (who can do what — the D58 gate), `groups/identity.md` (profiles), `groups/contract-healing.md` (the app owns its own contracts — the consensual self-heal)
- **Social** — `social/overview.md` (implementation), `social/cross-app-sharing.md` (patterns), `social/ads.md` (the creator-owned ads — a post tagged `ad`), `social/ads-catalog.md` (the catalog + composer), `social/monetization.md` (the app-owned ad surface, D75 — the catalog + onboarding + node-ad inventory in web10-social, node-admin gated), `social/video-player.md` (the client's one shared video surface — `<VideoPlayer>`, the two modalities), `social/shorts.md` (the vertical short-form feed — a 9:16 post on the discover group, the /shorts swipe surface), `social/post-actions.md` (the client's one shared engagement bar — `<PostActions>`, the like/dislike pair, the repost axis, the `<CommentThread>` mount), `social/comments.md` (the comment thread — threaded replies: `ref_value` is always the post, `parent_id` in the body, one read builds the tree; comment likes: a `reactions` doc on the comment), `social/reposts.md` (the repost — a `type:'repost'` reaction, independent of like/dislike, the real count + tappable repeat icon, not a boost), `social/group-chat.md` (N-person messaging in the Messages surface — a group with `kind:'chat'` on its face, a name + members, per-sender bubbles; CRUD-only real-time in v1), `social/discover-card.md` (the shared discover card, D74 — one component, two apps), `social/pwa.md` (making web10-social a serious installable app — the real service worker + the install prompt at the moment of value, D72), `social/share-preview.md` (the post permalink, rich when shared — the social app's preview server renders OG/Twitter tags, the browser gets the SPA), `social/link-unfurl.md` (a pasted link, rich when read — the preview server's SSRF-guarded unfurl: the provider players + the OG card, the plain link is the floor)
- **Media** — `media/transcoding-foundation.md` (the model), `media/transcoding.md` (the pipeline), `media/streaming.md` (the layers), `media/minio-auth-bifurcated.md` (the auth split), `media/thumbnailing.md` (the generic "picture for this doc" — `pickThumbnail` + the access-checked endpoint; the social card refactored onto it)
- **Telemetry** — `telemetry.md` (why web10 tracks hard: GA4 + masked Hotjar, the content line, the terms trade — D56)
- **Licensing** — `licensing.md` (why web10 is SSPL with a free, ungated core: the §13 service moat, tiers-as-services, the no-gate line, the SDK-embedding gray area — D75)
- **Migration** — `migration/v2-to-v3-accounts.md` (the 580-account v2→v3 cutover: the one-day runbook, the bcrypt carry-over, the phone-recovery flow)

## What's Not Here (v4)

- **P2P delivery at scale** — WebRTC segment sharing, edge caching, tile-based streaming → `../web10-v4/media/`
- **Federation** — cross-provider groups, ClickHouse `remote()` → `../web10-v4/future/`
- **Real-time** — Redis + WebSocket push → `../web10-v4/future/`
- **Advanced SDK** — `powerMean` sorting, cross-node addressing, enforced schemas → `../web10-v4/sdk/advanced.md`
- **Finance** — append-only ledgers, compute-on-read balances → `../web10-v4/faq/`
- **Ad network** — the exchange layer: campaigns, targeting, DSP/SSP, revenue split, `html_template` (creator's own layout) → `../web10-v4/db/clickhouse-v4.md` (the creator-owned ads — a post tagged `ad` — are v3: `social/ads.md`)
- **Monetization** — Pro features → v4

## Decisions

Decisions land here as they're made:
- Architecture
- Data models
- Protocols
- Security invariants
- Group system
- Service contracts

If it's not here, it's not decided yet.
