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

| Time | Reading |
|---|---|
| At or under the fast target (with high accuracy) | Easy |
| Between the two | Fine for now |
| At or over the slow target (or low accuracy) | Shaky, so it counts toward bringing the set back |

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
| Next step | The next sheet in the plan; repeats are arranged when the plan ends |
| Same sheet again | Deterministic seeded generation (`GENERATOR_VERSION`) |

## The plan

Work is set in **plans of one or two weeks**. A plan does not change while it runs. A
shaky sheet is corrected until it is right, and the student carries on to the next one.

When the plan ends, the app looks at all of it together and lays out the next:

| What the plan showed | The next plan |
|---|---|
| Every day went well | All new work |
| A day got shaky | Starts at that day and repeats everything after it, good days included, then new work |
| That day was a repeat and is still shaky | Starts at the beginning of that set, or of the set before |
| A unit test under 90% | The last two sheets of each missed set, then the test again |
| Sheets not reached | Carried over |

A day is shaky when at least half its sheets were slow or under 80% right. Good days after
it are repeated too, because later work leans on earlier work. Passing the unit test
settles everything before it. Days follow the plan, not the calendar.

A plan is sized for five days a week at the chosen sheets a day, so two a day is ten
sheets. It ends when its days are up or every sheet is done, and a unit test always closes
it. The next one starts with its first finished sheet, so a holiday does not use it up.
Changing the sheets a day or the length counts from the next plan, unless this one has not
been started. The whole plan can be printed at once.

A grown-up can skip the repeats before a plan starts, or use "Move here" on any set, which
starts a new plan there. Extra practice is recorded without changing the plan.

**Finding a level.** An aptitude test with nothing missed leads to a harder one; one missed
from its first set leads to an easier one.

**Looking ahead.** Dates come from how far the student really moved in the last four
weeks, so repeats and days off are included. Until there are six results over about five
days, they come from the plan's sheets a day, five days a week, with one in five repeated.
Changing the amount starts the measuring again.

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
