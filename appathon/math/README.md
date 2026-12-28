# web10 Math

Small-step math sheets to print, or to write on by hand on screen. The plan,
sources and next steps are in
[`web10-math.md`](../../knowledge-base/strategy/web10-math.md).

## How it works

- **`program.ts`** is the curriculum as data: 3 levels, 20 blocks each, 10
  double-sided sheets per block.
- **`generate.ts`** turns a sheet into problems. The same sheet always has the
  same problems. Bump `GENERATOR_VERSION` before changing any of them.
- **`page.ts`** draws the page in millimetres. Print, screen and answer key share
  it, and `layout()` gives the position of every answer box.

Choosing, writing, checking, printing and saving come from
[`shared/sheets/`](../shared/sheets/), which web10 Reading uses too. Handwriting is
stored as strokes in page coordinates, in this browser's `localStorage`; nothing is
sent anywhere.

URLs: `?level=5`, `?sheet=4-071&side=b`, `?sheet=4-071&q=3` (one question),
`?print=4-071&n=5&key=0`.

## Development

From `appathon/`:

```sh
bun run dev                       # http://127.0.0.1:5173/math/
bunx vitest run math
bunx playwright test e2e/math.pw.ts
BUILD_MATH=1 bun run build        # not in the default games.web10.app build
```
