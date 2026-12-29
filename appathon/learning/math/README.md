# web10 Math

Small-step math sheets to print, or to write on by hand on screen. The plan,
sources and next steps are in
[knowledge base](../../../knowledge-base/learning/math/README.md).

## How it works

- **`program.ts`** is the curriculum as data: units of sets, each with
  as many double-sided sheets as its step needs, plus unit and aptitude tests.
- **`generate.ts`** turns a sheet into problems. The same sheet always has the
  same problems. Bump `GENERATOR_VERSION` before changing any of them.
- **`page.ts`** draws the page in millimetres. Print, screen and answer key share
  it, and `layout()` gives the position of every answer box.

Choosing, writing, checking, printing and saving come from
[`sheets/`](../sheets/), which web10 Reading uses too. Handwriting is
stored as strokes in page coordinates, in this browser's `localStorage`, and never
sent anywhere. Results are saved to web10 only if a grown-up turns that on.

URLs: `?unit=M2`, `?sheet=M2.1-03&side=p2`, `?sheet=M2.1-03&q=3` (one question),
`?sheet=M2.T` (unit test), `?sheet=M.A1` (aptitude test), `?print=M2.1-01&n=4&key=0`.

## Development

See [`learning/README.md`](../README.md) for commands.
