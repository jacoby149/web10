# web10 Reading

Built: Units R1 to R3, with 20 sets and 200 double-sided sheets, a test for each
unit, and two aptitude tests. The whole path is in the [program](program.md); the
code is in
[`appathon/learning/reading/`](../../../appathon/learning/reading/README.md).

## What is built

| Unit | Sets | Sheets | Content |
|---|---|---|---|
| **R1 Letter Shapes & Sounds** | 7 | 70 | Letters grouped by how the pen moves |
| **R2 Sound Families** | 8 | 80 | Short a, i, o, e and u; one sound changes; all mixed |
| **R3 Alphabet & First Reading** | 5 | 50 | a to z, phrases, sentences, mini-stories |

Letters come in seven groups: straight (l i t j), round (o c a e), curves and tails
(d g q s), humps (n m h r), loops (b p u f), slants (v w x y) and zigzags (z k).

## Inside a set

- **A letter** gets four sides: very large with numbered strokes and arrows; three in
  a row; inside whole words; then mixed with earlier letters. Every
  group ends by reviewing all letters so far; the last has twelve sides covering all 26.
- **A sound family** joins two parts (`c` + `at`), then supplies the ending, then the
  start. Every set ends with at least six sides of mixed whole words, and from the
  second set on these bring back earlier families.
- **A sentence** is read aloud first. Then one word is traced, then another, then both, twice.

There is no target time. Speed should not count while letters are new.

## Tests

| Test | Covers | Questions |
|---|---|---|
| Aptitude test 1 | R1, R2 | 22 |
| Aptitude test 2 | R2, R3 | 13 |
| Unit tests | One unit each | 26, 16, 10 |

Tests leave letters out instead of showing them in gray. The device can say a word,
but never a sentence or the alphabet, because that would give the answer. A grown-up
listens to the reading and marks it. How results are used is in
[the method](../method.md#tests).

## Rules the tests in code hold

- No letter is asked for before it has been taught.
- Sentences use only three-letter words a student can sound out, plus eleven sight
  words: a, the, I, is, in, on, and, see, has, my, to.
- The R1 unit test asks for all 26 letters.
- No test page prints one of its own answers.

## Whose work it is

Letter shapes, order, sentences, stories and page design are ours. Pictures are Noto
Emoji (Apache 2.0).

## Known gaps

- **Letter sounds.** Device voices say words well but say letter *names*, not sounds.
  A person must model the sounds until they are recorded (READ-2 on the
  [roadmap](../roadmap.md)).
- **Pictures.** Emoji show objects well but actions poorly.
- Each test has one version, so taking it again repeats the same questions.
