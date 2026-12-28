# Adding a unit

1. **Pick the next planned unit** in the [Math](math/program.md) or
   [Reading](reading/program.md) program.
2. **Design the sets yourself.** List the skills in the order they depend on each
   other. Give each set as many sheets as the step needs. Do not work from another
   program's level chart or worksheets.
3. **Write it down** in the subject's README before coding.
4. **Add the sets as data** in `program.ts`. The unit test is added for you in Math;
   in Reading, list which sets each page asks about.
5. **Add an aptitude test** that overlaps the unit before it.
6. **Add a rule only if none fits.** Rules live in `generate.ts`.
7. **Draw it** in `page.ts`. `layout()` must return every answer box, because writing,
   checking and grading all use it.
8. **Write tests that hold the teaching rules**: ranges, no repeats on a side, nothing
   used before it is taught, boxes that do not overlap.
9. **Look at the sheets.** Print a packet too. Open the first, a middle and the last sheet of each set, and
   every test, on a desktop, on a 375px phone and as a PDF. Check the production build
   too: it once loaded styles in a different order from the dev server.
10. **Update the docs**: the subject's README and program, the [roadmap](roadmap.md)
    and the changelog.

## Checks that have caught real mistakes

- Does the picture have one obvious word? A haircut is a poor picture of "wig".
- Can a child guess the answer without reading or calculating?
- Is there room for a child's handwriting? Math boxes print at
  least 12 mm tall.
- Do sentences use only words already taught?
- Does a test print its own answer, or hint at it with the size of a gap?
- Does each new set still include some earlier material?

## Commands

From `appathon/`:

```sh
bun run dev                    # http://127.0.0.1:5173/learning/
bun run check                  # types
bunx vitest run learning       # program, page and tracing rules
bunx playwright test e2e/learning.pw.ts e2e/math.pw.ts e2e/reading.pw.ts
BUILD_LEARNING=1 bun run build # not part of the default site
```
