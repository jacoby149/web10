# web10 paintball

**Playable.** A chill PG-13 3D ball shooter with eight maps built from code, customizable floating 3D shapes, bots, ten-minute rounds, invite links, open lobbies on web10's public discover board, and direct peer-to-peer multiplayer over web10 WebRTC.

## The pieces

| File | What it does |
| --- | --- |
| `physics.ts` | Space buckets, body/ball movement, bouncing, bounce pads, ice, hit checks, throw charge |
| `maps.ts` | Eight arenas built from code: Rooftops, Treehouse Village, Beach Pier, Snow Fort, Moon Base, Giant's Kitchen, Night Market, Floating Islands |
| `look.ts` | 12 floating shapes, 12 colors, second colors, 6 patterns, 6 faces, 12 hats, 8 extras, 5 ball styles (classic red cone default) |
| `avatar.ts` | Three.js floating shape builder, procedural shader patterns, hats, extras, paint splats, spawn bubble |
| `stage.ts` | Three.js renderer, custom sky/sea/cloud shaders, instanced paint splats & droplets, score/leader-crown name tags, throw trajectory arc preview, velocity ball stretch, bounce-pad FOV boost, held ball, adaptive resolution |
| `standings.ts` | Pure live-standings logic: competition ranking with ties, ahead/behind gaps, leader summary copy, compact mobile pinning, rank-move deltas, round lengths (`3m`/`5m`/`10m`), and streak callouts |
| `bots.ts` | Edge-aware wandering bots that lob paintballs and fill quiet lobbies up to 5 players |
| `protocol.ts` | Wire protocol and strict validation for untrusted messages from peers |
| `match.ts` | Host-refereed rounds (`3m`/`5m`/`10m`, default 10m), local bank/streak/bestStreak tracking, 14-second results with instant host/solo skip, map rotation, host handoff when a host leaves or disappears |
| `net.ts` | Lazy web10 SDK/RTC integration, public discover-board lobby notices, WebRTC peer wiring, and dev-only two-tab `BroadcastChannel` mode (`?tab=alice`) |
| `sound.ts` | Procedural Web Audio toss, bounce, squelch splat, hit-me thump, bank-shot/streak chimes, lead-change cues, full-charge tick, final-10s countdown tick, bounce pad, jump, and round end (persisted mute) |
| `game.ts` | Home/locker/online/play screens, URL-backed state (`?map=&mins=&screen=`), live standings HUD, circular radar, hit marker & directional damage arc, lob preview, locker drag-to-spin, desktop mouse-lock & keyboard fallback, touch stick/throw/jump, frame & worker heartbeat loop |

## Controls

- **Desktop:** WASD to move, mouse to look (falls back to drag-to-look if pointer lock is refused), hold and release left click or Enter to throw (shows a lob arc; longer goes faster), Space to jump, V to toggle camera, Tab for full scoreboard & stats, L to show/hide live standings, M to mute/unmute, Esc to pause. Drag in the avatar locker to spin your shape.
- **Phone:** left thumb stick to move, drag anywhere else to look, hold and release Throw (slide to aim, shows a lob arc), jump button, tap the live standings icon or clock for full scores.

## Multiplayer & web10 boundaries

- Solo play and the avatar locker never contact web10. Your avatar is saved in this browser only (`web10-paintball:look`).
- Playing online asks for one app permission (`web10_paintball_lobbies`: `create`, `readAll`, `updateOwn`, `deleteOwn`). It reads no profile, follows, groups, or messages.
- Open lobby notices live on `{provider}/groups/web10/discover` and carry only `open`, `map`, `people`, `left`, and `site`. The host deletes its notice on leave; `findLobbies()` ignores notices older than 65 seconds.
- Peers connect directly via `web10-npm/rtc` (PeerJS) with the `web10-paintball` label. Networks with symmetric NAT or blocked UDP may not connect; solo play always works.

## Not tested live yet

- Connected two-browser WebRTC play against a live web10 node + `api/rtc` signaling server (local Docker daemon was running other stacks; dev two-tab `BroadcastChannel` sync is verified).
- Real physical phone testing.
- Capture-the-flag mode is deferred for later.
