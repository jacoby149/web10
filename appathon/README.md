# Appathon

**Static app lab for AI-friendly web10 apps.** These apps are designed for
people and assistants to use; the assistant does not need to generate each
app's code.

## Structure

- `games/` — small games, each with its own theme, including the rebuilt
  local picnic-blanket Snake. See `games/README.md`.
- `art/` — Voxel Painter, Painter, Art Toys, and Fractal Maker (each with
  a web10 social Gallery). See `art/README.md`.
- **Web10 Worlds** — the separate original voxel game under `games/`, after
  Brick Breaker. Its local building mode is playable; survival is a later mode.
- **web10 paintball** — playable PG-13 3D ball shooter with eight maps,
  customizable floating shapes, bots, open lobbies, and web10 WebRTC multiplayer.
- `hubs/` — ChessHub, MusicHub, GamesHub, StreamHub, and TorahHub: apps for
  bringing user-selected interests and source material into Social.
- `drive/` — **web10 Drive**: files on your own web10, with Notes, Board and
  ArtCraft editors. It signs in and writes to web10. See `drive/README.md`.
- `learning/` — **web10 Learning**: Math and Reading sheets to print or write on
  by hand. Local-only for now. See `learning/README.md`.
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
(`BUILD_DRIVE=1 bun run build` includes it) because it runs as two
separate sites, `drive.web10.app` and `craft.web10.app`. See `drive/README.md`.

## Names and look (read before adding a game)

Game rules are free to reuse; someone else's name, characters and look are not.

- Never use another company's game, console, character or plugin name in a title,
  description, manifest, help text or contract, including "X-style" comparisons.
- Draw original art. If a stranger would name another game from the cover alone,
  redraw it. No Game Boy greens, warp pipes, or pastry-and-rainbow cats.
- Tetris was removed in 6.85.0 and its trademark/handheld look do not return.
  Our falling-block slot is **Kiln Drop** (`games/kiln-drop/`): an original
  9×16 ceramic-tile puzzle with mixed 1–5-cell molds, glaze runs, heat streaks,
  and a side hold tray. `_redirects` keeps old links working.

## Shared web10 account & identity picker

Every surface in Appathon — launcher shelves (`/`, `/games/`, `/art/`), all 12 games, all 4 art tools, all 5 hubs, and **web10 Drive** — shares one Google-Account-style profile button and identity picker (`shared/account.ts`, `shared/account.css`, `drive/src/ui/AccountMenu.tsx`).

- **Zero calls signed out:** checks the `token` cookie synchronously (`readTokenFromCookie()`); never loads `sdk/dist/wapi.js` or hits the API until signed in or opened.
- **Lazy group identities:** personal `profile` resolves when signed in; eligible group identities (`web10-social-group-identity`) load only when the menu opens.
- **Safe switching:** uses web10-social's `social:acting:${provider}:${username}` key with tab-local `sessionStorage` snapshots and preview-then-confirm **Use identity** (`Cancel` / `Escape` discards the preview).
- **Suite switcher:** jumps straight between **Social**, **Games**, **Art**, **Drive**, and **Hubs**.

## Social leaderboard (the score games)

Every score game includes a Trophy button (`shared/leaderboard.ts`) backed by URL
state (`?scores=following` / `?scores=everyone`). It loads `sdk/dist/wapi.js`
lazily only when opened, queries `web10_game_scores` on the node's public
`discover` board, reads names/avatars with a second `profile` face read, and
filters **Following** by the `/followers` groups the signed-in reader belongs to.
Web10 Quest and Web10 Worlds are not on the board: they save worlds, not high scores.

There is no "Save score" button. The dialog keeps **Sign in / Authorize**; once a
player has signed in and approved `web10_game_scores` (`create`, `readAll`) plus
`profile` (`readAll`) once, `shared/auto-share.ts` publishes a new personal best
by itself (even on a fresh browser that holds the signed-in cookie and hasn't
opened the dialog yet). It watches the on-screen score every 1.5s (a DOM read, no network),
records the best on the device, shows a subtle theme-native **New best** pill
(`Saving…` → `Saved to leaderboard`), waits for the score to hold still for 6s, reads
the player's best on the board once per session, and writes only when the new
score is strictly better (higher for points, lower for Minesweeper seconds).
Signed-out players only keep the best on their device and send nothing.

## Web10 Quest save

The game was renamed in 6.85.0. Its stored names below predate that and stay as
they are, because changing them would orphan existing saves, grants and links.

`games/web10-quest/save.ts` serializes the run as one versioned JSON document
(`schema_version`, `world_id`, `seed`, `owner`, `hero`, `world_deltas`,
`updated_at`). The active fight, pending loot, combat log, banner, animation
clock and chunk cache are never saved; terrain regenerates from `seed`. It
autosaves to `localStorage` at every explore step, so a refresh never loses
progress, signed in or not, and zero network calls happen until the player taps
the **Saved** chip and signs in. Then `cloud.ts` keeps one document per world in
the player's private `web10-dreamcast` group in the generic
`web10_dreamcast_worlds` service, debounced to one write every few seconds. If
this device and web10 hold different saves the game asks which to keep; it never
replaces a newer web10 world silently, and a replaced device save is kept under
`web10-dreamcast-rpg:save:v1:replaced`.

## Web10 Quest sharing & visiting

Modeled on `appathon/drive/src/store.ts`, sharing never opens the player's
private `web10-dreamcast` group. Sharing a world creates a separate invite-only
per-world group (`dreamcast-<docId>`, tagged `web10-dreamcast-share`, hidden
membership) with a read-only `viewer` role (`web10_dreamcast_worlds: readAll`)
and attaches only that world document to it. Owners can add or remove viewer
usernames and explicitly toggle **Anyone with the link** (`anyone` viewer).
Copying a link (`?visit=<docId>`) never makes a private world public. Visiting a
world loads the owner's `seed` and `world_deltas` in strict read-only mode — no
combat, no chest opening, no XP/shrine mutations, no `localStorage` changes, and
no writes to web10.

## Web10 Worlds saves, groups & multiplayer

`games/web10-worlds/` is off the high-score leaderboard and supports multiple
named saves per world seed (`store.ts`). After signing in (or opening a `?join=`
invitation link), each world lives in its own invite-only group
(`web10-world-<id>`, tag `web10-world`, hidden membership) in the generic
`web10_worlds` service with `owner`, `builder`, and `viewer` roles plus an
opt-in **Anyone with the link can look around** (`anyone` viewer) switch. Each
author writes their own timestamped block-run layer (`ledger.ts`); last-write-wins
merges edits regardless of order, and undo/redo leaves other players' edits
alone. While multiple people are in the same world, positions, block edits, and
per-world chat messages (`web10_world_chat`) also travel directly over WebRTC
(`party.ts` via `sdk/dist/rtc/index.js`), with polling fallback. Invited
viewers can chat while staying read-only on blocks; `anyone`-with-the-link uses
a separate `link` role that is read-only on both blocks and chat. Open chat
with `M` or the header icon (`?panel=chat`) to message the world or jump beside
online friends. Run the connected local-node suite with `bun run test:stateful`.

## Prototype boundaries

- Hub surfaces and the Social-context picker use fixtures. Games and art tools
  are locally playable; on public `*.web10.app` hosts they send an anonymous
  App Store registration ping (`POST /v3/apps/register`), and opening the
  leaderboard queries `web10_game_scores` on your node, and after you sign in
  and approve once it publishes new personal bests automatically (Discover
  scores are public and client-side games aren't cheat-resistant). Web10 Quest
  syncs its save to your own web10 only after you sign in from its Saved chip. The shared Social-context module defines a typed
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
