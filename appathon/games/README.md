# Games sequence

These are separate, small web apps in one Appathon workspace. Shared code lives
in `../shared/`; each game's rules and state stay in its own folder.

## Sequence

1. **Snake** — playable local smooth-field game in **Classic** (single apple,
   no bonus star) and **Bonus** (timed 50-point star every fifth bite) modes,
   buffered keyboard/touch/swipe controls with collision grace, pause, restart
   confirmation, per-mode local best score, and tests. (The older connected
   score demo remains separately at [`/docs/snake/`](https://www.web10.app/docs/snake/).)
2. **Bubble Shooter** — playable local hex-grid game with two URL-backed scored modes: **Ceiling** (lowering ceiling every few shots, clearing advances the level with a bonus) and **Waves** (foul pips pushing new top rows in on misses across escalating waves), plus unit and browser tests.
3. **Kiln Drop** — original `9×16` ceramic polyomino falling-block game with mixed 1- to 5-cell glazed molds (plus a rare amber Chip every second bag), impressed non-color tile stamps, kiln-lane column guides, glaze-match bonuses, Heat streak multipliers (`×1`–`×4`), a side hold tray, URL-backed **Studio** / **Calm** modes (`?mode=studio|calm`), touch drag/tap/swipe controls, procedural ceramic Web Audio foley, and per-mode leaderboards.
4. **Minesweeper** — playable with Beginner/Intermediate/Expert presets, safe first click, flags, timer, chord reveal, and tests.
5. **Solitaire (Klondike)** — playable with Draw-1/Draw-3 modes, legal moves, undo, auto-complete, and win detection.
6. **Spider Solitaire** — playable with 1/2/4 suit presets, same-suit sequence moves, hints, undo, and automatic K–A run clears.
7. **Brick Breaker** — playable across 3 levels with multi-hit bricks, paddle angle control, 8 classic falling power-ups (`E` wide, `N` narrow hazard, `M` multi-ball, `C` catch, `L` lasers, `F` fireball, `S` slow, `+1` ship), lives, pause, and restart confirmation.
8. **Diggity Run** — audiobook-only storybook Kitty/Dog skyline player inspired by the 2017 `DiggityDog` project: streams human-narrated Archive.org LibriVox classics (or local audio files) and silently aligns public-domain Wikisource text using on-device Whisper speech-to-text anchors cached in IndexedDB. Zero browser TTS.
9. **Web10 Quest** — real-time 2D pixel adventure with a Ranger and an Alien hero: smooth 4-direction movement with walk-up back sprites, swappable A/B weapons (hold-to-charge spin attacks, Spoon 3× reflect, elemental combos), enterable village houses & secret cellars, endless 8-dungeon Vault worlds with Rift Gate progression and stacked world mutators, 6-tier loot, and a 729M-combo Mad-Libs questline.
10. **Math Run** — playable multiplication grid runner inspired by the original `Math Run` concept, in Flow mode (passively learning multiplication tables across `R × C` tiled rectangles) with per-table focus (2×–12×).
11. **Web10 Worlds** — playable voxel building: three seeded worlds, eight wands, day and night,
    autosave in this browser, world files. See [`web10-worlds/NOTES.md`](web10-worlds/NOTES.md).
12. **web10 paintball** — playable PG-13 3D ball shooter: eight arenas, customizable floating shapes, bots,
    ten-minute rounds, invite links, discover-board open lobbies, and web10 WebRTC multiplayer.
    See [`web10-paintball/NOTES.md`](web10-paintball/NOTES.md).
13. **Logic Grid** — classic logic grid puzzles in **Small** (`3×4`), **Medium** (`4×4`),
    and **Large** (`4×5`) sizes, deterministically generated and verified uniquely solvable by pure deduction
    with zero guessing, complete with Auto-X, multi-step Undo, clue check-off, Check errors, Hint (unranked),
    shareable `?size=&seed=` links, and timed leaderboards per size.
14. **Sky Flap** — crisp one-tap endless flight through painted sky pillars with forgiving hitboxes,
    in-world personal best marker, morning-to-sunset-to-starlight sky cycle, Web Audio synth, and instant retries.
15. **2048** — warm ceramic tile-merging classic in **4×4** and **5×5** modes (`?size=4|5`) with smooth
    sliding transitions, swipe/keyboard controls, unranked Undo, win/keep-going flow, and per-size leaderboards.
16. **Stack** — minimalist isometric one-tap tower slicer with generous perfect-alignment snapping,
    streak-based slab growth, tumbling sliced overhangs, shifting pastel skies, and zoom-out tower reveal.
17. **Web10 Blocks** — lacquered `8×8` polyomino tray puzzle with touch-offset drag-and-drop, tap-to-place
    and keyboard support, live clear-line preview glow, combo multipliers, and shattering clear particles.

The separate [`../art/`](../art/) lane holds Voxel Painter, Painter Studio, and
generative Art Toys. Voxel Painter is a creation tool; Web10 Worlds is the game.
They have separate formats, folders, and acceptance gates.

Each game has its own look and fills the screen; see `design.md` section 10. Shared
structure is in `../shared/play.css`, shared behaviour in `../shared/play.ts`.

Each game provides keyboard and touch controls, URL-backed meaningful views, an
assistant capability contract, and tested restart/empty/error states. Game
state stays local until the person explicitly chooses to save or share.
