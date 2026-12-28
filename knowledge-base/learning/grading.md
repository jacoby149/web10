# Grading with Gemma 4

**Status: planned, not built.** This is MATH-5 on the [roadmap](roadmap.md).

The teacher photographs a stack of finished pages. The app reads the handwriting,
marks what it is sure of, and asks about the rest.

## The rule

**The model reads. Code marks. The teacher decides.**

1. The QR code says which page it is; the corner marks straighten the photo.
2. Code cuts out each answer box. Work written on screen skips both steps.
3. Gemma answers one question: "What is written here?", or "unreadable". It is
   never shown the right answer, so it cannot lean towards it.
4. Code compares that with the answer key.
5. The teacher checks everything wrong or unreadable before it counts.

## Why test first

[Gemma 4](https://raw.githubusercontent.com/google-gemma/docs/main/docs/models/gemma-4/model-card.md)
is Apache 2.0, reads images, and lists handwriting recognition. Its card gives no
score for children's handwriting, so we have to measure that ourselves.

- **Models:** E4B, 12B and 26B A4B, on the same pages.
- **Pages:** labelled by a person, with reversed digits, erasures and crossed-out
  answers. Scans from the old project can start the set.
- **Report two numbers separately:** wrong answers marked right, and right answers
  marked wrong. The first is worse, because nobody notices it.

## Reading is different

- **Tracing** is already checked by code: how much of each letter the pen followed.
  No model is needed.
- **Reading aloud** needs a listener. A grown-up does that for now.
- **Written sentences** (from Kumon AI on) can have several right answers. Gemma
  can transcribe them, but a person judges.

## Where it runs

In a small separate service. The app is static, and the model does not belong in
the web10 API. Whether that is the rack or the teacher's own computer waits for the
test, which will show what size of model is needed.
