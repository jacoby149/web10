# Students and teachers

**Status: planned, not built.** This is MATH-2 and MATH-3 on the
[roadmap](roadmap.md), and it serves both subjects.

A teacher has eight students. Five are too young for accounts. The teacher adds
each one by first name, prints today's sheets, enters the time and score, and sees
who is ready to move on. Later, one parent asks to follow along. The teacher
invites that parent's web10 account, and nothing already recorded is lost.

## How it should work

- **A student is a record, not an account.** They can work on paper forever.
- **Linking is optional.** The teacher can invite a student's or parent's web10
  username later.
- **Several adults per student**, as in the old project.
- **Teacher screens:** roster, print today's packets, enter time and score,
  progress, sharing.
- **One roster for both subjects.** A child may be on a different level in each.

## Where it is stored

Ordinary web10 documents, with no `api/` change:

| Service | Holds |
|---|---|
| `web10_learning_students` | Name to show, starting point per subject, archived flag |
| `web10_learning_packets` | Subject, sheet range, generator version, printed questions |
| `web10_learning_results` | Time, answers, marks, corrections, teacher decision |

Two current node rules shape the design:

1. **A group member can read everything in that group.** So each student gets a
   private group. One group for a class would show parents other people's children.
2. **A member can also add documents, and only an author can edit their own.** So
   the app counts grades only from that student's teachers. Results are added,
   never overwritten, and the current position is worked out from them.

## Before real children use it

- The node operator can read stored data (D41). Say so plainly to teachers.
- Collect no birthdays, schools or surnames.
- Keep records private by default.
- Delete page photos after grading unless the teacher keeps them.
- Get a proper review of children's privacy law before anyone outside a private
  trial uses this.
