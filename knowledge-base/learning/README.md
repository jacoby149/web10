# web10 Learning

A child does one small sheet a day, gets it right, and moves on when it is easy.
A teacher can see where each child is. web10 Learning makes those sheets, for
paper or for writing by hand on screen.

It has two subjects, built on one sheet engine:

| Subject | Built so far | Code |
|---|---|---|
| [web10 Math](math/README.md) | 600 sheets: numbers to 120, adding, taking away | [`appathon/learning/math/`](../../appathon/learning/math/README.md) |
| [web10 Reading](reading/README.md) | 200 sheets: letters, sounds, first sentences | [`appathon/learning/reading/`](../../appathon/learning/reading/README.md) |

**Status, 28 December 2026:** live at [learning.web10.app](https://learning.web10.app/)
(Cloudflare Pages `web10-learning`). Work still saves in the browser only — there
are no student records yet, and no child has used it.

## Find what you need

| Question | Page |
|---|---|
| Why are the steps so small? When does a child move on? | [The method](method.md) |
| What does every level teach, in order? | [Math program](math/program.md) · [Reading program](reading/program.md) |
| What have we built, and what is ours? | [Math](math/README.md) · [Reading](reading/README.md) |
| How do pages, handwriting and checking work? | [The sheet engine](sheet-engine.md) |
| How do I add a level? | [Adding a level](adding-a-level.md) |
| How will teachers, parents and students fit in? | [Students and teachers](students-and-teachers.md) |
| How will Gemma 4 grade? | [Grading](grading.md) |
| What did we decide, and what is still open? | [Decisions](decisions.md) |
| What comes next? | [Roadmap](roadmap.md) |
| Where did this come from? | [Uncommon Core](history.md) |

New here? Read the method, then one subject, then the roadmap.

## Rules that do not bend

1. **True to the program.** Order, ranges and target times follow Kumon's
   published tables. Where the tables are silent, we say the step is ours.
2. **Our own work.** We write the problems, words, stories, art and level names.
   No Kumon page is copied, and their name stays out of the product.
3. **Paper and screen are the same sheet.** Neither is the lesser version.
4. **A published sheet never changes quietly.** Old answers must still match.
5. **A person decides.** The app and the model suggest; the teacher has the last
   word.
6. **The node stays generic.** Learning uses ordinary web10 documents and groups,
   with no `api/` change (D60).

## Keeping this true

Change the page here in the same pull request as the code. Task status lives in
the [roadmap](roadmap.md) and the shared lane queue; what shipped lives in the
[changelog](../changelogs/CHANGELOG.md).
