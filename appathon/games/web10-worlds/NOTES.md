# Web10 Worlds

**Playable, local-first with web10 sync and live WebRTC multiplayer.** Three
seeded worlds to walk, fly and build in, on desktop and phone. Nothing leaves
the browser until you sign in or follow a `?join=` world link.

## The pieces

| File | What it does |
| --- | --- |
| `blocks.ts` | 31 blocks and how each treats light, feet and faces |
| `terrain.ts` | 128 x 64 x 128 worlds from a seed: Skylands, Island, Meadow |
| `world.ts` | Edits, undo/redo (preserving others' edits), undoable reset, save file format and checks |
| `ledger.ts` | Per-block last-write-wins timestamp ledger and run packing for multi-person merging |
| `realm.ts` | Per-world invite-only web10 group (`web10_worlds` + `web10_world_chat`, `owner`/`builder`/`viewer`/`link`) |
| `chat.ts` | Pure per-world chat cleaning, validation, dedupe/sort, formatting, and teleport spot math |
| `party.ts` | Live WebRTC peer links via `sdk/dist/rtc/index.js` for positions, block edits, and chat |
| `online.ts` | Sync loop, debounced layer saves, polling fallback, and builder demotion adoption |
| `wands.ts` | Aiming, and Hand, Box, Walls, Ball, Line, Stretch, Paint, Grow |
| `body.ts` | Walking, jumping, swimming, flying, bumping into things |
| `light.ts` | Daylight and lamp glow, re-solved only near an edit |
| `mesh.ts` | Turns a 16 x 16 chunk into vertex bytes with corner shading |
| `sky.ts` | Morning, noon, dusk, night, and the fade between them |
| `shaders.ts`, `renderer.ts` | Raw WebGL2: chunks, sun shadows, water, clouds, wand ghost, other players |
| `store.ts` | Autosave in this browser, supporting multiple named saves per world seed |
| `sound.ts` | The knock of a block going down or coming up |
| `game.ts` | Controls, bar, dialogs, worlds shelf, invite flow, files, address, the frame loop |

## Rules to keep

- A save file holds the seed plus what changed, so the ground must never drift.
  If terrain output changes on purpose, bump `TERRAIN_VERSION`. A test guards it.
  Where you start standing is not saved ground and may move freely.
- Block numbers are part of the save format. Add at the end, never renumber.
  The shaders hold 32 colours and all 32 are used: raise both `[32]` arrays first.
- `plan()` feeds both the ghost preview and the real edit. Anything random in it
  must depend only on the spot, or the preview will lie.
- The mouse may refuse to be captured. Dragging then looks, and clicks still build.
- Every block edit carries a timestamp (`ledger.ts`); demoting or removing a
  builder adopts their standing blocks into the owner's layer first so their
  building stays.

## Not known yet

- Smooth on an Apple laptop. Not tried on a real phone, Safari, or Firefox.
  Without a graphics card it lowers its resolution and runs slowly.
- Tested against a local web10 node (`bun run test:stateful`), not a live
  public node over TURN/NAT.

Out of scope until separately agreed: survival mode. No Minecraft name, assets or code.
