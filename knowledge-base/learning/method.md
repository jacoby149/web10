# The method

web10 Learning uses mastery learning: short daily sheets, tiny steps, a comfortable
starting point, and mistakes fixed before moving on. These are common teaching
ideas. The sequence, sheets, pacing and tests are our own.

## The ideas

**One small step at a time.** Units hold named sets of double-sided sheets. Each
set isolates one change — for example, keeping the added number fixed while the
starting number grows — and carries as many sheets as that step actually needs.

**Start comfortably.** Placement finds the first shaky spot, then starts well
before it on work that feels easy. Early perfect scores build focus, confidence,
and steady habits. Ability, not age or school grade, sets the starting point.

**Every sheet ends at 100%.** The student finds and fixes their own mistakes. The
adult marks what is wrong without giving away the answer, and checks promptly.

**Time shows ease.** A slow 100% is different from an effortless 100%. Where speed
belongs (arithmetic fluency, not early letter tracing), each set carries a rough
fast/slow pace computed from its question count:

| Time | Suggestion |
|---|---|
| At or under the fast target (with high accuracy) | Move on |
| Between the two | Teacher's choice |
| At or over the slow target (or low accuracy) | Repeat the sheet |

It is only a guide. The teacher may overrule it either way.

**Learn from a worked example.** New operations arrive with a short visual example
right on the sheet instead of a lecture.

**Repeat the same sheet.** Repetition builds fluency. It is not a punishment.

## How we apply it

| Idea | In web10 Learning |
|---|---|
| Small steps | Variable-size sets (`M2.1`, `R1.3`), each changing one thing |
| 100% | Unfinished or wrong items stay ringed until fixed; the first-try score is kept |
| Time | Starts at the first pencil mark, pauses while waiting to be checked |
| Next step | "Ready for the next sheet", "Do this sheet again" or "Teacher's choice" |
| Same sheet again | Deterministic seeded generation (`GENERATOR_VERSION`) |

## What the app chooses

A grown-up never has to look for a sheet. After each result the app decides:

| Result | Next |
|---|---|
| Quick and accurate | The next sheet |
| In between | The same sheet once more, then on |
| Slow, or under 80% right | The same sheet again |
| Three hard tries in a row | Back to the start of the set before |
| Unit test under 90% | The last two sheets of each weak set, then the test again |
| Aptitude test with nothing missed | A harder aptitude test, if there is one |
| Aptitude test missed from the first set | An easier aptitude test, if there is one |

A paper sheet entered without a time is judged on accuracy alone. A grown-up can press
"Move on anyway", simply do the next sheet, or use "Move here" on any set. Other extra
practice is recorded without moving the student.

**Looking ahead.** Dates come from how far the student really moved in the last four
weeks, so repeats and days off are included. Until there are six results over about five
days, they come from the chosen sheets a day, five days a week, with one in five repeated.
Changing the daily amount starts the measuring again.

**Our own numbers:** at least 90% right first time counts as accurate, and under
80% suggests repeating. Our pace targets start at 5–6 seconds/question (fast) and
10–14 seconds/question (slow). All cut-offs are starting guesses to tune with
real students.

## Tests

**An aptitude test finds a starting point.** Each covers two units, and the tests
overlap so there is one near most students. Questions run from easy to hard. The
student leaves out what they do not know.

| Result | Suggested start |
|---|---|
| Two misses close together | One set before the first of them |
| Only misses that stand alone | The last set missed |
| Nothing missed | The next unit after the test's range |

**A unit test closes a unit.** At 90% or more the student moves on. Below that, the
app lists the sets to practice.

Tests are not timed, and there is no fixing step: the first check is the result.
The rules and the 90% are our starting guesses. A teacher can always choose
differently.
