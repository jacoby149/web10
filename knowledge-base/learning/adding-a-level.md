# Adding a level

Work from the source to the sheet, in this order.

1. **Read the published blocks.** Start from the [Math](math/program.md) or
   [Reading](reading/program.md) program, then open the original table for exact
   ranges, target times and the sample page.
2. **Write down what the table does not say.** The steps inside each ten sheets
   are ours. Record them in the subject's README before coding.
3. **Add the blocks as data** in `program.ts`: 20 blocks, each with a name, detail,
   rule and target time (`null` where speed should not count).
4. **Add a rule only if none fits.** Rules live in `generate.ts`.
5. **Draw it** in `page.ts`. `layout()` must return every answer box, because
   writing, checking and grading all use it.
6. **Write tests that hold the teaching rules**, not only the code: ranges, no
   repeats on a side, nothing used before it is taught, boxes that do not overlap.
7. **Look at the sheets.** Open the first, a middle and the last sheet of each
   block, on a desktop, on a 375px phone and as a PDF. Check the production build
   too: it once loaded styles in a different order from the dev server.
8. **Update the docs**: the subject's README, the [roadmap](roadmap.md) and the
   changelog.

## Checks that have caught real mistakes

- Does the picture have one obvious word? A haircut is a poor picture of "wig".
- Can a child guess the answer without reading or calculating?
- Is there room for a child's handwriting? Boxes are at least 14 mm tall.
- Do sentences use only words already taught?
- Does each new block still include some earlier material?

## Commands

From `appathon/`:

```sh
bun run dev                    # http://127.0.0.1:5173/learning/
bun run check                  # types
bunx vitest run learning       # program, page and tracing rules
bunx playwright test e2e/learning.pw.ts e2e/math.pw.ts e2e/reading.pw.ts
BUILD_LEARNING=1 bun run build # not part of the default site
```
