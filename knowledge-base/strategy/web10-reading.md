# web10 Reading: plan

**Status, 28 December 2026:** READ-1 is built locally in
[`appathon/reading/`](../../appathon/reading/README.md). The rest is proposed.
This plan does not authorize deployment or real pupils' data.

**Operator direction:** true to Kumon's reading program, with the same care and
detail as [web10 Math](web10-math.md), on paper and written by hand on screen.

## What Kumon does

Two published tables list every block of ten sheets:

- [International, 2015](https://kumon.sg/wp-content/uploads/2021/08/Table-of-Learning-ENGLISH.pdf):
  27 levels, with aims, target times and sample pages. **We follow this one.**
- [North America, 2010](http://files.ctctcdn.com/c0f824da001/da664fa7-bac7-4bca-a931-baf82c7ed630.pdf):
  24 levels (G, H and I are not split), with the books each level reads.

[Kumon's own summary](https://kumon.co.uk/english) groups them into six stages.

| Stage | Levels | What changes |
|---|---|---|
| Repeat and recite | 7A, 6A | Point at a picture and word, repeat it, then say it alone |
| Read and write words | 5A to 2A | Letter sounds, blends, spelling patterns, word types |
| Build sentences | AI to CII | Sentence parts, tense, who/what/where/when/why/how |
| Build paragraphs | DI to FII | Clauses, topic, main idea, reason and result, condensing |
| Summarize | GI to III | One paragraph, then several, then a whole passage |
| Critique | J to L | Structure, character, irony, tragedy, written comment |

How it differs from Math:

- **Speed is not measured at first.** The international table gives no target time
  for 7A to 5A. Times start at 4A.
- **Reading aloud is the work.** By the end of 2A a student reads about 50 words
  aloud, fluently, within a minute.
- **Writing grows slowly:** trace a letter, a word, a sentence; copy; then write
  alone; then write from memory.
- **New words are counted.** 7A introduces 306, 6A 210, 5A 113, 4A 225, 3A 181.
- **Whole stories close each stretch.** From A to F, most sections end with one.

## Every level

Blocks are ten double-sided sheets. Times are minutes per sheet.

| Level | Blocks in order | Time |
|---|---|---|
| 7A | Familiar words 10, review 4, word stories 6 | none |
| 6A | Vocabulary review 3, simple phrases 7, sentence patterns 10 | none |
| 5A | Letter tracing 7, sound parts 8, letter review 1, word tracing 4 | none |
| 4A | Letter combinations 10, rhyming 5, sentence tracing 5 | 1–2 |
| 3A | Spelling patterns 7, take the tail 4, syllables 3, sentence copying 6 | 1–2, then 1.5–2.5 |
| 2A | Word puzzle 6, function of words 9, oral reading 5 | 1–2 |
| AI | Simple sentences 6, basic expressions 5, story, short sentences 5, vocabulary 2, story | 1–2 |
| AII | Writing from memory 5, story, sentence topics 4, story, thought sequence 6, vocabulary 2, story | 2–3 |
| BI | Subject and predicate 4, the past 4, story, modifiers 4, statements 4, vocabulary 2, story | 2–3 |
| BII | Defining words 5, story, identifying ideas 5, story, compare and contrast 5, vocabulary 2, story | 2–3 |
| CI | Parts of a sentence 5, expressions 6, story, sentence construction 5, vocabulary 2, story | 2–4 |
| CII | Statements 5, story, organizing information 5, story, synthesizing ideas 5, vocabulary 2, story | 2–4 |
| DI | Complex sentences 9, story, statements from paragraphs 7, vocabulary 2, story | 3–5 |
| DII | Topic 5, story, main idea 3, story, paragraph development 7, vocabulary 2, story | 3–5 |
| EI | Links within sentences 9, story, diagramming paragraphs 7, vocabulary 2, story | 3–5 |
| EII | Scene transition 5, story, underlining 3, story, reason and result 7, vocabulary 2, story | 3–5 |
| FI | Referring words 4, interpreting text 7, story, requirements of questions 5, vocabulary 2, story | 3–5 |
| FII | Unraveling text 5, story, recounting events 3, story, concision 7, vocabulary 2, story | 3–5 |
| GI | Reading impressions 5, paragraph elements 12, sentiment 3 | 3–6 |
| GII | Summary with diagrams 5, single paragraph 10, comprehension 5 | 3–7 |
| HI | Reading perspectives 5, paragraph connections 12, character variations 3 | 4–7 |
| HII | Key word relationships 5, summary over paragraphs 10, comprehension 5 | 4–8 |
| II | Broader view 5, expanding on ideas 12, inference 3 | 4–7 |
| III | Topics in context 5, explaining the summary 10, comprehension 5 | 4–8 |
| J | Introduction to critique 6, essay structure 7, character analysis 7 | 6–12 |
| K | Plot 4, setting and atmosphere 4, irony 3, comedy 4, content evaluation 5 | 7–14 |
| L | Figurative language 5, interpretation 5, tragedy 5, critical writing 5 | 7–14 |

## What is built: our Level 3 (Kumon 5A)

This is where reading and handwriting start together, so it gains most from
writing on screen. All 20 blocks and 200 sheets exist.

| Sheets | Kumon section | Ours |
|---|---|---|
| 1–70 | Letter tracing | l i t j · o c a e · d g q s · n m h r · b p u f · v w x y · z k, then all 26 |
| 71–150 | Sound parts | Short a (two blocks), i, o, e, u; change only the middle sound; all mixed |
| 151–160 | Letter review | a to z in order, tracing more each time |
| 161–200 | Word tracing | Phrases, short sentences, longer sentences, ten three-line stories |

Inside a block the steps are:

- **A letter** gets four sides: very large with numbered strokes and arrows;
  three in a row; inside whole words; then mixed with earlier letters.
- **A sound pattern** joins two parts (`c` + `at`), then supplies the ending,
  then the start, then the whole word. Later sides mix in earlier patterns.
- **A sentence** is read aloud first; then one word is traced, then another,
  then both.

Kumon's sample shows `l`, a plain straight stroke, on the first sheet. The table
does not give the rest of the letter order, so that order is ours: straight,
round, humped, looped, then slanted.

Automated tests hold these rules:

- No letter is asked for before it has been taught.
- Every sentence uses only three-letter words a student can sound out, plus
  eleven sight words: a, the, I, is, in, on, and, see, has, my, to.
- Every letter fits its box, and a careful trace of each question is accepted.

**Checking:** the app marks anything not fully traced. A grown-up listens and
marks what was not read well. It suggests the next sheet from accuracy alone,
since this level has no target time.

**Originality:** letter shapes, sentences, stories and page design are ours.
Pictures are Noto Emoji (Apache 2.0). No Kumon pages are copied and their name is
not used in the product.

## Known gaps

- **Letter sounds.** "Hear it" uses the device's voice, which says words well but
  says letter *names*, not sounds. A person must model the sounds for now.
  Recorded sounds are READ-2.
- **Pictures.** Emoji show objects well but actions poorly. Words without a clear
  picture show only the word, so a student can read rather than guess.
- **Our word count is not matched to Kumon's 113.** Their word list is not
  published.

## Order of work

- [✓ 6.84.0 local] **READ-1:** Level 3 (5A), sharing Math's sheet engine.
- [ ] **READ-2 Sounds:** record the letter sounds and blends once, by a person
  with a clear accent. Done when every Letter and Sound sheet can be used without
  a grown-up saying the sound first.
- [ ] **READ-3 Level 4 (4A):** blends, `sh`/`ch`/`th`, rhyming, sentence tracing,
  with target times.
- [ ] **READ-4 Levels 5 and 6 (3A, 2A):** spelling patterns, syllables, copying,
  word types, and one-minute oral reading. Needs capital letters and a timer the
  grown-up starts.
- [ ] **READ-5 Levels 1 and 2 (7A, 6A):** mostly pictures and audio, so after
  READ-2.
- [ ] **READ-6 Sentences (AI to CII):** needs 15 original stories and
  answers written freely. Gemma transcribes; a person judges.
- [ ] **READ-7 Paragraphs onward:** real books. Kumon's lists include several in
  the US public domain (*The Wizard of Oz*, *Black Beauty*, *Alice in Wonderland*,
  *Tom Sawyer*). Newer ones need permission, so we would pick others.

Student records, placement and accounts are shared with Math; see MATH-2 to
MATH-4 in the [Math plan](web10-math.md).

## Open decisions

1. Who records the sounds? A real voice is better than a synthetic one here.
2. American or British sounds and spelling? Built as American for now.
