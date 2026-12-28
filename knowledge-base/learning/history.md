# Where this came from: Uncommon Core

Between 2020 and 2023 Jacob built Uncommon Core: a worksheet generator, a PHP site
for teachers and parents, and a grader that read scanned pages. Its aim was to
teach math the way Kumon does. web10 Learning is the second attempt.

## Where the old progression differed

| | Uncommon Core | Kumon |
|---|---|---|
| One-digit addition | One level, about 107 pages | 410 double-sided sheets |
| What grows | Both numbers together | One number stays fixed while the other grows |
| Mixing | Shuffled early | Mixed review after each small set |
| Subtraction | Reused the addition pairs | Its own path: −1, −2, −3, then larger numbers |
| Time | Not recorded | Decides whether to move on, with accuracy |
| Placement | At the first level failed | Comfortably below it |

## What we kept

- The same sheet always has the same problems.
- Students as records, managed by teachers.
- Several adults per student, with one or more in charge.
- Fixed answer boxes and an id on every page, for grading.
- A teacher can overrule any grade.

The old grader found digits with a small model trained on MNIST, and its phone
photo route was switched off as unreliable. That is why
[grading](grading.md) starts with a test.

## Notes from a classroom

These came from a teacher who used the old sheets. They still apply:

- Children reverse digits, and the order of digits.
- Some can do the math but cannot yet write the numbers.
- Digits, lines and spaces need to be bigger.
- Give an example.
- Stay with numbers up to 10 for much longer. Work with numbers to 20 before
  counting to 50.
- "=" means "the same as", not "write the answer here".
- It must work with a teacher alone, without a parent.
- Teachers choose what to share with parents.

**Not answered yet:** our first math level starts at numbers past 50. The slow work
under 10 belongs to the counting and writing levels, which are not built.
