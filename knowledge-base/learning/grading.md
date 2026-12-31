# Grading on the student's device

**Status: built for Math written on screen.** Photos of paper sheets are not built.
This is MATH-5 on the [roadmap](roadmap.md).

A student finishes a sheet, then the phone, tablet or computer in front of them reads
the answers and marks them. The writing never leaves the device.

## The rule

**The model reads. Code marks. A person has the last word.**

1. Nothing is read until the student taps **I'm done**.
2. Code finds the answer: the lowest line of writing where the answer belongs, so a
   new answer under a crossed-out one is the one that counts.
3. The model is asked only "Read the handwritten number."
4. Code compares the number with the answer key.
5. Anything that does not match is marked, with what was read beside it. A person can
   change any mark, with the right answers in view. The student sees the marks without the answers. After a correction, only what was redone is read again.

Marking comes first, on devices with WebGPU. The first finished sheet asks before
downloading; **Mark it for me** offers it again later. After that, finished sheets are marked without asking,
until someone taps **Mark it myself**. If the device cannot run the reader, a person
marks as before.

## The model

[LFM3-VL-2B](https://huggingface.co/LiquidAI/LFM3-VL-2B), chosen by the operator, in the
[browser version](https://huggingface.co/onnx-community/LFM3-VL-2B-ONNX), pinned to one
revision. About 1.3 GB, downloaded once from Hugging Face and kept by the browser.

Its [licence](https://huggingface.co/LiquidAI/LFM3-VL-2B/blob/main/LICENSE) allows free
commercial use only while a company's yearly revenue is **under $10 million**. Past that,
web10 needs a paid licence or another model.

## What we measured

120 numbers of one to four digits, built from real pen strokes by 14 writers
([UCI pen digits](https://archive.ics.uci.edu/dataset/81/pen+based+recognition+of+handwritten+digits)).
Half are wrong answers, one digit off. 28 December 2026, on an M3 Mac.

| Version | How it was asked | Read correctly | Wrong marked right | Right marked wrong |
|---|---|---|---|---|
| Mac (MLX, 4-bit) | **Just read it** | **118 of 120** | **0 of 60** | **0 of 60** |
| Mac (MLX, 4-bit) | Told how many digits to expect | 117 | 0 | 1 |
| Mac (MLX, 4-bit) | Also shown the writer's own digits | 116 | 0 | 1 |
| Mac (MLX, 4-bit) | Told the right answer, asked if it matches | – | **13 of 60** | 1 |
| **Browser (4-bit), as shipped** | **Just read it** | **118 of 120** | **0 of 60** | **0 of 60** |

About a third of a second per answer. Then three whole sheets in the real app, 50 answers
in one writer's digits with 6 wrong on purpose: all 6 were caught, and 3 right answers were
misread and marked wrong (942 as 342, 661 as 330, 949 as 349). That is why a person looks
over what is marked.

- **Never tell the model the answer.** It agrees with it too often. A wrong answer
  marked right is the worst mistake, because nobody notices it.
- **Samples of a student's own writing did not help here,** so none are kept yet. The
  differences are too small to rule the idea out; try it again on children's writing.

**These writers were not young children.** Reversed digits, wobbly lines and rubbed-out
work are untested. Collect about ten finished sheets, with a parent's okay, before
trusting the marks without looking.

## Not built

- **Paper:** photograph a page, straighten it by its corner marks, read the page code,
  then cut out each box. Marking is the same after that.
- **Phones:** not tested on a real one. The model may need more memory than some allow.
- **Reading:** tracing is checked by code already, and a person listens to the reading
  aloud. No model is needed.
