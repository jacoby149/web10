# Web10 Worlds: notes for picking this up

**Status, 25 December 2026: paused, not playable.** The engine underneath is
written and unit tested. There is no page, renderer, controls, sound or saving
yet, so nothing links here and nothing has been seen on a screen.

## What exists

| File | What it does |
| --- | --- |
| `blocks.ts` | 31 blocks and how each treats light, feet and faces |
| `terrain.ts` | 128 x 64 x 128 worlds from a seed: Skylands, Island, Meadow |
| `world.ts` | Edits, undo and redo, the versioned save file and its checks |
| `wands.ts` | Aiming, and Hand, Box, Walls, Ball, Line, Stretch, Paint, Grow |
| `body.ts` | Walking, jumping, swimming, flying, bumping into things |
| `light.ts` | Daylight and lamp glow, re-solved only near an edit |
| `mesh.ts` | Turns a 16 x 16 chunk into vertex bytes with corner shading |
| `engine.test.ts` | 17 tests; run `bunx vitest run games/web10-worlds` |

## Rules to keep

- A save file holds the seed plus what changed, so the ground must never drift.
  If terrain output changes on purpose, bump `TERRAIN_VERSION`. A test guards it.
- Block numbers are part of the save format. Add at the end, never renumber.
- `plan()` in `wands.ts` should feed both the ghost preview and the real edit.

## The intended look and play

These are the builder's proposals, not operator decisions.

- Skylands first: floating islands over a sea of clouds, a cottage, a blossom
  tree, plank bridges and a stream falling off the edge.
- Flat colour with soft corner shade and long sun shadows, not pixel textures.
- Raw WebGL2, no new dependency. Morning, noon, dusk and night, with lamps glowing.
- A slow orbit of the world behind a small title and Play button.
- Desktop: mouse look, WASD, right click builds, left click digs, double-tap Space flies.
- Phone: thumb stick, drag to look, tap to build, a Build/Dig switch.
- World type and seed in the URL; autosave in this browser only.

## Left to do, in order

1. `renderer.ts`: chunks, sky, shadows, water, wand ghost. Look at it before going on.
2. `index.html`, `game.ts`, stylesheet: controls, block bar, wand picker, save and open file.
3. `assistant-contract.json`, the Vite entry, a shelf cover, the tile count in `e2e/play.pw.ts`.
4. Browser tests, then screenshots at desktop and 375px.

## Known loose ends

- Grow uses `world.changed()` to vary its trees. That scans the whole world, too
  slow for a live preview. Give it a cheap seed that stays put between preview and click.
- Terrain has only been checked by tests. Expect to tune it once it is visible.
- Frame rate and phone performance are unmeasured.

Out of scope until separately agreed: web10 saving, sharing, building together,
survival mode. No Minecraft name, assets or code.
