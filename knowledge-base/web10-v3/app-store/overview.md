# The App Store

The node's public storefront. Apps register themselves, the node records
which **real web10 users** use them, and the store shows what people
actually use — **sorted by active users, no algorithm, no promotion.**

This doc is the v3 model: what an app *is* to the store, how it gets there,
how it gets counted, and how it gets shown. The data model (the `apps` and
`app_visits` tables) lives in `../db/clickhouse.md`; the SDK surface
(`registerApp`, `getApps`, `rateApp`) in `../sdk/api.md`; the endpoint
surface — every route the storefront and the product page talk to — in
`endpoints.md`.

## An App Is a URL — Including the Path

The store's identity for an app is its **full URL, path included.**
`https://www.web10.app/docs/notes/` is a different app from
`https://www.web10.app/` and from `https://social.web10.app/`.

That is the load-bearing call (D47). A host can host many apps: the
marketing site's demo apps all live under one host, each on its own path.
Keying registration by host alone would collapse them into one entry — the
notes demo and the messages demo would be the same "app" in the store.
They are not. They are different frontends over the same node, and the
store should say so.

The consequence: **a path is an app.** Any page that runs the SDK and has
its own URL is a registrable app. If it is really a web10 app — it loads
the SDK, it does CRUD, it has a PWA manifest — it belongs in the store.

The identity is stored in **canonical form** (hardening #4, folded into
D49): lowercase host, `www.` stripped, exactly one trailing slash, no
query or fragment, and a trailing directory-index file collapsed to its
directory. In the browser, the SDK (and `appathon/shared/register.ts`)
resolve the app root from a same-origin `<link rel="manifest">` directory
when one is present — so SPA routes like `https://social.web10.app/u/alice`
register as `https://social.web10.app/`, while subpath apps like
`https://web10.app/docs/notes/` keep their own path. `APP.com`, `app.com`,
`www.app.com/`, `app.com?x=1`, and `/docs/notes/index.html` are all the same
app as their directory form: `https://app.com/` and
`https://dev.web10.app/docs/notes/`. The index-file
collapse is the file-URL version of D47's "a path is an app" — a demo
served at `/docs/notes/index.html` IS the `/docs/notes/` app (same content,
same `manifest.json`); without the fold, loading a demo via its explicit
`index.html` link forks the identity into a second store entry whose
manifest lookup (`.../index.html/manifest.json`) can never resolve.
Normalization is server-side, in `register_app` — and in every URL-taking
entry point (`approve`, `get_app`) — and in the SDK's auto-register ping,
so a client can't fork an identity by spelling. When the fold landed the
tables already held file-URL rows (the docs page linked the explicit
`index.html`), so an idempotent boot-time migration re-homes each live
file-index row onto its directory URL (carrying over name/approval) and
tombstones the file row — the demos keep their approval and icons, and the
icon-less duplicate cards leave the store.

## Registration Is the Door, Not the Counter

Registration is not a one-time enrollment. It is a **ping on every run** —
but what the node does with a ping changed with D49. Two tables, two
concerns:

```mermaid
sequenceDiagram
    participant App as App page (e.g. /docs/notes/)
    participant SDK as web10 SDK
    participant Node as Node API

    App->>SDK: createV3Client() on page load
    SDK->>Node: POST /v3/apps/register {url, token?} (fire-and-forget)
    alt first time this url
        Node->>Node: insert apps row — review_state = pending
    else already known, metadata unchanged
        Node->>Node: no-op on apps (stable registration record)
    end
    alt ping carries a VALID token (I2-verified)
        Node->>Node: app_visits — insert if (app, user) last seen > 3h ago
    else anon / forged / expired token
        Node->>Node: dropped at ingest — not a counted user
    end
    Note over App: registration never blocks or breaks app init
```

- **First registration** — the app appears in the node's app list with
  `review_state: pending`. It is NOT in the public store yet.
- **Repeat registration, no metadata change** — a no-op on `apps`. The
  registration record is stable; it does not grow with traffic.
- **Repeat registration with new metadata** (name/description/icon) — a
  new `apps` row, `metadata_version` bumped. The auto-register ping sends
  only the URL, so it never clobbers a listing.
- **A ping with a valid token** — the SDK rides the session token along
  when one exists. The node verifies the signature (I2 — no unsigned
  decode), and if the `(app, user)` pair was last counted more than 3
  hours ago, it appends one `app_visits` row. That is the whole ingest
  gate: **if >3h, insert.** Bounded by construction — a user navigating
  100× in an hour produces one row.
- **Anon pings** — dropped at ingest. They keep the registration alive
  (the `apps` row exists) but never count as a user. The SDK re-fires the
  ping on the sign-in transition (`setToken`), so a user's first counted
  visit happens the moment they authenticate — the metric is "users",
  not "returning users".
- **Approval** — the node operator reviews pending apps
  (`POST /v3/apps/admin`), approves or rejects
  (`POST /v3/apps/approve`), or clears stale unapproved requests
  (`POST /v3/apps/clear-unapproved` — tombstones only `approved = 0` rows;
  approved apps stay, and a cleared app re-registers cleanly as pending the
  next time it is used because `get_app` dedups before filtering
  `deleted = 0`). The public store lists **approved only.**

Registration is **anonymous by design.** The store is a public surface;
gating "this app exists" behind a user token is what left the v3 store
empty — a signed-out visitor's app can never register. The *counting* is
a separate, stricter surface: only a node-minted, signature-verified
token attributes a visit to a user, and only the node mints tokens, at
login. An app cannot mint one for itself — which is what makes the metric
un-gameable (D49).

## The Metric: Real Users, Computed Realtime

The store's numbers are **queries over `app_visits`**, not maintained
counters (D49). Per app, computed on every store load:

| Metric | Meaning |
|---|---|
| `visits` | Count of the windowed, anon-free rows — sustained activity |
| `users_1d` / `users_30d` / `users_90d` / `users_1y` | Distinct real users with a counted visit in the trailing window |

- **Headline + sort key: `users_30d`.** Stable (not spiky like 1d), fair
  to new apps (a full month to build), and un-gameable by construction —
  an app grows the number only by getting real logged-in web10 users to
  use it.
- `users_1y` is a detail stat (long-tail retention), never a headline —
  it drifts toward a tombstone metric.
- The node-level `/v3/stats` exposes the same set **macro** — the query
  minus the `GROUP BY app_url`. The homepage leads with the macro
  `users_30d` ("N web10 users · 30d"), so the node number and the
  per-app numbers are consistent by construction: same table, same
  windows, same trust properties.
- No counters means no increment races, no lost updates, and no table
  that grows with navigation count. The raw ping volume is not a metric
  the store shows.

Why not a visit counter, per-URL rate limiting, or IP-based limiting: the
node sits behind a proxy (the caller's IP is the proxy's; `X-Forwarded-For`
is spoofable on an origin-untrusted API), so the node can only honestly
key on **URL + verified token**. A per-URL global window would saturate
every popular app at the same ceiling and destroy the ranking. The
decision and its rejects are in `../../strategy/decisions.md` (D49).

## The PWA Manifest Is the Store's Identity Source

The store normally shows each app's **name and icon from its PWA manifest**, not
from the host:

1. The app ships `manifest.json` at its own path —
   `https://host/docs/notes/manifest.json` for the notes demo.
2. The marketing site asks the node for it:
   `GET /pwa_listing?url=https://host/docs/notes/`.
3. For an approved registration, the node fetches the canonical app URL's
   `/manifest.json` and
   proxies the JSON back. The node is the fetcher, so there is no browser
   CORS problem — a third-party app's manifest is readable by the store
   without the app doing anything.
   Destinations must have exclusively public IP/DNS answers. Connections are
   pinned to a validated numeric address with the canonical Host and verified
   HTTPS identity; redirects are refused. Private development destinations,
   unapproved apps, ambiguous URLs and fetch errors use the NO_PWA fallback.
4. The store renders the manifest's `name` (or `short_name`) and picks a
   192/512 icon. If there is no manifest, it falls back to the registered
   `name`, then to the host.

The manifest-URL rule — **strip the trailing slash, then append
`/manifest.json`** — is what makes paths work. A registered URL with a
trailing slash (`/docs/notes/`) and one without (`/docs/notes`) both
resolve to `/docs/notes/manifest.json`. (v2 appended `manifest.json`
blind, which only ever worked for root URLs with a trailing slash.)

A manifest is what makes an app *look* like an app in the store — its own
name, its own icon. A service worker is **not** required for listing; it
is an installability concern the app can add later. The store cares about
identity, not installability.

## What the Store Shows

The store is the marketing site's home page (`/`, D128); `/app-store`
redirects there and keeps its query. Client code:
`marketing/marketing-ui/src/lib/store.ts` and `src/pages/AppStore.tsx`.

- **Featured:** web10 social, web10 Ink, web10 Drive, Web10 Worlds, in that
  order. Social always shows; the others show only if this node approved them.
  `?featured=` holds the choice.
- **Topics:** `/app-store/topic/{social,work,writing,learning,art,games,all}`,
  with `?tag=` for one tag. Breadcrumbs run Apps › Topic › App.
- **Shelves:** Get something done, Play and make, and More apps for apps that
  match no topic.
- **Search:** `?q=` covers every approved app, by name, description and tag.
  The page loads the whole list, 100 at a time, then manifests six at a time.

**Tags** are the manifest's standard `categories`, lowercased and limited to
five. They are read from the app's own site, so nobody else can set them, and
the node stores nothing about them (D60). The mapping from tag to topic is in
the client. First-party apps have fallback tags until their manifests deploy.

Not listed: `.localhost` hosts, the node's own root pages, and the retired
`dreamcast-rpg` address, which redirects to Web10 Quest. Large artwork is
bundled for `https://*.web10.app` apps only.

## The Demos Are First-Party Apps

The demo apps (`/docs/hello/`, `/docs/notes/`, `/docs/messages/`,
`/docs/groups/`, `/docs/media/`, `/docs/feed/`, `/docs/sharing/`,
`/docs/tasks/`) are real web10 apps — each loads the SDK, does real CRUD
against the node, and ships a PWA manifest. They register like any other
app: no special-casing, no hardcoded store entries. They show up in the
grid with their manifest names and icons, and their user counts are real
web10 users who signed in and used them.

That is the point of the demos in the store: the storefront demonstrates
the protocol. A visitor sees that a web10 app is just a URL that
registered itself.

## Data Model

`apps` (ClickHouse, `ReplacingMergeTree(updated_at) ORDER BY url`) — the
**stable registration record**:

| Column | Meaning |
|---|---|
| `url` | Identity — canonical form (lowercase host, no `www.`, one trailing slash, trailing `/index.html` folded to the directory) |
| `name`, `description`, `icon_url`, `screenshots` | Listing metadata (manifest is preferred by the UI) |
| `visits` | Retired as a store metric (D49) — kept for the admin view, not a counter the store shows |
| `approved` | Public-store gate (operator-set) |
| `review_state` | `pending` / `approved` / `rejected` |
| `metadata_version` | Bumped when listing metadata changes on a repeat registration |

`apps` appends a row only on **first registration or a real metadata
change** — never per ping. Reads dedup to the latest row per url (the
house pattern — see `../db/clickhouse.md`).

`app_visits` (ClickHouse, `ORDER BY (app_url, username, seen_at)`) — the
**usage log**: one row per *counted* ping (`app_url`, `username`,
`seen_at`). Anon pings never reach it; the ingest gate allows one row per
`(app_url, username)` per 3 hours. The store's metrics are realtime
queries over this table (see `../db/clickhouse.md` for the DDL).

Ratings live in `app_ratings` (1–5 stars, per author, per app).

## What This Is Not

- **Not a discovery feed.** v2 had a `web10apps` post ledger for social
  discovery of apps; v3 drops it (`web10apps_post_id` is retired — D52;
  the URL is the key, and the product page is keyed on it). The store is
  the surface.
- **Not moderated content.** There is no v2 `pending_on_change` review
  state machine — an approved app's listing updates on repeat
  registration, and the operator's approve/reject is the review. Small
  node, operator's call.
- **Not installable-by-default.** Manifest, yes. Service worker, per-app,
  later.
