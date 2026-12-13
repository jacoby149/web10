# Luna-Only PCOT: Working-Idea Trace

This page defines a supplemental debugging aid for file-modifying work done by
the Luna model, whose internal reasoning is not exposed to the operator. The
goal is to make the **idea and choice behind a code change** visible, so the
operator can steer before implementation and later debug a failure against the
intent that produced it.

Here, **PCOT** means a concise, user-visible summary of the decision process:
the plausible approaches, their meaningful tradeoffs, and why one was selected.
It is not a dump of private, token-by-token chain-of-thought.

## Trigger and scope

- Trigger only when the active model identity supplied by the harness/session
  explicitly identifies Luna, and the task will modify files.
- Do not trigger for Sol, Astra, other model identities, read-only questions,
  explanations, or searches. Being a GPT/OpenAI model alone is not sufficient.
- If the harness does not expose the active model identity, or the identity is
  unclear, do not assume this Luna-only procedure applies.
- This is an outward-facing implementation-intent trace, not a request to
  reveal private chain-of-thought, hidden reasoning, or every intermediate
  thought. Never fabricate a rationale after the fact.

The general AI Use Theory flow (orient → generate → compare → repair) remains
model-agnostic. This trace is a separate Luna-only companion.

## What to record

Before editing, briefly record:

1. **Observed problem:** what behavior or evidence prompted the change.
2. **Working idea:** the diagnosis or hypothesis, labeled as uncertain when it
   is not yet established.
3. **Options and tradeoffs:** when multiple approaches are genuinely viable,
   show the meaningful options before coding. For each, summarize the benefit,
   cost, risk, or constraint that matters. This is the “on one hand / on the
   other hand” part—do not bury it in a retrospective explanation.
4. **Decision:** name the chosen approach and why it wins given the evidence and
   constraints; note what evidence would make you reconsider it. If there is no
   meaningful alternative, say so briefly rather than inventing one.
5. **Expected behavior:** what observable result would support the idea, plus
   the relevant acceptance bar.

During the work, report meaningful changes in understanding as they happen:
what new information arrived, what it changes (and does not change), which
options remain live, and what the next safe step is. For complex or branching
work, use a chronological series of short PCOT blocks so the operator can see
the reasoning evolve. Keep the original hypothesis and pre-edit choice visible;
append corrections instead of silently replacing the initial rationale. Skip
routine tool-call narration.

## Keep inference separate from authorization

The attached Qwen example shows the value of tracing implications—and the risk
of promoting an implication into approval. Distinguish:

- **Stated fact:** what the operator explicitly said.
- **Inference:** what that statement may imply, with uncertainty visible.
- **Decision:** what the operator explicitly settled.
- **Authorization:** what actions the operator has approved.

New information can resolve one open question without settling every adjacent
decision. A previous explicit hold remains in force unless the operator clearly
overrides it. Do not treat “it is easy to amend later” as permission. If a
consequential record or action depends on an inferred decision, show the
interpretation and ask before treating it as settled.

At closeout, compare **expected behavior with observed behavior**. Name the
checks and their actual outcomes, what changed, and any unresolved gap. A passing
local test is not proof of a stronger gate it did not exercise.

## Lightweight format

Put the concise PCOT summary in an italicized Markdown blockquote. The quote
renders as a visually secondary, recessed note in chat; keep the actual answer
or implementation action outside it as ordinary text. Do not add an “Answer”
heading—the contrast in formatting is the label. The exact shade is owned by the
chat renderer, not hardcoded in the text.

Start the quote with a short italicized PCOT label that says what the summary is
doing. Examples: *PCOT · comparing approaches*, *PCOT · integrating new
information*, *PCOT · checking what is settled*, or *PCOT · weighing tradeoffs*.

> *PCOT · integrating new information*
>
> *New information: [operator statement or observed evidence].*
>
> *What it changes: [resolved fact/question]. What it does not settle:
> [adjacent open decision or authorization].*
>
> *Options still live: [A and tradeoff] / [B and tradeoff]. Current read:
> [explicit fact vs. inference, with uncertainty].*
>
> *Next safe step: [action within clear authorization]. Before [consequential
> action], I need confirmation of [open decision].*
>
> *After implementation: expected [behavior], observed [result]. Checks:
> [outcomes]. Remaining gap: [limit or none].*

[The direct answer or action follows here in ordinary, unquoted text.]

Keep it proportional: compare only the real contenders and only the tradeoffs
that could change the choice. Use multiple blocks only when the work genuinely
branches or new evidence changes the read. The point is to expose enough of the
decision's evolution to steer and debug a mismatch, not to produce a running
transcript of cognition.
