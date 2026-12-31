# Students and teachers

**There is one app.** Grown-ups and students use the same screens: whoever holds the
device picks who is learning. There is no separate teacher app.

## Built

- **Home:** each student, their week, and one button for today's next sheet.
- **A page per student:** today's work, where they are, when they should finish each unit,
  accuracy, time, practice days, what needs more time, and every finished sheet.
- **Finding a level:** pick what feels comfortable; the test moves up or down from there.
- **See why:** what set off each plan, in plain words, with a way to choose differently.
- **Paper:** print today's packet or the whole week, a cover on each day's packet and an answer book for the grown-up, then enter results one after another.
- **A fixed plan:** one or two weeks of daily packets, 1 to 10 double-sided sheets a day in
  each subject, set under Plan settings. It starts at one week and 5 a day. See [the method](method.md#the-plan).
- **Sign in:** the first screen leads with it, and the account button is the one the games use.
  Signing in also turns on saving, so students, results and progress follow the grown-up.
  "Try it first" works without an account: everything stays in the browser, nothing is sent,
  and the app says so until someone signs in. Signing out stops saving.
- **Nothing is public.** The account card links to the grown-up's profile, but there are no
  leaderboards and no student or result appears on it.

## How it is stored

Ordinary web10 documents, with no `api/` change. Each student has a private, unlisted group,
`web10-learning-<id>`.

| Service | Holds |
|---|---|
| `web10_learning_students` | First name |
| `web10_learning_results` | One document per finished sheet or grown-up decision (a move, a new amount, or a different start) |

- **Results are only added.** Position, next sheet and charts are worked out from them
  (`plan.ts`, `stats.ts`), so two devices cannot overwrite each other.
- **The browser's copy is the working copy** (`record.ts`), so it all works offline and
  catches up later (`cloud.ts`).
- **Only the owner's own documents count.** Anything else in the group is ignored.
- **One device, two accounts:** each account sees only its own students. Signing out
  hides them; it does not erase the browser's copy.
- **Removing a student** erases their documents and group, and other devices follow.
- **Unfinished handwriting stays on the device** it was written on.

## Planned

- **Linked accounts (MATH-3):** invite a parent or co-teacher to one student. Groups are
  already one per student, because members can read everything in a group. Results from
  other adults will need a list of who may add them.

## Before real children use it

- The node operator can read stored data (D41). Say so plainly to teachers.
- Collect no birthdays, schools or surnames.
- Keep records private by default.
- Delete page photos after grading unless the teacher keeps them.
- Get a proper review of children's privacy law before anyone outside a private
  trial uses this.
