# web_ball: notes for picking this up

**Status, 25 December 2026: parked. No game code exists here yet.** These are the
operator's asks and what was learned from reading the original game and the DM
peer-to-peer code. Nothing below has been built or tested.

## What the operator asked for

- A "SUPER awesome killer PG13 multiplayer shooter" on web10.
- True to the original's essence: chill, throwing balls at friends.
- A different Three.js world. The original's was borrowed from a Three.js demo.
- 8 maps.
- Some avatar control.
- Multiplayer over web10 WebRTC, the way the DMs do it now.
- Playable on mobile.
- Integrated with web10 Social, following the other Appathon games.

## The original

Playable page: <https://jacobhoffman.xyz/fps>. Source:
[`jacoby149/fps`](https://github.com/jacoby149/fps), last pushed February 2023.
The page loads; its login and multiplayer were not tested against today's node.

It is the Three.js first-person demo with web10 added: the demo's
`collision-world.glb`, player movement and ball physics. The web10 part is
`web10.js`, about 80 lines. Do not copy the world or the demo code.

The feel worth keeping, as reference numbers:

| | Original |
|---|---|
| Throw speed | 15, rising towards 45 the longer you hold |
| Your movement | added to the throw, doubled |
| Ball | radius 0.3, 10 per player, oldest is reused |
| Gravity / jump | 30 / 15, so jumps are big and floaty |
| Balls | bounce off walls, each other and players, and stay in the world |
| Players | up to 7 opponents, drawn as red cones |

There is no score, health, death or hit detection. That is much of why it feels
chill, so decide on scoring deliberately.

## Multiplayer: what to reuse and what to change

Start from `marketing/web10-social/src/data/p2p.ts` (DMs) and `sdk/src/rtc/`.
Connectivity limits are in `knowledge-base/web10-v3/p2p-relay.md`.

- **Setup:** `setPeer(Peer)`, `createRTC(client)`, then `initP2P(handler, label, secure)`.
  Use a label of our own so the game never collides with `web10-social`.
- **Identity:** a peer ID is provider, username, site and label. The signaling
  server checks it against the login token. One account therefore gets one
  connection per label, so a second tab will conflict.
- **Same site:** the site comes from the login token. Both players must be on
  the same hostname to find each other.
- **Dead connections:** `connect()` returns its cached connection until that one
  closes, even if it never opened. The DM code closes it after missed pings; the
  game needs the same.
- **Send rate:** the original sent everything on every frame. Send at a fixed,
  lower rate and smooth between updates.
- **Logging:** the DM handler logs every message. Do not carry that over to
  movement updates; log connects, drops and errors.
- **Untrusted input:** validate every packet from a peer (types, finite numbers,
  sizes, rates). Show names with `textContent`; the original used `innerHTML`.
- **No relay:** some networks will not connect. Say so on screen, and keep solo
  play working without a login.
- **App Store ping:** `createV3Client()` registers the page with the node as soon
  as it is called. Create it only when someone chooses to play with friends.

Login and consent examples: `marketing/marketing-ui/public/docs/interop/runtime.js`
and `marketing/marketing-ui/public/docs/messages/script.js`.

## Proposals, not decisions

- **Maps built from code**, not model files, so they are ours and load fast:
  rooftops at sunset, treehouse village, beach pier, snow fort, moon base,
  giant's kitchen, night market, floating islands.
- **Avatars:** body shape, colours, hat, face and ball style.
- **PG-13:** a hit gives a splat, a knockback and a point. No guns, blood or death.
- **Mobile:** left thumb moves, right thumb looks, hold and release a button to
  throw, plus jump. Aim for landscape and portrait.
- **Social:** your web10 name and picture over your avatar, invite people you
  follow, share an invite link, and post a result only when you press share.

## Open questions

1. Free play only, or an optional scored round?
2. How do friends join: invite link, people you follow, or both?
3. Is the avatar saved to your web10 account? That needs its own service and consent.
4. What is it called? `web_ball` is the original page title.

## First slice

One original map, one avatar, solo play on desktop and phone. Get the throw
feeling right there before adding maps or multiplayer.

Test multiplayer with two separate browser instances, not two contexts in one:
`e2e/tests/social-p2p.spec.ts` explains why. The shared Appathon browser test
expects every game's contract to say `network_access: false`, so this game will
need its own case.
