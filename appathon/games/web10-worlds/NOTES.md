# Web10 Worlds

**Playable, local only.** Three seeded worlds to walk, fly and build in, on
desktop and phone. Nothing here talks to web10.

## The pieces

| File | What it does |
| --- | --- |
| `blocks.ts` | 31 blocks and how each treats light, feet and faces |
| `terrain.ts` | 128 x 64 x 128 worlds from a seed: Skylands, Island, Meadow |
| `world.ts` | Edits, undo and redo, the versioned save file and its checks |
| `wands.ts` | Aiming, and Hand, Box, Walls, Ball, Line, Stretch, Paint, Grow |
| `body.ts` | Walking, jumping, swimming, flying, bumping into things |
| `light.ts` | Daylight and lamp glow, re-solved only near an edit |
| `mesh.ts` | Turns a 16 x 16 chunk into vertex bytes with corner shading |
| `sky.ts` | Morning, noon, dusk, night, and the fade between them |
| `shaders.ts`, `renderer.ts` | Raw WebGL2: chunks, sun shadows, water, clouds, wand ghost |
| `store.ts` | Autosave in this browser, one record per world |
| `sound.ts` | The knock of a block going down or coming up |
| `game.ts` | Controls, bar, dialogs, files, address, the frame loop |

## Rules to keep

- A save file holds the seed plus what changed, so the ground must never drift.
  If terrain output changes on purpose, bump `TERRAIN_VERSION`. A test guards it.
  Where you start standing is not saved ground and may move freely.
- Block numbers are part of the save format. Add at the end, never renumber.
  The shaders hold 32 colours and all 32 are used: raise both `[32]` arrays first.
- `plan()` feeds both the ghost preview and the real edit. Anything random in it
  must depend only on the spot, or the preview will lie.
- The mouse may refuse to be captured. Dragging then looks, and clicks still build.

## Not known yet

- Smooth on an Apple laptop. Not tried on a real phone. Without a graphics card
  it lowers its resolution but still runs at only a few frames a second.
- Two tabs on the same world overwrite each other; the last to save wins.

Out of scope until separately agreed: web10 saving, sharing, building together,
survival mode. No Minecraft name, assets or code.
