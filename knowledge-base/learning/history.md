# Where this came from: Uncommon Core

Between 2020 and 2023 Jacob built Uncommon Core: a worksheet generator, a PHP site
for teachers and parents, and a grader that read scanned pages. It was inspired by
the Kumon method. web10 Learning keeps the general ideas (small steps, daily practice,
fixing mistakes) and uses its own curriculum.

## What the first version taught us

- One level for all of one-digit addition was far too big a step.
- Growing both numbers at once hid the pattern. Keep one fixed.
- Shuffling came too early. Show the order first.
- Without recording time, a slow perfect score looked the same as an easy one.
- Placing a student at the first thing they failed made the start feel hard.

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

**Not answered yet:** M1 starts with number order to 20 and assumes a child can write
digits. The slow work under 10 belongs to M0, which is not built.
