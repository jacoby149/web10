# Appathon

**Static app lab for AI-friendly web10 apps.** These apps are designed for
people and assistants to use; the assistant does not need to generate each
app's code.

## Structure

- `games/` — small games, each with its own theme, including the rebuilt
  local picnic-blanket Snake. See `games/README.md`.
- `art/` — Voxel Painter, Painter and Art Toys. See `art/README.md`.
- **Web10 Worlds** — the separate original voxel game under `games/`, after
  Brick Breaker. Its local building mode is playable; survival is a later mode.
- **web10 paintball** — playable PG-13 3D ball shooter with eight maps,
  customizable floating shapes, bots, open lobbies, and web10 WebRTC multiplayer.
- `hubs/` — ChessHub, MusicHub, GamesHub, StreamHub, and TorahHub: apps for
  bringing user-selected interests and source material into Social.
- `drive/` — **web10 Drive**: files on your own web10, with Notes, Board and
  ArtCraft editors. It signs in and writes to web10. See `drive/README.md`.
- `shared/` — design tokens, TypeScript runtime, and a typed Social-context
  interface/fixture shared by games and hubs.

## Development

The shared runtime and new game logic are authored in TypeScript; Vite builds
the multi-page site to static files. From this directory:

```sh
bun install
bun run dev
```

The static output is written to `dist/` by `bun run build` and can be deployed
to any static host. `bun run check` typechecks the app; `bun run test` runs the
Social-context, registration, and game-rule tests; `bun run test:e2e` runs the
browser interaction checks; and `bun run build` validates all static page
entries, manifests, icons, contracts, and `_headers`.

## Hosting (`games.web10.app` on Cloudflare Pages)

Connect this repo directly in Cloudflare Pages (no API tokens in git or on the
rack, per `ubuntu-deployment/CLOUDFLARE.md`):

- **Root directory:** `appathon`
- **Build command:** `bun run build`
- **Build output directory:** `dist`
- **Custom domain:** `games.web10.app`

Every game and art tool ships `manifest.json`, `icon.svg`, `icon-192.png`, and
`icon-512.png` (regenerate after changing cover art with
`bun scripts/generate-app-store-assets.mjs`). On `*.web10.app` hosts (skipped on
`localhost` / `127.0.0.1`), `shared/register.ts` sends a fire-and-forget
anonymous `POST /v3/apps/register` with public metadata only so each app lands
in Hub's **App Store Approvals** queue. Approve each one in Hub to list it.

**web10 Drive (`drive/`)** also ships its own `manifest.json`, icons,
`assistant-contract.json`, `_headers`, and non-embedded `registerStoreApp()`
ping, but stays excluded from the default `games.web10.app` build
(`BUILD_DRIVE=1 bun run build` includes it) because it needs separate `drive.`
and `craft.` origins, the 6.56.1 API revocation fix, and R2/external hosting
for large ArtCraft binaries. See `drive/README.md`.

## Social leaderboard (all 12 games)

Every game includes a Trophy button (`shared/leaderboard.ts`) backed by URL
state (`?scores=following` / `?scores=everyone`). It loads `sdk/dist/wapi.js`
lazily only when opened, queries `web10_game_scores` on the node's public
`discover` board joined with latest `profile` names/avatars (`prepare.face`),
and filters **Following** by the `/followers` groups the signed-in reader
belongs to. Saving is explicit, opt-in, and requests only `web10_game_scores`
(`create`, `readAll`) plus `profile` (`readAll`).

## Prototype boundaries

- Hub surfaces and the Social-context picker use fixtures. Games and art tools
  are locally playable; on public `*.web10.app` hosts they send an anonymous
  App Store registration ping (`POST /v3/apps/register`), and opening the
  leaderboard queries/saves `web10_game_scores` on your node (explicit opt-in
  for writes; Discover scores are public and client-side games aren't
  cheat-resistant). The shared Social-context module defines a typed
  selective-data interface with a demo source; it is not yet wired to live
  web10 auth or provider APIs.
- Each hub's `assistant-contract.json` is illustrative, not a live API, MCP
  server, or agreed web10 standard.
- StreamHub is private by default, never infers watch history, and requires
  review before simulated sharing. GamesHub only shows explicitly curated
  games and streamers.
- The older connected Snake demo still lives separately at `/docs/snake/` as
  an interoperability proof; the Appathon Snake and other games are local and
  do not gain production write access.

The sequence is deliberate: reuse the existing Snake interoperability proof,
build new games one at a time, and keep hub integrations behind explicit
provider/web10 data permissions before choosing live connectors or a common
assistant interface.
