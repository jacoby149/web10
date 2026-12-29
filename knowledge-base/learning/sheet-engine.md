# The sheet engine

Math and Reading are two sets of content on one engine,
[`appathon/learning/sheets/`](../../appathon/learning/sheets/).

## One page, three uses

A page is a drawing 196 by 314 units, the shape of half a Letter sheet. On paper one
unit is 0.64 mm. The same drawing is printed, written on, and filled in as the
answer key. So an answer box is in the same place everywhere.

Every page carries corner marks and a QR code such as `W10MATH/6/M2.1-03p1`: subject,
generator version, set, sheet and side. They are there so a photo can be
straightened and recognized later. Nothing reads them yet.

## Printing

Printing is made for 8.5 × 11 paper turned sideways, on both sides. Each paper holds two
sheets: two fronts on one face and their backs on the other. The backs swap places, so
with the printer set to **flip on short edge** each lands behind its own front. Cut along
the dashed line for two double-sided half-page sheets. Four sheets use two papers, and
their answers fit on one more. An odd sheet or a test leaves the other half blank.

Margins are 7 mm. Answer boxes print at least 12 mm tall.

## Answer keys

Every sheet and test in both subjects has one. Packets print with it unless told otherwise,
or it prints alone. On screen, **Answers** shows it at any time, before, during or after
writing, and the student's own writing comes back when it is hidden. Nothing guards it: a
student who looks is only skipping their own practice. Missing or traced letters are filled
in red, and Math shows its working. Tests hold every page to having a complete key.

## What happens to a sheet

```mermaid
flowchart LR
  W[Write] --> C[Grown-up checks]
  C -->|something wrong| F[Fix]
  F --> C
  C -->|all right| D[Done: next, again, or teacher's choice]
```

- **Write.** Finger, stylus or mouse, with four pens, an eraser and undo. Once a
  stylus is used, touch no longer draws, so a palm can rest. Phones show one
  question at a time.
- **Check.** Unfinished questions start out marked. The grown-up taps the others
  that are wrong. The right answers are shown. In Math the device can
  [mark them first](grading.md).
- **Fix.** Wrong ones stay ringed. The first-try score does not change. Tests skip
  this step.

## Handwriting

Ink is stored as strokes in tenths of a page unit, not as a picture.
It stays sharp at any size and can be cut out box by box for
[grading](grading.md).

## Saving

Work is in this browser's `localStorage`, one entry per sheet
(`web10-math:v2:<student>:M2.1-03`). Nothing is sent anywhere;
marking downloads its reader but uploads nothing. See
[students and teachers](students-and-teachers.md).

## Sheets never change quietly

Questions come from a seeded shuffle, so a sheet is identical every time. Each
subject has a `GENERATOR_VERSION`. Snapshot tests fail if a published sheet
changes. When a change is intended, raise the version; saved work from the old
version is then ignored instead of landing on different questions.

## Files

| File | Job |
|---|---|
| `subject.ts` | What a subject must supply |
| `app.ts` | Choosing, writing, checking, printing |
| `course.ts` | Units, sets, tests and sheet ids |
| `curriculum.ts` | The whole path and the list of aptitude tests |
| `placement.ts` | Turns a test result into a starting point |
| `deal.ts` | Seeded shuffling that covers every item before repeating |
| `frame.ts` | Corner marks, header, QR code |
| `ink.ts` | Strokes, erasing, "is there writing here?" |
| `answer.ts` | Finds the student's answer in a box and frames it for the reader |
| `reader.ts`, `reader.worker.ts` | Reads handwritten numbers on the device |
| `students.ts` | Who is learning on this device |
| `progress.ts` | Checking, next-step advice, saving |
| `speech.ts` | Reads words aloud with the device's own voice |
