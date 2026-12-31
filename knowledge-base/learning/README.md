# web10 Learning

A student does a few short sheets a day, fixes mistakes until every answer is right,
and moves on when accuracy and ease show they are ready. The app keeps each
student's place, chooses what comes next, and shows where their pace leads. web10 Learning makes those sheets for paper or handwriting on
screen.

Two subjects run on one sheet engine:

| Subject | Built so far | Code |
|---|---|---|
| [web10 Math](math/README.md) | Units M1 to M10, adding to long division: 1,314 sheets, 10 unit tests, 6 aptitude tests | [`appathon/learning/math/`](../../appathon/learning/math/README.md) |
| [web10 Reading](reading/README.md) | Units R1 to R3: 200 sheets, 3 unit tests, 2 aptitude tests | [`appathon/learning/reading/`](../../appathon/learning/reading/README.md) |

**Status, 28 December 2026:** live at [learning.web10.app](https://learning.web10.app/)
(Cloudflare Pages `web10-learning`). One app serves grown-ups and students. A grown-up can
save students and results on their own web10 (6.101.0, in code, not yet on the live
site). No child has used it.

## Find what you need

| Question | Page |
|---|---|
| How does the method work, and how are tests used? | [The method](method.md) |
| What is the whole curriculum? | [Math program](math/program.md) · [Reading program](reading/program.md) |
| What is built right now? | [Math](math/README.md) · [Reading](reading/README.md) |
| How do pages, handwriting and checking work? | [The sheet engine](sheet-engine.md) |
| How do I add a unit or set? | [Adding a unit](adding-a-level.md) |
| How will teachers, parents and students fit in? | [Students and teachers](students-and-teachers.md) |
| How does the device mark sheets? | [Grading](grading.md) |
| What did we decide, and what is still open? | [Decisions](decisions.md) |
| What comes next? | [Roadmap](roadmap.md) |
| Where did this come from? | [Uncommon Core](history.md) |

## Rules that do not bend

1. **Original curriculum.** We use mastery-learning principles, not anyone else's
   syllabus, sheet numbering, block counts, time charts, problems, stories, or art.
   No third-party program name appears in the product.
2. **Small, variable steps.** Each set changes one skill and carries only as many
   sheets as that skill needs — not a fixed quota.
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
