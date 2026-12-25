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
- `office/` — planned, not built: **web10 Drive**, a Google Drive-style home for
  Notes, Board, and all ArtCraft web apps on web10. See `office/PLAN.md`.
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
to any static host. `bun run check` typechecks the app; `bun test` runs the
Social-context and game-rule tests; `bun run test:e2e` runs the browser
interaction checks; and `bun run build` validates all static page entries.

## Prototype boundaries

- Hub surfaces and the Social-context picker use fixtures. Games and art tools
  are locally playable, with no web10 or provider connection. The shared
  Social-context module defines a typed selective-data interface with a demo
  source; it is not yet wired to live web10 auth or provider APIs.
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
