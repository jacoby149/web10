# web10 Math: plan

**Status, 28 December 2026:** MATH-1 is built locally in
[`appathon/math/`](../../appathon/math/README.md). The rest is proposed. This plan
does not authorize deployment, real pupils' data, or a paid model host.

**Operator direction:** stay true to the program, and support both paper and
writing by hand on screen, like the Painter app.

web10 Math prints small-step math packets, lets a teacher track each student,
and later grades photographed pages with Gemma 4. It revives Jacob's Uncommon
Core project (2020–2023).

## What Kumon does

Main source: Kumon's own
[Table of Learning Materials](https://kumon.sg/wp-content/uploads/2021/08/Table-of-Learning-Maths.pdf)
(2012–2018 editions). Editions differ: an
[older centre summary](https://kumonkanatanorth.blogspot.com/2013/03/kumon-math-curriculum-learning-materials.html)
puts subtraction in 2A, while this table starts it at A81. We follow this table.

- A main level is 200 double-sided sheets, in blocks of 10. Each block changes
  one small thing.
- From 4A up, each block has a target time per sheet, including corrections.
- [Fast time: advance. Slow time: repeat. In between: the instructor decides](https://origin.kumon.co.jp/ktrie/english/column/page10.html).
- [Students start below what they can already do](https://origin.kumon.co.jp/ktrie/english/column/page08.html),
  so early sheets score 100%.
- [Mistakes are corrected by the student until the sheet is 100%](https://origin.kumon.co.jp/ktrie/english/column/page09.html),
  and grading happens as soon as possible.
- [New ideas arrive through a worked example](https://www.kumongroup.com/eng/about-kumon/method/small-steps/explanation/),
  not a lecture.

| Kumon level | Content |
|---|---|
| 6A, 5A | Count to 10; read numbers to 50 |
| 4A | Trace, then write numbers to 50 |
| 3A | Numbers to 120; add 1, 2, 3 |
| 2A | Add 4 through 10 |
| A | Sums to 28; subtract from numbers up to 20 |
| B | Column addition and subtraction, 2 and 3 digits |
| C | Times tables; multiply and divide by 1 digit |
| D | 2-digit multiplication; long division; reducing fractions |
| E | Four operations with fractions |
| F | Three or more fractions; order of operations; decimals; word problems |
| G–I | Negatives and algebra; simultaneous equations and graphs; factoring and quadratics |
| J–O | Advanced algebra through calculus |

## Where the old code differs

| | Uncommon Core | Kumon |
|---|---|---|
| One-digit addition | One level, about 107 pages | 410 sheets, 3A71 to A80 |
| What grows | Both numbers grow together (`onedigit()`) | The added number stays fixed while the starting number grows |
| Mixing | Shuffled from the start | Mixed review only after each small set |
| Subtraction | Reuses the addition pairs | Its own path: −1, −2, −3, then larger starting numbers |
| Time | Not recorded | Decides advance or repeat, with accuracy |
| Placement | At the first level failed | Comfortably below it |
| Repeat rule | Every 4 packets: back 3 packets if the average is under 80% or any is under 60% | Per block, with instructor judgment |

Keep from the old project: deterministic shuffling, 4-page packets, the roster,
several adults per student, manual grade override, printed feedback, and Niki's
classroom notes (bigger digits, more space, stay under 10 for longer, usable
without a parent).

## Part 1: packet generator

A block is data, not code:

```ts
{ name: 'Add 1', detail: 'from numbers up to 12', perSide: 6, minutes: [1, 2],
  rule: { kind: 'fixed', op: '+', sets: [{ b: 1, max: 12 }], prev: 0 },
  example: { op: '+', a: 3, b: 1 } }
```

Three rules (`run`, `fixed`, `within`) cover the first slice; columns, times
tables, division and fractions add more later. The same block, sheet and
generator version always produce the same page, so a repeat is the same sheet and
an answer key can always be rebuilt. In Part 2 the packet also stores its printed
problems, so later generator changes cannot alter old grades.

First slice, 60 blocks (600 sheets):

| Sheets | Steps |
|---|---|
| 3A 1–70 | Number order to 100, then 120 |
| 3A 71–130 | +1, starting numbers up to 12, 18, 24, 30, 60, 1000 |
| 3A 131–160 | +2, up to 14, 18, 32 |
| 3A 161–200 | +3, up to 14, 21; then +1 to +3 mixed |
| 2A 1–70 | Review; +4 up to 12, 16; +5 up to 12, 15; mixed to +5 |
| 2A 71–130 | +6 up to 12, 14; +7 up to 11, 13; mixed to +7 |
| 2A 131–200 | +8 up to 11, 12; +9 up to 12; +9 and +10; mixed to +10 |
| A 1–80 | Review; sums to 12, 15, 18, 20, 24, 28; summary |
| A 81–130 | −1, −2, −3; mixed to −3; mixed to −5 |
| A 131–200 | From numbers up to 10, 11, 12, 14, 16, 20; summary |

Steps inside a 10-sheet block are not in the published table. Those are ours to
design and test with students.

Each page prints a student label, sheet ID, start and finish time, a QR code,
corner marks and fixed answer boxes. That lets Part 3 work without reprinting.

**Paper and screen are the same page.** One drawing, measured in millimetres,
is printed or written on. On screen the student writes with a finger, stylus or
mouse; a phone shows one question at a time. The clock starts at the first mark.
A grown-up taps wrong answers, the student fixes them until every answer is
right, and the first-try score is kept. Handwriting is saved as strokes, so
Part 3 can read screen work without a photo.

**Originality:** the method and topic order guide us. Topic order, number ranges
and target times follow the published table. We write our own problems, examples,
art and level names. No Kumon sheets are copied and
their name is not used in the product. Kumon codes stay in
planning docs: 3A, 2A and A are our Levels 4, 5 and 6.

## Part 2: students and teachers

- **A student is a record, not an account.** The teacher adds a first name or
  nickname and a starting point. The student can work on paper forever.
- **Linking is optional.** The teacher can later invite a student's or parent's
  web10 username. History stays in place.
- **Teacher screens:** roster, print today's packets, enter time and grade,
  student progress, sharing.
- **Placement:** a short test finds the first shaky block; the app suggests
  starting well before it.
- **Next step:** the app suggests advance, repeat or "your call"; the teacher
  confirms. Starting rule: at least 90% on the first try and within the fast
  time advances; under 80% or past the slow time repeats. These percentages are
  our guesses, to tune with use.

Storage uses existing web10 documents and groups, with no `api/` change (D60):

| Service | Holds |
|---|---|
| `web10_math_students` | Label, starting point, archived flag |
| `web10_math_packets` | Sheet range, generator version, printed problems |
| `web10_math_results` | Time, answers, marks, corrections, teacher decision |

Two current node rules shape this:

1. A group member can read everything in that group. Each student therefore
   gets a private group; a class-wide group would show parents other children.
2. A member can also add documents, and only an author can edit their own. The
   app must count grades only from that student's teachers. Results are added,
   never overwritten, and the current position is calculated from them.

## Part 3: Gemma 4 grading

[Gemma 4](https://raw.githubusercontent.com/google-gemma/docs/main/docs/models/gemma-4/model-card.md)
is Apache 2.0, reads images, and lists handwriting recognition. Its card gives
no score for children's handwriting, so we measure before trusting it.

1. The QR code identifies the page; corner marks straighten the photo.
2. Code cuts out each answer box.
3. Gemma only transcribes: "what is written here?", or "unreadable". It never
   sees the expected answer, so it cannot lean towards it.
4. Code compares the transcription with the answer key.
5. The teacher checks unreadable and wrong answers before anything is final.

Test E4B, 12B and 26B A4B on the same labelled pages, including reversed digits,
erasures and crossed-out answers. The old sample scans can start that set.
Report wrong answers marked right separately from right answers marked wrong.

The app is static, so the model runs in a small separate grader. It does not go
into the web10 API. Where it runs is an open decision.

## Order of work

- [✓ 6.83.0 local] **MATH-1 Sheets:** 60 blocks, answer keys, print layout and
  on-screen handwriting. Work is saved in the browser only. Open: a real printer,
  a real tablet and stylus, and a student.
- [ ] **MATH-2 Teacher:** roster, packets, manual time and grade, progress,
  advance/repeat. Done when a teacher can run a student with no account for a
  week, and one family cannot read another's records.
- [ ] **MATH-3 Linked accounts:** parent, student and co-teacher access.
- [ ] **MATH-4 Placement and levels B–D.**
- [ ] **MATH-5 Grader:** measurement first, then photo upload and review.
- [ ] **MATH-6 Levels 6A–4A and E–F.** G and above later.

MATH-5's measurement can run alongside MATH-2 once MATH-1's page layout is fixed.

## Before real pupils

The node operator can read stored data (D41). Collect no birthdays, schools or
surnames, keep records private by default, and delete page photos after grading
unless the teacher keeps them. Children's privacy law needs a proper review
before anyone outside a private trial uses this.

## Open decisions

1. Gemma on the rack, or on the teacher's computer? Recommended: decide after
   the measurement shows which size is needed.
