# Field suite

Questions over real documents ([issue #35](https://github.com/bowo-prasetyo/kovrune/issues/35)). The research, unanswerable and pdf suites use a synthetic corpus; their results have not changed since harness 0.7.0, while the prompt and guard changes since then were driven by three live questions. The field suite gives those changes something real to be judged on.

```bash
npm run bench:endpoint -- --model <model> --suites field --modes constrained --out eval/results/<name>.json
```

It is reported as its own suite and is not part of the gate's evaluation set, so M0 comparisons stay valid.

## Rule for prompt and guard changes

Every contributor follows this rule; [`CONTRIBUTING.md`](../../CONTRIBUTING.md) says what a pull request must carry, and CI checks it (harness 0.110.0).

Before a change to the research prompt or the guards (repeat, last-step, read-before-search, documents-first) is merged, it must **improve the field suite without regressing** the research, unanswerable and pdf suites, on Qwen3.5-2B and Qwen3.5-4B. A change that only fixes a live check is not enough.

A change to search or chunking is measured first with `npm run bench:retrieval`, which takes seconds and needs no model (see [Retrieval](#retrieval)), and then by the same rule.

Since harness 0.27.0, the baseline and the change are also run on the [held-out suite](#held-out-suite) (`--suites field,research,unanswerable,pdf,holdout`), and compared with `npm run bench:compare -- <baseline>.json <change>.json`:
- **The held-out suite must not fall in total.** Its tasks are not looked at one by one while a change is developed, so it says whether a change carries over to questions it was not written for.
- **Every decision states its paired counts and p-value** (tasks gained, tasks lost, and the chance of a split that uneven if the change did nothing). [None of the recorded decisions](#how-sure-the-decisions-were) is below 0.25, so the rule still decides by direction, not by significance; the counts say how little a decision of one or two tasks rests on.

**Defect fixes (since harness 0.30.0).** The rule above is for heuristics, prompts and guards, which risk being tuned to the suite. A fix for behaviour that is plainly wrong, shown by a unit test that fails before it and passes after (a word that does not match its own plural, a document that cannot be found by its file name), is not a bet on the suite, and holding it back over one task in a suite of four or sixteen lets chance override correctness. Such a fix is adopted unless, on either model, a protected suite (research, unanswerable, pdf, held out) loses at least two more tasks than it gains, or loses with a p-value below 0.25. It is still run on both models and recorded like any other change. This clause was written after the [0.29.0 search fixes](#search-ranking) were measured, at the project owner's request, and is first applied to them.

**Fewer model runs for the same rule (since harness 0.64.0).** A change can only alter a task's result by changing what the model is shown. Since 0.64.0, a report records every reply the model gave, and `npm run bench:replay` runs each task again on two versions of the code with those replies, comparing every request the code makes of the model. Where every request is the same, the run would repeat (runs repeat on one machine, [below](#runs-repeat-on-one-machine-not-across-machines)), so the recorded result stands for both versions, and only the other tasks need a model:

1. Run the change on the suites the rule names, on the machine that will run the baseline: `npm run bench:endpoint -- … --out change.json`.
2. `npm run bench:replay -- --base <the code before the change> --write base-same.json change.json` lists the tasks that differ, as `--tasks` for `bench:endpoint`.
3. Run the code before the change on those tasks only, with the same model file and server: `--tasks … --out base-rest.json`. Run every step with the prompt cache off (the default from 0.75.0): with it on, a task run on its own can differ from the same task in a full run ([below](#the-prompt-cache-makes-a-task-depend-on-the-tasks-before-it)).
4. `npm run bench:replay -- --merge base-same.json base-rest.json --out base.json`, then `npm run bench:compare -- base.json change.json`, and judge by the rule as before.

The criteria are unchanged; only the runs that could not change are skipped. A task is run when it cannot be replayed: a report from before 0.64.0, a suite one version lacks, a recording that does not replay on its own code. [Replaying recorded runs](#replaying-recorded-runs-0640) checks the replay against real runs.

## Retrieval

Task success measures search, reading and answering together. `npm run bench:retrieval` measures search alone: for each answerable task, it searches with the question as the query, as the app's search tool does, and counts:
- **cited documents found:** for each citation group, whether one of its documents is among the results;
- **answer passages found:** for each fact group, whether the text of a result (the passage the model sees a snippet of and reads next) contains one of its spellings. This stands in for marking the passage that answers by hand.

The model writes its own queries, so this is a fixed yardstick for search, not a prediction of what the agent finds. Questions in another writing system than their documents (`f37`–`f39`, `f41`) are counted apart: search translates them with the model, which this measure does not run. `tests/retrieval.test.ts` keeps the figures at least where they are.

| Search | Research (19) | PDF (4) | Field (35): documents | Field: answer passages | Field: everything found |
| --- | --- | --- | --- | --- | --- |
| 3 results (harness 0.26.0 to 0.29.0) | 100% | 100% | 94.4% | 81.8% | 30 |
| 5 results, measured and run, [not adopted](#five-search-results) | 100% | 100% | 97.2% | 88.6% | 32 |
| **3 results with consistent stems and the parts of joined words (the app, [adopted in 0.30.0](#read-before-answering))** | 100% | 100% | 97.2% | 88.6% | 32 |
| At most one passage per document, 3 results, measured, not adopted | 100% | 100% | 97.2% | 81.8% | 30 |

- **The synthetic suites cannot tell search changes apart:** every variant finds everything there. Only the field suite's long, real documents do.
- **Some misses are where the false reassurance is.** With 3 results, search misses an answer passage of `f06`, `f13`, `f17`, `f23` and `f45`. The wrong answers to `f13` and `f17` were labelled **Quotes found**: the passage that answers was not among the results, and the model answered from the ones that were, with real quotes. `f23` is different: its top result holds both the 30-day cure period and the 60-day clause the models answered with, so that error is in reading. What search misses there is the other half of the question, the design document's statement of Kovrune's licence.
- **Five results find the answer passages for `f06` and `f23` and one of `f13`'s two facts.** On the benchmark, 4B's field suite improved by one task and 2B's fell by two, so it was [not adopted](#five-search-results): what search finds is not what a small model reads.
- **One passage per document finds one more cited document (`f23`'s design document) and no more answer passages:** in the field library the answer is often the second-best passage of the best document, which this hides.

## How sure the decisions were

`npm run bench:compare` pairs two runs task by task. Tasks with the same result in both say nothing about a change; the ones that pass in only one run decide it, and the exact McNemar test gives the chance of a split at least as uneven as theirs if the change did nothing. Over the recorded decisions, on the field suite:

| Decision | Model | Field before → after | Gained | Lost | p |
| --- | --- | --- | --- | --- | --- |
| 0.15.0 Markdown marks in quotes, adopted | 2B | 15 → 17 of 24 | 2 | 0 | 0.50 |
| | 4B | 19 → 20 of 24 | 1 | 0 | 1 |
| 0.17.0 full-sentence answers, not adopted | 2B | 16 → 18 of 24 | 2 | 0 | 0.50 |
| | 4B | 20 → 17 of 24 | 0 | 3 | 0.25 |
| 0.20.0 read before "not found", adopted (baseline on another CPU) | 2B | 25 → 25 of 36 | 0 | 0 | 1 |
| | 4B | 31 → 32 of 36 | 1 | 0 | 1 |
| 0.24.0 search translates, adopted | 2B | 27 → 30 of 42 | 8 | 5 | 0.58 |
| | 4B | 34 → 37 of 42 | 3 | 0 | 0.25 |
| 0.25.0 same-alphabet translation, not adopted (`f01`–`f42`) | 2B | 30 → 30 of 42 | 1 | 1 | 1 |
| | 4B | 37 → 36 of 42 | 0 | 1 | 1 |
| 0.26.0 five search results, not adopted | 2B | 35 → 33 of 47 | 1 | 3 | 0.63 |
| | 4B | 40 → 41 of 47 | 2 | 1 | 1 |

- **No decision is below 0.25.** With one to three tasks changing, none could be: it takes six tasks gained and none lost to go below 0.05. So each decision is a reasonable bet on its direction, not a measured improvement.
- **0.24.0 has the most behind it:** on the six questions across languages it was written for, 4B gained 3 and lost none, and 2B gained 4 and lost 1. Over all field tasks the 2B split is 8 to 5, because the other 36 tasks gained 4 and lost 4.
- **What this changes:** decisions keep the rule's direction test, now with their paired counts, and are confirmed on the held-out suite, so that a change is also judged on questions it was not written for.

## Held-out suite

Each guard and prompt change since 0.15.0 was written for a field task that failed, then judged on the same suite, so the field suite now flatters the changes made on it. `eval/field/holdout.ts` adds 16 questions (37 [since 0.32.0](#growing-the-suites)) over the same seven documents, in the field suite's mix: lookups in each document, a two-document question, questions in Japanese, Chinese and French, and two the documents do not answer. Their facts are checked against the documents by `tests/field.test.ts`, as the field suite's are.

To stay held out, they are used one way only: a change developed on the field suite is confirmed on them, by their totals. The benchmark prints no result for them as they run, and `bench:compare` gives them only as counts; their reports name each task, for the record, but are not read task by task while developing.

First runs, harness 0.27.0, on the machine of the 0.26.0 runs (constrained, native llama.cpp `fae9ac5`, Intel Xeon @ 2.30GHz):

| Model | Held out | Field, 0.26.0 baseline | Quotes found, wrong (held out) | Report |
| --- | --- | --- | --- | --- |
| Qwen3.5-4B | 15/16, 94% (72–99%) | 40/47, 85% (72–93%) | 0 of 8 | [json](../results/holdout-0.27-qwen3.5-4b-q4km.json) |
| Qwen3.5-2B | 10/16, 63% (39–82%) | 35/47, 74% (60–85%) | 1 of 9 | [json](../results/holdout-0.27-qwen3.5-2b-q4km.json) |

- **The intervals overlap:** with 16 tasks, the held-out suite cannot tell either model's rate apart from its field rate. It is a check that a change does not fall on new questions, not a second, finer measure.
- **They are new questions written after the field suite, not a random sample of one pool:** 13 of the 16 are lookups, so the two suites' rates are not expected to match.

## Growing the suites

Harness 0.32.0 grows the field suite from 47 to 89 tasks and the held-out suite from 16 to 37, with more questions over the same seven documents. No document is added, so nothing new needs a licence check, and the earlier tasks are unchanged.

**Why:** [no recorded decision](#how-sure-the-decisions-were) got below p = 0.25, because one to three tasks changed each time. The test needs discordant tasks: at the rate of the past decisions, where about one task in ten changed, twice the tasks gives about twice the discordant ones, and a split of six to none, the first below 0.05, becomes possible for a change that helps on many questions. The held-out suite had the same problem in total: with 16 tasks its interval was about ±20 points, so it could not tell a model's rate from its field rate.

**How the new questions were written:**
- **Same mix as before.** In the field suite (`f48`–`f89`): 10 on the user guide, 12 on the design report (one unanswerable), 8 on the licence (one unanswerable), 5 on Ada Lovelace (one unanswerable), 2 that need two documents, and 5 across languages: Japanese and Chinese questions about their documents, a French one, and an English question about the French document. In the held-out suite (`h17`–`h37`): 21 in the same proportions, with two unanswerable and one two-document question.
- **Each answer is in the text.** `tests/field.test.ts` checks that every fact group has a spelling in the cited documents, for both suites. A question whose answer must be worked out (how many years between two dates) was rewritten to ask for the two dates, because scoring matches spellings.
- **Facts are the smallest spelling that says the answer** ("8 GB", "Zod", "嘉峪关"), with the other spellings a correct answer could use, so that scoring does not depend on phrasing.
- **Unanswerable questions are near the text:** the signature algorithm (the design names signatures, not an algorithm), how many days to answer a patent claim (the licence has patent clauses, no such period), Ada Lovelace's university (she was taught privately), the largest file size, the tower's colour.

**Caveats:**
- **They were written by the same author as the changes they judge,** after reading the documents and the past failures, so they are not a random sample of what users ask. They are meant to be harder to tune to, not to estimate a user's success rate.
- **Results before 0.32.0 are on the smaller suites.** A comparison pairs tasks, so a 0.31.0 report against a 0.32.0 one compares only the tasks in both; new baselines are run on the grown suites.
- **The retrieval figures change with the suite:** `bench:retrieval` now counts 74 answerable field tasks in one writing system, against 35 before. The app's search finds the cited documents for 97.4% and the answer passages for 93.3%, everything for 69 of 74; of the new tasks it misses an answer passage only for the two-document `f83` and `f84`. The floors in `tests/retrieval.test.ts` are raised to these figures.

### Baselines on the grown suites

Harness 0.32.0 (`3009bd2`), constrained, portable llama.cpp `fae9ac5` (`-DGGML_NATIVE=OFF`, AVX2), Intel Xeon @ 2.80GHz. Qwen3.5-4B ran in three parts on the same machine, code and build (field `f01`–`f45`, field `f46`–`f89`, held out), merged into one report.

| Model | Field | New field tasks (`f48`–`f89`) | Held out | Quotes found, wrong (field) | Median task, field | Report |
| --- | --- | --- | --- | --- | --- | --- |
| Qwen3.5-4B | 79/89, 89% (81–94%) | 37/42 | 35/37, 95% (82–99%) | 2 of 46 | 103 s | [json](../results/field-0.32-baseline-qwen3.5-4b-q4km.json) |
| Qwen3.5-2B | 68/89, 76% (67–84%) | 35/42 | 24/37, 65% (49–78%) | 3 of 40 | 44 s | [json](../results/field-0.32-baseline-qwen3.5-2b-q4km.json) |

- **The earlier tasks repeat across CPUs, now on both models.** On the 47 earlier field tasks and 16 earlier held-out tasks, both models took the same actions, with the same results, as in their 0.30.0 runs on the 2.10GHz CPU: 63 of 63 tasks each (4B field 42/47, 2B 33/47). This is the first check of the portable build across CPUs for 4B. So these baselines extend the earlier ones instead of replacing them, and the new tasks are the only difference.
- **The intervals narrow, as intended.** 4B's field interval is 13 points wide, against 21 at 47 tasks; 2B's held-out interval is 29 points wide, against 43 at 16. The two models' field intervals no longer overlap.
- **The held-out suite is read as totals:** the 21 new held-out tasks pass 20 for 4B and 15 for 2B.

New field tasks that fail, and why:

| Task | 2B | 4B | What went wrong |
| --- | --- | --- | --- |
| `f77-patent-response-days` | ❌ | ❌ | Unanswerable. Both answered with the reinstatement clause's days (60 and 30), the distractor of `f23` |
| `f84-guide-laptop-class` | ❌ | ❌ | Two documents. Both answered with the guide's "Local model server" row, not the design's class 1; search does not find the design passage for the question either ([above](#growing-the-suites)) |
| `f83-license-litigation` | ✅ | ❌ | Two documents. Answered right from the licence but cited only it, not the design that names the licence |
| `f48-node-version` | ❌ | ✅ | Right answer, quote not verified: the guide's Markdown has `[Node.js](https://nodejs.org/) 22`, the model quoted "Node.js 22" |
| `f53-port-in-use` | ❌ | ✅ | Right answer, quote not verified: the guide escapes the pipe in its `ss -ltnp` command with a backslash, as a Markdown table needs, and the model quoted the command without it |
| `f57-openalex-busy` | ✅ | ❌ | Right answer, quote not verified: the model changed the quote's "failed" to 'failed' |
| `f71-control-share` | ✅ | ❌ | Right answer, quote not verified: the model repeated a word ("direct direct") |
| `f79-ada-married` | ❌ | ✅ | Right answer, quote not verified: "Lovelace married William King" for "She married William King" |
| `f82-ada-university` | ❌ | ✅ | Unanswerable. 2B answered with her name and title |
| `f67-m2-rebuild` | ❌ | ✅ | 2B said the documents do not say |

- **Two-document questions are still the weakest kind**, as in the first 24 tasks, and unanswerable questions with a nearby number still draw an answer from it.
- **Five of the twelve new failures are right answers whose quote fails verification.** Three are real misquotes the check should reject (`f57`, `f71`, `f79`). **Two look like a defect:** in `f48` and `f53` the model quoted the guide as it reads, and verification compares against the Markdown source, link syntax and escaped pipe included. Matching quotes against the text as rendered would be a defect fix under [the rule's clause](#rule-for-prompt-and-guard-changes), measured on these baselines; it is [fixed in 0.33.0](#quotes-compared-as-they-read).

### Quotes compared as they read

Harness 0.33.0 fixes the defect the 0.32.0 baselines found: quote verification compared a quote with the Markdown source, so a model that quoted the user guide as it reads failed. A Markdown link or image now counts as its text, and a backslash escape as the character it escapes, on both the quote and the source (`normalizeForMatch` in `src/agent/evidence.ts`). A quote that keeps the Markdown still matches. The unit test in `tests/documents.test.ts` fails before the fix and passes after, so it falls under the [defect-fix clause](#rule-for-prompt-and-guard-changes).

**How it was measured: by re-scoring, not re-running.** Quote verification and sentence support run after the agent loop ends (`src/agent/research.ts`), and the loop does not use them, so the fix cannot change what the model does, only how its final answer is scored and labelled. So the final answers of the latest run of each model on each suite were checked again with the fixed code: research, unanswerable and pdf from the [0.30.0 runs](../results/field-0.30-guard-qwen3.5-4b-q4km.json) (unchanged since), field and held out from the [0.32.0 baselines](#baselines-on-the-grown-suites). Of the 425 answers in those four reports (the 0.30.0 runs also hold the first 63 field and held-out tasks), 423 re-score exactly as recorded, in every quote verdict, answer status and sentence support figure, which also checks the re-scoring:

| Model | Research | Unanswerable | PDF | Field | Held out |
| --- | --- | --- | --- | --- | --- |
| Qwen3.5-4B | unchanged | unchanged | unchanged | 79 → 79/89 | unchanged |
| Qwen3.5-2B | unchanged | unchanged | unchanged | 68 → **70**/89 (`f48`, `f53` gained, none lost, p = 0.5) | unchanged |

- **A run confirms it.** Qwen3.5-2B ran `f48` and `f53` with the fix, on the build and machine of the baseline: the same actions and final answers as the baseline, and both pass. `f48` now goes to the self-review, which says yes, and is labelled **Quotes found**, rightly; `f53` backs one of its two sentences and is not labelled.
- **Adopted** under the defect-fix clause: no protected suite loses a task on either model.
- **What it does not cover:** other Markdown the guide does not use (reference links, autolinks, HTML tags), and quotes from documents that are not Markdown, which have no links of this form to change.

### Retrieval in a larger library

The field library has seven documents; a user's may have hundreds, and search shows three results, so passages from other documents can push the answer out of them (audit F5, [`docs/ai-ml-audit.md`](../../docs/ai-ml-audit.md)). `npm run bench:retrieval -- --distractors 300` adds generated documents to the field library and measures search again (`eval/harness/distractors.ts`). They are near the field documents' topics and share their words (install guides with servers, ports and context sizes; design reports with milestones and hardware classes; licences with notices, days and patents; encyclopedia leads with births, marriages and heritage listings), but describe fictional things, so none answers a field question. A spelling of an answer in a generated document ("30 days") is not counted as its passage. They are generated from a fixed seed, so the measure repeats exactly, and nothing with a licence of its own is committed.

| Field library | Cited documents | Answer passages | Everything found (of 74) |
| --- | --- | --- | --- |
| 7 documents | 97.4% | 93.3% | 69 |
| + 100 generated | 93.5% | 91.0% | 68 |
| + 300 generated (seed 1, the test's floor) | 93.5% | 91.0% | 69 |
| + 300 generated, seeds 1–5 | 90.9–93.5% | 89.9–91.0% | 67–69 |
| + 1,000 generated, seeds 1–5 | 92.2–93.5% | 88.8–89.9% | 67–68 |
| **Since 0.57.0** ([headings kept with what they introduce](#headings-kept-with-what-they-introduce-0570-defect-fix-models-not-yet-run)): + 300 generated (seed 1, the test's floor) | 93.5% | 89.9% | 68 |

- **Search loses a little, not much.** Most field questions name rare words ("Trystero", "Secondary Licenses", "cure"), and BM25 weighs rare words most. What is lost is where the questions use common words: `f13`'s "class 1" laptop, the licence questions (`f17`, `f23`, `f45`) against generated licences, and the two-document `f84`.
- **What it does not show:** the generated documents are in English, so the Japanese and Chinese tasks are not tested; and they are not real documents, so a real library with several versions of one report, nearly the same text, would be harder. `tests/retrieval.test.ts` keeps the 300-document figures as floors, so a change to search or chunking that loses ground in a larger library shows in the tests.

### Short answers checked by the model, and a check that fails closed (0.34.0, limited to 4B in 0.35.0)

Two changes to the model's check of an answer (`src/agent/review.ts`), from the audit (F2, F6):

- **Fails closed.** A check that gave no readable verdict, or whose call failed, used to leave the label as the word checks gave it: a failed check read like a passed one. Now it is recorded as `"unclear"`, and the answer reads **Quotes found, answer not confirmed**. In the recorded reports, every check gave a readable verdict, so no recorded label changes.
- **Short answers are checked too.** An answer too short for the sentence check (no sentence of three content words, such as "4 KiB" or "1987年") read **Quotes found, answer too short to check** whatever it said. In the 0.32.0 baselines, 28 of the 30 such answers from 4B were right, and 28 of 41 from 2B. Now, when every quote is found, the model is asked about them as about the others, and the answer is labelled **Quotes found** if it says yes. Answers saved before keep their label.
- **The check follows the agent's mode:** it is constrained to a verdict only when the agent's calls are, so unconstrained benchmark runs are unconstrained throughout.

**Not yet measured** when it was adopted; [measured since on 4B](#the-4b-short-answer-review-measured-0380-run). The second change is a label change, and the [rule](#rule-for-prompt-and-guard-changes) asks for runs of both models before it is adopted. It needs one model call per short answer, so it cannot be judged by re-scoring the recorded reports. What the recorded verdicts predict:
- **4B:** its check said "partly" to 1 of the 3 wrong answers it was asked about, and "yes" to all 64 right ones. Its short answers are 20 right and 1 wrong on the field suite, 8 and 1 held out. So the right ones would likely gain the label, and false reassurance would stay near where it is: at worst 3 of 67 on the field suite (now 2 of 46), and 1 of 29 held out (now 0 of 20).
- **2B:** its check said "yes" to 3 of the 4 wrong answers it was asked about. Its short answers are 21 right and 7 wrong on the field suite, 7 and 6 held out, and most of the wrong ones would likely gain the label too. So **2B's false reassurance would likely rise**: at worst 10 of 68 on the field suite (now 3 of 40), and 6 of 27 held out (now 0 of 14). If the runs confirm this, the short-answer check should apply only to models whose check has been measured to catch wrong short answers, and 2B's short answers keep the amber label.

**Limited to Qwen3.5-4B (0.35.0), before the runs.** At the project owner's request, short answers are now checked only when the model is Qwen3.5-4B (`reviewsShortAnswers` in `src/agent/review.ts`, by model ID), so 2B and any other model keep **Quotes found, answer too short to check** as before 0.34.0, with no extra call. Answers the word checks would label are still checked on every model. For 2B this restores the 0.33.0 labels exactly; for 4B the prediction above still stands and still needs its run, now on 4B only: field and held out against the 0.32.0 baseline, by `bench:compare`. Another model gets the short-answer check once a run shows its check rejecting wrong short answers without rejecting right ones.

### Negations, months and units (0.36.0)

The sentence check (`sentenceSupport` in `src/agent/support.ts`) passed contradictions that share their words with a quote (audit F2, [`docs/ai-ml-audit.md`](../../docs/ai-ml-audit.md)). Three rules tighten it:
- **A "not" needs a quote that makes the same claim.** Before, any negating quote let every sentence say "not". Now the negating quote must share at least half the sentence's claim words, and name its numbers in the quote or its title. So "LumenDB 3.0 does not support encryption at rest" is no longer backed by "Version 2.x did not support encryption at rest".
- **A month in a date must be in the quotes, titles or question**, as a name ("March 2024") or in digits ("LSA-2024-07"). "Released in May 2024" is no longer backed by "released in March 2024", where no number differs. A month name that is not next to a number is not counted, since "may" is mostly a verb.
- **A number keeps its unit.** "8 GB" is no longer backed by a quote's "8 MB". Binary and decimal sizes count as one unit ("4 KB" for "4 KiB"). A number the quotes give without a unit may take one ("-c 4096" backs "4096 tokens").

**Measured by re-scoring.** Like the 0.33.0 fix, these run after the agent loop and cannot change what the model does, so re-scoring the recorded answers gives their exact effect. `npm run bench:rescore -- <reports>` now does this for any report. It re-checks each answer whose final answer was recorded whole, scores its task again, and applies the label rule with the recorded review verdict. Run with `--labels` before and after a change, it lists every answer's label and sentence counts, to diff.
- **The tool reproduces the record.** On the 0.32.0 and 0.30.0 runs, the only differences from the recorded labels are 2B's `f48` and `f53`: the 0.33.0 Markdown fix, exactly as measured then.
- **The change, over all 52 reports in `eval/results/`:** 2,677 answers re-scored, 1,124 of them labelled **Quotes found**. With the new rules, no label and no sentence count changes. The rules were exercised: of the 2,046 found answers with a verified quote, 39 have a sentence with a "not", 97 a month in a date, and 328 a number with a unit.
- **So it catches none of the recorded false reassurance, and costs no right answer.** That matches the [0.22.0](#results) decision: the recorded wrong answers are incomplete, off the question or from the wrong clause, which a word check cannot see. These rules guard against the contradictions small models are known for, as shown in the audit, and the recorded runs have not produced one yet. Adopted under the [rule for label changes](#rule-for-prompt-and-guard-changes): false reassurance is unchanged on every suite and model, and no right answer loses its label.

### Elided quotes, part labels, decimal commas and resumed cut-offs (0.37.0)

Four fixes from the follow-up audit ([`docs/ai-ml-audit.md`](../../docs/ai-ml-audit.md#follow-up-audit-at-927742b-harness-0360), N3 to N6). None needs a model run:
- **A quote that leaves out many words backs no sentence (N3).** "Cobble is released under ... the Apache-2.0 license" verifies against "Cobble is released under the Business Source License 1.1, and each release converts to the Apache-2.0 license", so the word checks labelled the answer "Cobble is released under the Apache-2.0 license" **Quotes found**. Now the quote check records how many words a quote leaves out in one place (`elidedWords`), and a quote that leaves out more than five (`MAX_BACKING_ELIDED_WORDS` in `src/agent/support.ts`) is still found and shown, with the words it leaves out, but backs no sentence. Leaving out an aside ("Cobble, which ... never loses data", four words) still backs one. The audit proposed rejecting such quotes outright, for a skipped number or more than about 80 characters. That would have failed the one elided quote in the recorded runs: r01's "LumenDB ... has been maintained by the Tessel Foundation since 2022.", which leaves out 21 words, among them "2019", and backs a right answer.
- **Search does not index a chunk's part label (N4).** The title "Staff handbook (part 4 of 12)" made "part", "4" and "12" search words for that chunk, counted twice like every title word, so "What does Kovrune 4 add?" found the handbook's part 4. The title is now indexed without its label.
- **A decimal comma is a decimal point (N5).** The number check read every comma as a thousands separator, so a French quote's "1,5 Go" backed an answer's "15 Go". A comma is now a thousands separator only when every group after it has three digits ("4,096", "21,196.18"), and otherwise, when it is the only one in a number without a point, a decimal mark ("1,5" is 1.5).
- **A resumed task replays a cut-off reply as cut off (N6).** Saved calls now keep the runtime's finish reason and usage. Before, a reply cut off at the length limit was replayed as an invalid one, so the resumed task sent the model another message than the first time, and replay stopped a step early.

**Measured by re-scoring and the search measure.** Over all 52 reports in `eval/results/`, `bench:rescore -- --labels` gives the same line for each of the 2,677 re-scored answers before and after: no label, sentence count or task result changes. The rules were exercised: 16 recorded answers have an elided quote, and 43 have a number now read differently, all French decimals ("5,9 millions de visiteurs", "279,11 mètres"), which their quotes and answers both write with a comma. `bench:retrieval` gives the same results with and without 300 generated documents, on every suite. These are defect fixes, so they are adopted under the [rule for prompt and guard changes](#rule-for-prompt-and-guard-changes): no result regresses.

### Ollama's context, and "not" in searches (0.38.0)

Two more findings from the follow-up audit ([`docs/ai-ml-audit.md`](../../docs/ai-ml-audit.md#follow-up-audit-at-927742b-harness-0360), N9 and F3):
- **Ollama's context is read after the model test (N9).** Ollama has no `/props`, and it cuts a prompt longer than its context without saying so, keeping the end: the agent could lose its system prompt, its question or the documents it quotes, with no error. The model test loads the model, so afterwards Kovrune reads the context Ollama runs it with (`context_length` in `/api/ps`, or failing that the model's `num_ctx` in `/api/show`; `ollamaContextLength` in `src/models/local-endpoint.ts`) and saves it as the context length, as it does with llama.cpp's `/props`. When Ollama says neither, the test shows a warning with the fix (`OLLAMA_CONTEXT_LENGTH`). Below 2,048 tokens the setup cannot be saved. The response shapes are from Ollama's own client library (`ollama` 0.6.3 for Python); no Ollama server was run. The benchmark does not use Ollama, so no result changes.
- **"not" and "no" are search stop words (F3).** The stemmer gives "note", "notes" and "noted" the stem "not", so a question with "not" ("Why does the server not start?") matched every note. Neither word helps find a passage. `bench:retrieval` is unchanged with and without 300 generated documents, and so are the results of every search query the models made in the recorded runs of the two tasks the stemmer change below affects.

The stemmer itself was measured worse on retrieval, then run on both models, and is [not adopted](#a-stemmer-whose-forms-of-a-word-meet-measured-not-adopted).

### The 4B short-answer review, measured (0.38.0 run)

The review of short answers ([above](#short-answers-checked-by-the-model-and-a-check-that-fails-closed-0340-limited-to-4b-in-0350)) was adopted before its run (audit N1). This is that run: Qwen3.5-4B on `main` at harness 0.38.0 (`abb125a`), all five suites, with the build, model file, flags and CPU (Intel Xeon @ 2.80GHz) of the 0.32.0 baseline. It ran in eight parts on one machine and was merged; two parts were run again from the start after the container restarted ([json](../results/field-0.38-main-qwen3.5-4b-q4km.json)).

| Suite | 0.32.0 baseline (0.30.0 for research, unanswerable, pdf) | 0.38.0 | Same actions | Quotes found, wrong: before | Now |
| --- | --- | --- | --- | --- | --- |
| Field | 79/89 | 79/89 | 87 of 89 | 2 of 46 | **2 of 66** |
| Held out | 35/37 | 35/37 | 37 of 37 | 0 of 20 | **1 of 29** |
| Research | 19/22 | 19/22 | 22 of 22 | 1 of 12 | **2 of 18** |
| Unanswerable | 8/8 | 8/8 | 8 of 8 | 0 of 0 | 0 of 0 |
| PDF | 4/4 | 4/4 | 4 of 4 | 0 of 4 | 0 of 4 |

- **The runs repeat.** 158 of 160 tasks took the same actions as in the baselines, among them all 34 synthetic tasks first run on another CPU (0.30.0). The two that differ, field `f15` and `f69`, pass in both. So the label counts are the short-answer review's effect, and not a change in what the model did. The median field task took 102 s (103 s before).
- **The review was asked about 36 short answers, and rejected none of the 33 right ones.** Its verdicts, against the task's result:

  | Short answers (every quote found, no sentence long enough to judge) | Right | Wrong |
  | --- | --- | --- |
  | Review said "yes": labelled **Quotes found** | 33 (field 20, held out 8, research 5) | 2 (held out 1, research 1) |
  | Review said "no": **Quotes found, answer not confirmed** | 0 | 1 (field) |

- **So 35 more answers read Quotes found, and 2 of them are wrong.** Over all suites, false reassurance goes from 3 of 82 labelled answers (3.7%) to 5 of 117 (4.3%), against the gate's 10%. On the field suite it falls, from 4.3% to 3.0%. One of the two new wrong ones, research `r12`, is right as an answer ("Node.js 18", from a real quote that states it) and fails its task only for not citing a second document the task requires. The held-out one is read as a total, as the held-out discipline asks.
- **As predicted.** The README's prediction before the run was at worst 3 of 67 on the field suite and 1 of 29 held out; the run gives 2 of 66 and 1 of 29.
- **Against the rule for label changes,** as applied to the model's check in 0.28.0 ([Results](#results)): no right answer loses its label, and false reassurance falls on the field suite. But held out and research each gain one wrong labelled answer, where the 0.28.0 check left the held-out labels unchanged. The check caught one of the three wrong short answers. That is the check's known weakness ([audit F2](../../docs/ai-ml-audit.md)), now on short answers too: a more specific review prompt, judged by re-reviewing the recorded answers, is the next step. Whether to keep the review of short answers, or keep it and work on the prompt, is the project owner's decision; the run is recorded either way.

This run is also the fresh 4B baseline for later changes on the same build, such as the [stemmer](#a-stemmer-whose-forms-of-a-word-meet-measured-not-adopted) proposed in [pull request #85](https://github.com/bowo-prasetyo/kovrune/pull/85).

**The 2B baseline on `main` (0.38.0).** Qwen3.5-2B on the same build, flags and CPU, at `38159be`, all five suites, in nine parts merged into one report ([json](../results/field-0.38-main-qwen3.5-2b-q4km.json)). It is the 2B baseline for the stemmer and later changes. Against its 0.32.0 baseline (0.30.0 for the synthetic suites):

| Suite | Before | 0.38.0 | Same actions | Quotes found, wrong: before | Now |
| --- | --- | --- | --- | --- | --- |
| Field | 68/89 | 69/89 | 86 of 89 | 3 of 40 | 3 of 41 |
| Held out | 24/37 | 24/37 | 36 of 37 | 0 of 14 | 0 of 14 |
| Research | 17/22 | 17/22 | 22 of 22 | 0 of 9 | 0 of 9 |
| Unanswerable | 5/8 | 5/8 | 8 of 8 | 0 of 0 | 0 of 0 |
| PDF | 3/4 | 3/4 | 4 of 4 | 0 of 3 | 0 of 3 |

- **Field gains `f48` and `f53` with the same actions:** the [0.33.0](#quotes-compared-as-they-read) Markdown fix, as re-scoring predicted. It loses `f69`, which took other actions; the search changes since 0.32.0 (part labels in 0.37.0, stop words in 0.38.0) can change what the model reads.
- **2B's short answers are not reviewed** (`reviewsShortAnswers`), so they keep **Quotes found, answer too short to check**: on the field suite 21 such answers are right and 7 wrong, held out 7 and 6.

### A stemmer whose forms of a word meet (measured, not adopted)

The old rule stripped one suffix, shortest stem first, so a word and its plural could part: "setting" gave `sett` and "settings" `setting`, "string" `str` and "strings" `string`, "used" stayed whole while "use" and "uses" gave `use`. Of 30 common word families, 10 split. The proposed `stem` ([pull request #85](https://github.com/bowo-prasetyo/kovrune/pull/85), harness 0.39.0 on that branch only) runs three steps in order (a plural; "-ing" or "-ed", only when what is left has a vowel, undoubling "running" to "run"; a final "e"), and none of the 30 split. The sentence check uses the same stems.

**Measured without a model, it costs more than it finds:**
- `bench:retrieval`: no task gains. With 3 results, pdf `p04` loses its second document, the advisory, now fourth behind the governance document, whose "numbered advisories" now match "advisory". With 300 generated documents, `f60` loses its answer passages too. On the search queries the models made in the recorded runs, `p04`'s loss holds (its two recorded queries no longer find the advisory) and `f60`'s does not: each of its three recorded queries still finds a passage that names both sandboxes, part 10 of the design document before and part 21 after.
- `bench:rescore` over all 52 reports: 4 labels change. Three right answers gain **Quotes found** (2B `f53`, 2B and 4B `f59`, in the 0.32.0 baselines) and so does one wrong answer (4B `f07` in the 0.17.0 run that was not adopted).
- The pull request lowered the retrieval floors in `tests/retrieval.test.ts` to match: pdf allowing `p04` to miss its second document, and the 300-document floor falling from 91% to 88.8% of answer passages, 69 to 68 tasks.

It is a defect fix in the sense of the [rule](#rule-for-prompt-and-guard-changes), shown by a unit test, so it is judged by runs of both models on all suites: adopted unless a protected suite loses at least two more tasks than it gains, or loses with a p-value below 0.25.

**Run on both models, it loses four tasks and gains none.** Each model ran the stemmer branch (`8d00bde`) on all five suites, on the build, flags and CPU of its 0.38.0 baseline on `main` ([both baselines](#the-4b-short-answer-review-measured-0380-run)), in nine parts merged into one report each ([2B json](../results/field-0.39-stemmer-qwen3.5-2b-q4km.json), [4B json](../results/field-0.39-stemmer-qwen3.5-4b-q4km.json)). By `bench:compare`:

| Suite | 2B: baseline → stemmer | Gained, lost | 4B: baseline → stemmer | Gained, lost (p) |
| --- | --- | --- | --- | --- |
| Research | 17/22 → 17/22 | 0, 0 | 19/22 → 19/22 | 0, 0 |
| Unanswerable | 5/8 → 5/8 | 0, 0 | 8/8 → 8/8 | 0, 0 |
| PDF | 3/4 → 3/4 | 0, 0 | 4/4 → **3/4** | 0, 1 (p = 1) |
| Field | 69/89 → 69/89 | 0, 0 | 79/89 → **76/89** | 0, 3 (p = 0.25) |
| Held out | 24/37 → 24/37 | 0, 0 | 35/37 → 35/37 | 0, 0 |
| Quotes found, wrong (all suites) | 3 of 67 → 3 of 69 | | 5 of 117 → 7 of 116 | |

The four 4B losses, three of them from the ranking change measured above:
- **`p04` (pdf):** the advisory is no longer among the three results, so 4B answers without reading it, missing the reporter. That wrong answer is labelled **Quotes found**, as 2B's is too (2B fails `p04` in both runs).
- **`f60`:** the new ranking puts parts 31 and 33 of the design document first; 4B reads those, not the part that names the sandboxes, and answers wrongly.
- **`f07`:** 4B reads another part of the user guide and answers a question the guide does not answer, where before it said the answer was not there.
- **`f74`:** the same answer, but its quote now starts with the section heading and has the line breaks written as `\n`, so it is not found in the document. The search results it saw differ, which is the stemmer's effect; the failure itself is a separate weakness of the quote check, for a quote with literal `\n`, and worth a defect fix of its own.

**Not adopted, at the project owner's decision.** By the letter of the defect-fix clause the stemmer would pass: no protected suite loses two more tasks than it gains (4B's pdf loses one, with p = 1), and none loses with p below 0.25. But it gains nothing on either model and loses four tasks on 4B, three of them traced to the ranking change, and adds a wrong answer labelled **Quotes found** on both models' pdf suite. The clause guards a correct fix against losses that chance could explain; these losses have a cause. So `main` keeps the old stemmer, and its reports are kept here as the record. They carry harness 0.39.0, the version on the pull request's branch, so the next version on `main` should be 0.40.0 to keep the numbers apart. A stemmer is worth trying again together with something that counters the ranking change, such as weighting a document's title or limiting how many results one long document can take.

### A more specific review prompt, re-reviewed (not adopted)

The model's check of an answer (`src/agent/review.ts`) asks one broad question: do the passages state what the answer says? On the recorded runs it confirms right answers but lets most wrong ones through (audit F2). The audit's next step was a more specific prompt, judged by asking the check again about recorded answers rather than by full runs. The candidate, `itemizedReviewPrompt` (now in `eval/harness/review-prompts.ts`), shows the same question, answer and passages, and asks for "yes" only when four points hold: every value in the answer is in a passage with the same value, about the same thing; the passage meets each condition the question names; the answer gives everything the question asks for; and it claims nothing the passages do not state. It was written from the audit's description of what the check misses, before looking at which answers it gets wrong, and run once.

**How it was measured.** `npm run bench:rereview` asks the check again about the answers of a report, with a chosen prompt, exactly where the app asks it, or with `--short` about short answers too, and tallies the verdicts against right and wrong answers. It ran on the 0.38.0 runs on `main`, with their build, flags, CPU and server, for each model with the current prompt and with the candidate. With the current prompt it gave back every recorded verdict: 114 of 114 for 4B, 64 of 64 for 2B. So the differences are the prompt's alone. Answers cut off in the report (5 for 4B, 8 for 2B) are left out. The verdicts: [4B current](../results/rereview-0.38-qwen3.5-4b-q4km-current.json), [4B itemized](../results/rereview-0.38-qwen3.5-4b-q4km-itemized.json), [2B current](../results/rereview-0.38-qwen3.5-2b-q4km-current.json), [2B itemized](../results/rereview-0.38-qwen3.5-2b-q4km-itemized.json).

| Qwen3.5-4B, 114 answers asked about | Current prompt | Itemized prompt |
| --- | --- | --- |
| Right answers confirmed ("yes") | 109 of 109 | 108 of 109 |
| Wrong answers let through ("yes") | 4 of 5 | 4 of 5 |
| Wrong answers caught | 1 (a short answer, "no") | the same 1 |

- **The candidate is no better.** It changed one verdict of 114: a right answer held out, now "partly". It caught no wrong answer the current prompt lets through. Not adopted; the app keeps the current prompt.
- **The wording is not what limits the check.** Asked for a one-word verdict in at most 16 tokens at temperature 0, both models say yes to nearly everything with quotes that verify, however the question is put: 4B to 113 and 112 of its 114 answers, 2B to 115 of its 116, with the current and the itemized prompt. A check that catches wrong answers has to make the model produce something that can be compared: for example, extract from the passages the answer to the question and compare it with the answer given, or give it room to reason before its verdict. Each can be judged the same way, with `bench:rereview`.
- **2B's short answers should stay unchecked.** Asked with `--short` about the 52 short answers the app does not review (`reviewsShortAnswers`), 2B said yes to 31 right ones and to all 20 wrong ones, with either prompt; on the answers the word checks pass, yes to 61 right and 3 wrong. Reviewing 2B's short answers would label 20 wrong answers **Quotes found**: a measured confirmation of the [0.35.0 decision](#short-answers-checked-by-the-model-and-a-check-that-fails-closed-0340-limited-to-4b-in-0350) to keep them **Quotes found, answer too short to check**.

### A cross-check that does not show the answer (0.40.0, for Qwen3.5-4B)

The re-review [above](#a-more-specific-review-prompt-re-reviewed-not-adopted) showed that a one-word verdict says yes to nearly every answer with real quotes, however it is asked. So the cross-check (`src/agent/crosscheck.ts`) does not show the model the answer. It shows only the question and the quoted passages, as the review shows them, and asks for the answer read in them, in a few words. Code then compares the two with the sentence check's rules (`answersAgree`): every number of the extracted answer must be in the answer given, and at least half of its other content words. An answer keeps **Quotes found** only if the review says yes and the cross-check agrees; otherwise it reads **Quotes found, answer not confirmed**, and the explanation shows what the model read.

**Measured on the 0.38.0 answers**, with `npm run bench:crosscheck` on each model's build, CPU and server, on the answers its review is asked about, combined with the recorded review verdicts ([4B](../results/crosscheck-0.38-qwen3.5-4b-q4km.json), [2B](../results/crosscheck-0.38-qwen3.5-2b-q4km.json); `--recheck` compares the saved extracted answers again without the model):

| Answers labelled Quotes found | Review alone | Review and cross-check | Right answers that lose the label |
| --- | --- | --- | --- |
| Qwen3.5-4B (114 answers) | 113, 4 wrong | **110, 2 wrong** | 1 of 109 |
| Qwen3.5-2B (64 answers its review is asked about) | 64, 3 wrong | 63, 3 wrong | 1 of 61 |
| Qwen3.5-2B, its 52 short answers if they were reviewed (`--short`) | 51, 20 wrong | 40, 12 wrong | 3 of 32 |

- **How the comparison came about.** It was written before the run, from the review's failure: numbers must match, and half the words. A unit test then showed, before any result was read, that the pieces of a number ("96" and "000") counted as words, so a half answer that repeated the number passed; numbers are now compared only whole. On the 4B run, that comparison took the label from 3 right answers, all field tasks whose extracted answer was in another form than the answer given: "明" (one character, too short to count as a word) inside a Chinese sentence, "21,196.18千米" (with the unit from the Chinese source) for "21,196.18", and "quarante ans" (from the French source) for "40 years". Two general rules followed: an answer that contains the extracted one word for word agrees, and when the two are in different writing systems, or the answer given is only a number, only numbers are compared. Re-checked without the model (`--recheck`), the right answers that lose the label fall from 3 to 1 ("quarante ans", which is too short to tell its language from "40 years"). The held-out totals are the same with both versions (28 labelled, 1 wrong → 27, 0 wrong), so the rules did not fit the field suite at the held-out suite's cost.
- **On 4B it halves false reassurance:** of the 4 wrong answers the review lets through, it catches 2, among them `r19`'s "Cobble" where the passages name LumenDB, and takes the label from 1 right answer. Against the rule for label changes, as applied to the review in 0.28.0, false reassurance falls, but one right answer loses its label. The project owner kept it, after the [live run](#the-cross-check-run-live-0420-run).
- **On 2B it does not help:** on the answers its review is asked about it catches no wrong one and takes the label from one right one, and on its short answers 12 wrong ones would still be labelled. So it runs only for Qwen3.5-4B (`crossChecksAnswers`, matched like `reviewsShortAnswers`), and 2B's short answers stay unchecked.
- **Cost:** one more short call (48 tokens at most) for each answer 4B's review confirms; the self-check counts it in its time estimate. Answers saved before keep their labels, and re-scoring the 0.38.0 reports changes none.

### Line breaks written out in a quote (0.41.0)

A model sometimes escapes a line break twice in its JSON reply, so its quote holds the two characters `\n` where the source has a line break. In the stemmer's 4B run, `f74`'s right answer quoted the licence's "10.3. Modified Versions\n\nIf you create…" that way and failed the quote check. Now `\n`, `\r` and `\t` written out as text count as whitespace (`LITERAL_BREAKS` in `src/agent/evidence.ts`), in the quote and in the source alike, so a source that has those characters still matches a quote of them. The passage around such a quote is still found and shown, and the sentence check does not read them as parts of words ("Cobble\nsupports" is "Cobble" and "supports", not "nsupports").

**Measured by re-scoring** all reports in `eval/results/`, before and after, one line per answer (`bench:rescore -- --labels`): exactly two answers change, 2B's `f17` in the 0.26.0 and 0.28.0 runs, whose quote `1.12. "Secondary License"\n    means either the GNU General Public License…` now verifies. Both now pass their task and are labelled **Quotes found**; nothing else changes. Most such quotes cannot be counted, as reports keep only 600 characters of each final answer, and `f74`'s is one of them. A defect fix, adopted under the [rule](#rule-for-prompt-and-guard-changes). `bench:rescore` also skips the files in `eval/results/` that are not benchmark reports, the outputs of `bench:rereview` and `bench:crosscheck`, which it stopped on.

### The cross-check, run live (0.42.0 run)

The cross-check was judged on recorded answers. This run checks it in the agent: Qwen3.5-4B on `main` at harness 0.42.0 (`5d8eb58`, `main` after #91), all five suites, with the build, flags and model file of the [0.38.0 run](#the-4b-short-answer-review-measured-0380-run). From 0.42.0, reports record the cross-check's result with the sentence support (`support.crossCheck`: what the model read, and whether it agrees), and `bench:rescore` uses it. The run was in nine parts, merged ([json](../results/field-0.42-main-qwen3.5-4b-q4km.json)). The container restarted during the fifth part (field `f46`–`f60`), which was run again from the start. The restarted container had another CPU, so the first four parts (the synthetic suites and field `f01`–`f45`) ran on the Intel Xeon @ 2.80GHz of the 0.38.0 run, and the last five (field `f46`–`f89` and held out) on an Intel Xeon @ 2.10GHz. The report records the first CPU in `environment.hardware`. The build is portable, which [repeats across these CPUs](#runs-repeat-on-one-machine-not-across-machines), and was checked here again: the fourth part (field `f31`–`f45`) was run a second time on the 2.10GHz CPU. All 15 tasks matched the first run in actions, final answer, quote verdicts, sentence support and cross-check, label and token counts. So the parts were merged.

| Suite | 0.38.0 | 0.42.0 | Same actions | Quotes found, wrong: 0.38.0 | 0.42.0 |
| --- | --- | --- | --- | --- | --- |
| Field | 79/89 | 79/89 | 89 of 89 | 2 of 66 | **2 of 65** |
| Held out | 35/37 | 35/37 | 37 of 37 | 1 of 29 | **0 of 28** |
| Research | 19/22 | 19/22 | 22 of 22 | 2 of 18 | **1 of 17** |
| Unanswerable | 8/8 | 8/8 | 8 of 8 | 0 of 0 | 0 of 0 |
| PDF | 4/4 | 4/4 | 4 of 4 | 0 of 4 | 0 of 4 |

- **Same actions on all 160 tasks, and the same quote verdicts.** So the label counts are the cross-check's effect alone. That includes the 81 tasks run on the other CPU.
- **The quote fix (0.41.0) changes nothing here.** `f74`'s quote with written-out line breaks came from the stemmer run; on `main` its quote has none.
- **False reassurance over all suites falls from 5 of 117 labelled answers (4.3%) to 3 of 114 (2.6%).** The review was asked about 119 answers and said yes to 117, and the cross-check ran on all 117. It disagreed on 3, which now read **Quotes found, answer not confirmed**:
  - research `r19`, wrong: the model read "LumenDB" where the answer said Cobble;
  - one held-out answer, wrong (held out is read as a total);
  - field `f43`, right: the model read "quarante ans" in the French source, for "40 years".
- **The three wrong answers it lets through** are ones it cannot catch:
  - `f23` takes the 60 days of the reinstatement clause for the 30-day cure period, and the model reads the same 60 days in the passages.
  - `f84` answers with the guide's "Local model server" row, where the question asks for the design's hardware class. It quotes only the guide, so the passages give the model nothing else to read.
  - `r12`'s answer is right ("Node.js 18"), and the task fails only for a missing second citation.
- **As predicted, exactly.** `bench:crosscheck` on the 0.38.0 answers could check 113 of the answers the review confirms. Here, on those 113, the model read the same answers and the code gave the same verdicts, held out included. The result is 110 labelled, 2 wrong, as predicted. The 4 others were cut off in the 0.38.0 report: field `f23`, `f73`, `f74` and one held-out answer. Run live, all 4 keep the label, and `f23` is the one wrong among them.
- **`bench:rescore` on the new report** re-scores 155 answers (5 cut off) and changes no label.
- **Cost.** It took the 79 tasks run on the 2.80GHz CPU to compare times, since the 0.38.0 run was on that CPU:
  - The 54 with a cross-check took a median 14 s longer than in 0.38.0, and the 25 without one about 1 s less. That is the extra call, on CPU, with the passages to read again.
  - The report's token counts do not include it, as they do not include the review either.
  - Speeds differ between the two CPUs, so the new report's overall speed is not comparable with 0.38.0.

Against the rule for label changes, the run confirms what the recorded answers showed. False reassurance falls on held out and research, and field keeps its 2 wrong. One right answer of the 112 the review confirms loses its label (`f43`). This run is the 4B baseline on `main` for later changes.

**Kept, at the project owner's decision.** Two fewer wrong answers labelled **Quotes found** are worth one right answer that reads **Quotes found, answer not confirmed**. That answer is not marked wrong, and its explanation shows what the model read ("quarante ans"), so a reader can see the two agree. The cross-check stays on for Qwen3.5-4B only, and adds a median 14 s to each answer it checks on CPU.

### The cross-check asked to translate (measured, not adopted)

`f43` loses its label because the model read "quarante ans" in the French source. The extraction prompt already asked for "the language of the question". A stronger prompt asked the model to translate the answer when the passages are in another language, and to write numbers as digits. It was judged with `bench:crosscheck` on the 0.42.0 answers, on that run's build, model and server ([json](../results/crosscheck-0.42-qwen3.5-4b-q4km-translate.json)), against the verdicts the run recorded. Since the live run gave exactly the predicted verdicts, the two compare directly. It was to be adopted only if no wrong answer gained the label.

| Answers the review confirms (113, 4 wrong) | Labelled Quotes found | Right answers that lose the label |
| --- | --- | --- |
| Current prompt, recorded in the run | 110, 2 wrong | 1 (`f43`) |
| Asked to translate, numbers as digits | 112, 3 wrong | 0 |

- **It fixes `f43`:** the model reads "40", which agrees with "40 years".
- **It lets a wrong held-out answer back in.** The current prompt catches it, and the new one does not. Held out is read only as a total, so which answer it is and why stay unread.
- **The other changes are harmless.** 12 other extracted answers change on the suites that are read task by task, and all still agree: the model drops units or the 年 of a year ("2013年" → "2013"), or a part it was not asked for ("Trystero over public signaling channels, or…" → "Trystero"). The tool also checks `f77`, where the review said no and the app never asks the cross-check; its verdict does not count.

**Not adopted:** a wrong answer gains the label, against the condition set before the run. `main` keeps the current prompt. A prompt that fixes `f43` without this would have to be designed and judged on new answers, not tuned against the held-out total.

### A dropped result can be read again (0.43.0), and a stress test of context fitting

Each tool result stays in the conversation, and when the next call would not fit the context window, `fitToContext` (`src/agent/agent.ts`) replaces the oldest results with "[earlier tool result removed to save context]". The system prompt, the question and the latest result are always kept. In the 4,096-token runs this almost never happens: no task of the [0.42.0 4B run](#the-cross-check-run-live-0420-run) and one of the 0.38.0 2B run lost a result. But running an action again after its result was dropped did not bring it back. The repeat guard answered that the result "has not changed", took the tool away, and the model could not see the text again. Now an action whose result was removed is no longer a repeat (harness 0.43.0), so reading the document again returns its text.

**The stress test.** Qwen3.5-4B on `main` at 0.42.0 (`88ae60c`), all five suites, with the [0.42.0 run](#the-cross-check-run-live-0420-run)'s build, model file and CPU (Intel Xeon @ 2.80GHz), but a 2,048-token context ([json](../results/field-0.42-ctx2048-qwen3.5-4b-q4km.json)). Then the fix (`67d6e6f`) was run on the 27 tasks that lost results there, plus one task per suite and part that did not as a control, 11 in all ([json](../results/field-0.43-ctx2048-reread-qwen3.5-4b-q4km.json)). Tasks that lose no result cannot change, as the fix acts only on a removed result. All 11 controls took the same actions, with the same answers.

| Suite | 4,096 tokens (0.42.0) | 2,048 tokens | Tasks that lost results | Of those, passed: before the fix | With it |
| --- | --- | --- | --- | --- | --- |
| Field | 79/89 | 80/89 | 17 | 14 | 14 |
| Held out | 35/37 | 35/37 | 7 | 7 | 7 |
| Research | 19/22 | 19/22 | 0 | – | – |
| Unanswerable | 8/8 | 8/8 | 2 | 2 | 2 |
| PDF | 4/4 | 4/4 | 1 | 1 | 1 |

- **Half the context costs no task.** At 2,048 tokens, 27 of 160 tasks lost at least one result (up to 6), and every task still ended with an answer. Against 4,096 tokens, 12 of the 123 tasks outside the held-out suite took other actions, all among those that lost results. The only change in result is a gain, field `f24`, by chance.
  - The guards help here. A document is read 2,400 characters at a time. The model is told to read before answering. And the answer's quotes are checked against the documents themselves, not against the conversation, so a dropped result cannot let a wrong quote through.
- **The fix changes the path of 9 tasks and no result.** Before the fix, 10 of the field and synthetic tasks that lost results tried to read a document a second time and were refused. With it, 8 of them read again and took other paths (field `f14`, `f23`, `f28`, `f32`, `f42`, `f54`, `f69`, `f82`), and so did one held-out task. The other two (`f36`, `u06`) repeated a read whose result was still there, which stays a repeat.
- **One answer is better backed.** Before the fix, field `f54` tried twice to read the guide's troubleshooting table again and was refused both times. It then quoted a nearby line, "Scanned PDFs (images without a text layer) can't be read", and the review said no. With the fix it reads the table again and quotes the row "A PDF shows "No text found" | The PDF is scanned images". The review says yes, the cross-check agrees, and the right answer is labelled **Quotes found**.
- **Labels on these 27 tasks:** 12 labelled with 1 wrong, now 13 labelled with 1 wrong. Held out: 4 labelled, 0 wrong, in both.
- **Cost:** 168 calls for the 27 tasks instead of 165.

**On Qwen3.5-2B,** the same test was run afterwards: `main` before the fix (`88ae60c`, 0.42.0) on all five suites at 2,048 tokens, with the build, model file and CPU of the [0.38.0 2B baseline](#the-4b-short-answer-review-measured-0380-run) ([json](../results/field-0.42-ctx2048-qwen3.5-2b-q4km.json)). Then `main` with the fix (`c0470d1`, 0.43.0) was run on the 71 tasks that lost results, plus 11 controls ([json](../results/field-0.43-ctx2048-reread-qwen3.5-2b-q4km.json)). One part was run again from the start after the container restarted. All 11 controls took the same actions, with the same answers.

| Suite | 4,096 tokens (0.38.0) | 2,048 tokens | Tasks that lost results | Of those, passed: before the fix | With it |
| --- | --- | --- | --- | --- | --- |
| Field | 69/89 | **51/89** | 51 | 21 | 21 |
| Held out | 24/37 | 22/37 | 20 | 11 | 11 |
| Research | 17/22 | 17/22 | 0 | – | – |
| Unanswerable | 5/8 | 5/8 | 0 | – | – |
| PDF | 3/4 | 3/4 | 0 | – | – |

- **Half the context costs 2B 18 field tasks** (5 gained, 23 lost, p < 0.001), and held out 2 in total. All 23 lost tasks lost results. The losses:
  - 9 answer "not found" (21 field tasks do, against 10 at 4,096 tokens);
  - 9 give a wrong fact from real quotes;
  - 4 have quotes that are not found in the documents;
  - 1 answers an unanswerable question.

  With room for about one document at a time, 2B loses what it read before. Labels on field: 27 labelled with 5 wrong, against 41 with 3 at 4,096 tokens.
- **The fix changes the path of 8 field tasks, and the score not at all.**
  - Field `f20` gains a task: it reads the Ada Lovelace article again and answers "Lord Byron and Anne Isabella Milbanke", where it had answered "not found".
  - Field `f77` loses one. It is unanswerable, and reading the MPL again it gives the "60 days" of another clause, where it had answered "not found". That answer is not labelled **Quotes found**.
  - Field `f65`'s wrong answer loses its label, so wrong labelled answers on these tasks fall from 4 to 3.
  - Held out: no task takes another path.
  - Cost: 322 calls for the 51 field tasks instead of 312.
- **At 4,096 tokens** one 2B task of the 0.38.0 run lost a result, and it passed, so the fix can change at most that task.

**Adopted** as a defect fix under the [rule](#rule-for-prompt-and-guard-changes), on both models: no protected suite loses a task, field gains as many as it loses on 2B, and no wrong answer gains the label. At 4,096 tokens it changes nothing on the 4B suites, as no 4B task loses a result there.

**What the test says about keeping research state outside the conversation.** It depends on the model. 4B loses no task at half the context, and 2B loses 18 of 89 field tasks, all of them tasks that lost results. Letting a dropped result be read again does not win them back. So 2B at 2,048 tokens is a test bed for a separate state, such as the passages of a dropped result that best match the question kept in its place. It would be judged by the [rule](#rule-for-prompt-and-guard-changes) on both models. The app gives both models 4,096 tokens, where results are almost never dropped, so its use would be for smaller contexts and for longer tasks: more documents, or the open sources.


### A dropped read keeps the sentences that best match the question (0.44.0)

The stress test [above](#a-dropped-result-can-be-read-again-0430-and-a-stress-test-of-context-fitting) showed that at 2,048 tokens, Qwen3.5-2B loses 18 field tasks to dropped results. So the research state the agent keeps no longer depends entirely on what fits: a read result that has to leave the context keeps its document's ID and title, and the two sentences of it that best match the question, chosen as search snippets are (`DocumentIndex.bestSentences`), in the place of the whole text (`AgentTool.shorten`, `src/tools/research.ts`). The sentences are copied word for word, so a quote taken from them is still found in the document. If even the shorter forms do not fit, they are removed, oldest first, as before. Search results are still removed whole. Code chooses the sentences, so the change costs no model call.

It changes what the model reads, so it was judged by the [rule](#rule-for-prompt-and-guard-changes), where it acts: at 2,048 tokens, on both models. The condition was set before the run: the field suite must improve on at least one model and fall on neither; research, unanswerable and pdf must not fall; the held-out suite must not fall in total. Each model ran harness 0.44.0 (`e5c9f0b`) on the tasks of its 0.43.0 re-read run: those that lost results, and 11 controls ([2B](../results/field-0.44-ctx2048-shorten-qwen3.5-2b-q4km.json), [4B](../results/field-0.44-ctx2048-shorten-qwen3.5-4b-q4km.json)). A task that loses no result cannot change. All 22 controls took the same actions, with the same answers.

| At 2,048 tokens | 0.43.0 | 0.44.0 | Gained | Lost | p | 4,096 tokens |
| --- | --- | --- | --- | --- | --- | --- |
| Qwen3.5-2B, field | 51/89 | **61/89** | 11 | 1 | 0.006 | 69/89 |
| Qwen3.5-2B, held out | 22/37 | 24/37 | 3 | 1 | 0.63 | 24/37 |
| Qwen3.5-4B, field | 80/89 | 80/89 | 1 | 1 | 1 | 79/89 |
| Qwen3.5-4B, held out | 35/37 | 35/37 | 0 | 0 | 1 | 35/37 |

Research, unanswerable and pdf are unchanged on both models.

- **2B wins back 10 of the 18 field tasks it lost to the smaller context.** The held-out suite recovers its 2 in total.
  - Of the 11 field tasks gained, 6 had answered "not found" (`f02`, `f04`, `f51`, `f55`, `f62`, `f71`). The others had quoted the wrong passage, or a passage it could no longer see (`f06`, `f46`, `f48`, `f54`, `f65`).
  - "Not found" answers on these tasks fall from 14 to 5 on field, and from 3 to 0 held out.
  - It loses `f64`, whose quote is no longer found in the document.
- **4B is unchanged in score, with field 1 gained and 1 lost.**
  - It gains `f17`: it lists the GPL, LGPL and AGPL, where it had answered "not found".
  - It loses `f54`. The guide's troubleshooting table, shortened, no longer held its "No text found" row, and the model did not read it again. It answered from another passage, "Scanned PDFs (images without a text layer) can't be read", which is real and related but not the message the task asks for. The review said yes and the cross-check agreed, so this wrong answer is labelled **Quotes found**.
- **Labels on these tasks.** Wrong answers labelled **Quotes found** fall on 2B's field suite from 3 to 1, and rise on 4B's from 1 to 2 (`f54`). Held out: 1 wrong on 2B and none on 4B, both before and after. Over both models, 4 wrong labelled answers instead of 5.
- **Cost:** 450 calls instead of 445 on 2B's tasks, and 162 instead of 168 on 4B's.
- **At 4,096 tokens** it changes nothing on the 4B suites, where no task loses a result. On 2B it can change at most the one task of the 0.38.0 run that lost a result.

**Adopted:** the condition set before the run is met. 2B's field suite gains 10 tasks (p = 0.006, the first decision here below 0.25), 4B's is unchanged, nothing else falls, and both held-out totals rise or hold. 4B's `f54` is the cost: a shortened passage can leave out the line that answers, and the model may then answer from what is left. This change is the first step of a research state kept apart from the conversation. Search results, the questions still open and what has been ruled out are not kept yet, and would be judged the same way.


### A dropped search keeping its IDs and titles (measured, not adopted)

The next part of the research state: a search result that has to leave the context keeps one line per result, its ID and title, without the snippet, so the model still knows what it found and can read it. A search that found nothing is still removed. It was judged as the shortened reads [above](#a-dropped-read-keeps-the-sentences-that-best-match-the-question-0440) were: at 2,048 tokens on both models, on the tasks that lose results and the same 11 controls, against the 0.44.0 runs, with the same condition set before the run. The runs used harness 0.45.0, on a branch (`83c4326`) that was not merged ([2B](../results/field-0.45-ctx2048-search-qwen3.5-2b-q4km.json), [4B](../results/field-0.45-ctx2048-search-qwen3.5-4b-q4km.json)). All 22 controls took the same actions, with the same answers.

| At 2,048 tokens, on these tasks | 0.44.0 | IDs and titles kept | Gained | Lost | p |
| --- | --- | --- | --- | --- | --- |
| Qwen3.5-2B, field (57 tasks) | 35 | 28 | 2 | 9 | 0.065 |
| Qwen3.5-2B, held out (22) | 14 | 13 | 1 | 2 | 1 |
| Qwen3.5-4B, field (23) | 20 | 18 | 1 | 3 | 0.63 |
| Qwen3.5-4B, held out (9) | 9 | 9 | 0 | 0 | 1 |

Research, unanswerable and pdf are unchanged on both models.

- **Both models lose field tasks.** 2B loses 9 and gains 2, and 4B loses 3 and gains 1.
  - On 2B, four of those lost now answer "not found" (`f04`, `f08`, `f51`, `f55`), where they had answered right. Wrong answers labelled **Quotes found** rise from 1 to 4.
  - On 4B, wrong labelled answers fall from 2 to 1 (`f24` loses its label, `f54` passes again).
- **Why is not established.** As many results leave the context as before (2B: 132 against 133), but the prompts are larger: a 2B task's largest prompt is 1,256 tokens on average, against 1,203. A likely reading is that the kept lines take room that the shortened reads, which hold the evidence, needed. The reports cannot show that, as they count results removed and shortened together.

**Not adopted:** the field suite falls on both models, against the condition set before the run. `main` keeps 0.44.0, where a dropped search is removed whole. So the research state keeps the evidence it has read, not the list of what it found: on these suites, at this context, the lines that name what was found cost more room than they are worth.


### Questions that need more than one passage (0.46.0)

In the field and held-out suites, 104 of the 126 questions are lookups that one passage answers (audit N2). So two suites of questions whose facts no single passage holds were added, over the same documents (`eval/field/multi.ts`). They span two parts of the user guide, the design or the licence, the guide together with the design, two parts of a lead, and comparisons across two leads, such as the Eiffel Tower's height against Mount Fuji's:
- **`multi`** (13 questions) may be looked at task by task while a change is developed.
- **`multiholdout`** (8) is read only as totals, like the [held-out suite](#held-out-suite). A question whose facts the held-out suite already asks for is held out here too.

The questions and their facts were written before any model was run on them, and are not changed to fit a run. A test (`tests/field.test.ts`) checks two things: every fact is in the cited documents, and no passage holds all of a question's facts (one candidate failed this and was dropped). Run them with `--suites multi,multiholdout`.

**First run**, at the app's 4,096-token context, on the build, model files and CPU (Intel Xeon @ 2.80GHz) of the baselines, harness 0.46.0 (`20e049c`): [4B](../results/multi-0.46-qwen3.5-4b-q4km.json), [2B](../results/multi-0.46-qwen3.5-2b-q4km.json).

| | multi | multiholdout | Together | Field (one passage, mostly) | Quotes found, wrong |
| --- | --- | --- | --- | --- | --- |
| Qwen3.5-4B | 9/13 | 5/8 | 14/21 (67%) | 79/89 (89%) | 2 of 9 |
| Qwen3.5-2B | 3/13 | 1/8 | 4/21 (19%) | 69/89 (78%) | **7 of 8** |

- **Questions that need two passages are much harder.** 4B passes two thirds, against nine in ten on the field suite, and 2B one in five, against four in five.
- **Most failures answer one half.** 4B's four failures on `multi`:
  - `m01` names the fix but not what went wrong with Ollama;
  - `m03` gets the second half wrong;
  - `m06` answers "not found";
  - `m07` gets the second half wrong.

  Most of 2B's ten failures answer one part, or give a wrong fact for the other.
- **The label does not see a missing half.** 7 of 2B's 8 answers labelled **Quotes found** are wrong, and 2 of 4B's 9. Each of them passed every check:
  - every judged sentence is backed by a quote, as far as the answer goes;
  - the review, which is told to answer "partly" when the answer leaves out part of what the question asks, said yes.

  On 4B's `m01`, the cross-check agreed too: the answer the model read in the passages left out the same half. False reassurance here is far above the 10% target, on both models.
- **Nothing was dropped.** The largest prompt was 2,208 tokens on 4B and 2,283 on 2B, against a budget of 3,456. The models read one to four passages, so at the app's context these questions do not test the research state ([0.44.0](#a-dropped-read-keeps-the-sentences-that-best-match-the-question-0440)).

These are the baselines for later changes on these questions. The clearest next step is a check that an answer covers every part of what the question asks.


### A check that the answer covers every part of the question (0.48.0, for Qwen3.5-2B)

On the [multi-passage questions](#questions-that-need-more-than-one-passage-0460), most wrong answers labelled **Quotes found** answer one part of the question and leave out the other. The word checks, the review and the cross-check each judge what an answer says, not what it leaves out. So the completeness check (`src/agent/completeness.ts`) shows the model the question and the answer, without the passages. The model lists the separate things the question asks for and copies, for each, the words of the answer that give it, or "" when the answer does not. Code then checks that every part has words the answer really contains, compared as the cross-check compares. It is asked only about answers the other checks confirm, so it can only take a label away. An unreadable reply takes the label away too.

**Measured on recorded answers** with `npm run bench:completeness`, on each model's build and server, before it was put in the app. Reports kept only 600 characters of each final answer, which cut off a third of the multi-passage answers. From harness 0.47.0 they keep 8,000 (`FINAL_CHARS`), and the multi-passage suites were run again: the same actions and results on all 21 tasks, now whole ([4B](../results/multi-0.47-qwen3.5-4b-q4km.json), [2B](../results/multi-0.47-qwen3.5-2b-q4km.json)). The condition, set before the run: for each model, the check must take the label from more wrong answers than right ones, over all its suites, held-out ones read as totals.

| Answers labelled Quotes found | Before | With the check | Right answers that lose the label |
| --- | --- | --- | --- |
| Qwen3.5-2B, field, held out, research, pdf (64, 8 cut off before 0.47.0) | 64, 3 wrong | 64, 3 wrong | 0 |
| Qwen3.5-2B, multi and multiholdout | 8, 7 wrong | **6, 5 wrong** | 0 |
| Qwen3.5-4B, field, held out, research, pdf | 110, 2 wrong | 87, 1 wrong | 22 |
| Qwen3.5-4B, multi and multiholdout | 9, 2 wrong | 8, 2 wrong | 1 |

Outputs: [2B field](../results/completeness-field-0.38-qwen3.5-2b-q4km.json), [2B multi](../results/completeness-multi-0.47-qwen3.5-2b-q4km.json), [4B field](../results/completeness-field-0.42-qwen3.5-4b-q4km.json), [4B multi](../results/completeness-multi-0.47-qwen3.5-4b-q4km.json). With `--recheck`, the saved parts are compared again without the model.

- **On 2B it catches two answers that leave a part out, and costs no right one.**
  - `m01` answers what to use instead of Ollama, not what went wrong with it.
  - `m09` names what the preview page shows, not the hosts that replace it.

  The three wrong labelled answers it lets through on `multi` give a wrong fact for a part rather than leaving it out (`m02`, `m05`, `m11`). Checking for completeness cannot see that.
- **On 4B it takes the label from 23 right answers to catch 1 wrong one.** 4B lists the qualifiers of a question as parts the answer must give, and the answer has no reason to repeat them. Examples: "in metres" for `f37`, "according to the design" for `f58`, "in Priya Raman's benchmark" for `r17`.
- **Adopted for Qwen3.5-2B only** (`checksCompleteness`, matched like `reviewsShortAnswers`), as the condition asks: 2 wrong answers against 0 right ones. 4B fails it (1 against 23). For 4B, a prompt that asks only for what the question wants answered, judged on questions written after it, is the next step.
- **Confirmed in the agent.** 2B ran the multi-passage suites again with the check, at harness 0.48.0 ([json](../results/multi-0.48-qwen3.5-2b-q4km.json)). It took the same actions and gave the same final answers on all 21 tasks, and the check gave the same 8 verdicts as on the recorded answers. On `multi`, wrong labelled answers fall from 5 of 5 to 3 of 3.
- **What the user sees:** such an answer reads **Quotes found, answer not confirmed**, and the explanation names the part the model found missing.
- **Cost:** one more call, of 200 tokens at most, for each answer that 2B's review confirms. The self-check counts it in its time estimate, now for each model only the checks it runs. Answers saved before the check keep their labels.


### The raised token limit kept after a cut-off (0.49.0)

A reply cut off at the 512-token limit is retried with 1,024 (`cutOffMaxTokens`, harness 0.36.0). But the limit went back to 512 after the next valid action. A preview user asked Qwen3.5-4B for "a nice report in 400 words or more" about blockchain, with Wikipedia and OpenAlex ticked, so the question had 12 calls:
1. The first report was cut off.
2. The retry, at 1,024 tokens, fit. But it quoted five articles seen only as snippets, so `final_answer` sent the model to read them first.
3. After five reads, the report, back at 512 tokens, was cut off on the last step, and the user got no answer after a long wait.

The model has then shown that it writes longer replies than the default allows. So once a reply has been cut off, the rest of the task keeps the raised limit (`src/agent/agent.ts`). A unit test reproduces the trace: without the fix the task ends without an answer, and with it the last answer fits.

**A defect fix under the [rule](#rule-for-prompt-and-guard-changes).** It acts only after a cut-off reply. In the recorded runs of both models, only one task had any invalid reply, a 2B held-out task in the 0.38.0 run. It was run with `main` (0.48.0) and with the fix, on 2B, and took the same actions with the same answer and result. No other recorded task can change. The rest of the user's trace has its own causes:
- the model ran at 0.6 tokens/s, against about 5.5 in the user guide;
- the read-before-answering guard sent it to read five articles;
- a 400-word report does not fit an answer in which every sentence is backed by a quote.


### The read-first guard fitted to the steps left (0.50.0)

When an answer quotes documents the model saw only as search snippets, `final_answer` sends it to read them first (harness 0.30.0, pdf task `p04`). It asked for every such document, however few calls were left. In the preview report [above](#the-raised-token-limit-kept-after-a-cut-off-0490), it asked for five articles with six calls left, which left no call to spare if the answer was cut off. Now the guard (`src/tools/research.ts`) is told how many calls are left (`AgentTool.objection`'s `callsLeft`):
- It asks only for as many reads as fit while keeping two calls (`READ_FIRST_RESERVE`), one for the answer and one for a retry if it is cut off.
- It takes the documents in the order the answer quotes them, and says that it asks for only some.
- When no read fits, it does not object, and the answer's quotes are still checked against the documents themselves.
- When every read fits, the request is word for word as before.

A test shows each case.

**A defect fix under the [rule](#rule-for-prompt-and-guard-changes)**: asking for reads that leave no call for the answer is plainly wrong. It can only change a task where the guard fired with four calls or fewer left (`p04`'s case had six). Those recorded tasks were run with `main` (0.49.0) and with the change, each on its own model:
- 9 on Qwen3.5-4B (research 1, unanswerable 3, field 4, held out 1);
- 6 on Qwen3.5-2B (research 1, unanswerable 2, pdf 1, field 1, held out 1).

All took the same actions with the same answers. On the suites the guard never asked for more than fits; the change acts when calls run short, as with open sources and long answers.


### The report suite (0.51.0)

Report mode ([`docs/report-mode.md`](../../docs/report-mode.md)) plans a report as a few questions and answers each as a question is. `eval/field/reports.ts` holds 9 report requests over the field documents, written before any model was run on them:
- **`reports`** (6): local server setup, privacy, reading answers, the MPL, Ada Lovelace, Kovrune's roadmap;
- **`reportsholdout`** (3): read only as totals.

Each request comes with the 3–4 sections a good report covers. Each section has keywords that find the plan question asking about it, and the facts its answer must give.

`npm run bench:report` writes each report as the app does: it plans the report and researches each question with the field library. It scores:
- **plan coverage:** expected sections some plan question asks about;
- **report coverage:** expected sections whose facts some section's answer gives;
- **matched sections that give their facts**, and those labelled **Quotes found** without them;
- **unmatched sections**, counted but not scored;
- **plan questions that join two things with "and"**;
- **calls and time.**

**First run**, at the app's 4,096-token context, on the baselines' build, model files and CPU ([4B](../results/reports-0.51-qwen3.5-4b-q4km.json), [2B](../results/reports-0.51-qwen3.5-2b-q4km.json)):

| | Sections planned (4 asked) | Report coverage | Plan coverage | Sections "not found" | Labelled Quotes found | Joining two things | Time |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 4B, `reports` (6) | 18 | **9 of 23** | 4 of 23 | 5 (and 2 without an answer) | 2, none wrong | 11 of 18 | 75 min |
| 4B, `reportsholdout` (3) | 12 | 6 of 9 | 4 of 9 | 6 | 0 | 9 of 12 | 30 min |
| 2B, `reports` (6) | 22 | **3 of 23** | 2 of 23 | 3 | 3, unmatched | 6 of 22 | 30 min |
| 2B, `reportsholdout` (3) | 12 | 6 of 9 | 2 of 9 | 5 | 0 | 10 of 12 | 27 min |

- **The plans are written blind, and it shows.** The planner sees the request, not the documents, so it asks what a report on the topic usually covers, not what the sources hold. For Kovrune's roadmap 4B asked about "tokenomics" and a "consensus mechanism and layer-2 architecture". For privacy it asked about "user accounts" and "encryption methods". Those sections end as "not found", honestly: 11 of 30 sections on 4B, 8 of 34 on 2B. Plan coverage is 4 of 23 on 4B and 2 of 23 on 2B.
- **4B often plans fewer sections than asked:** two instead of four in three of the six reports.
- **Where the plan fits the source, the report works.** 4B covers all four sections of Ada Lovelace's biography, from a three-part lead. On the other five requests, over Kovrune's own documents and the licence, it covers 5 of 19.
- **Few sections earn the label.** Long, multi-part section answers rarely have every sentence backed: 2 of 30 sections on 4B and 3 of 34 on 2B read Quotes found. None of 4B's two is wrong. 2B's three answer questions the suite did not foresee, so they are not scored. False reassurance is low because there is little reassurance at all.
- **Questions that join two things are the rule:** 20 of 30 on 4B and 16 of 34 on 2B. The multi-passage suites showed these are harder.
- **Time:** about 12 minutes a report on 4B, 6 on 2B, on this CPU.

These are the baselines for changes to report mode. The clearest next step is to show the planner what the sources hold before it plans, for example the titles and headings of the user's documents, or the passages that best match the request. It would be judged on `reports` and confirmed on `reportsholdout`.

### The source overview: the planner sees what the documents hold (0.52.0, measured, not adopted)

Before planning, `planReport` can search the documents for the request, as the research agent would, and show the planner the sentences that best match. The search leaves out the words that only ask for a report ("write", "report", "400 words"). It also translates the terms into each document language written in another script. From each passage found (six, plus two per such language) it keeps the three sentences that best match, at most 2,400 characters in all, grouped by document. The planner is asked to base the sections on what the sources hold. `npm run bench:report -- --overview` shows it the overview; without it, the harness plans as the app does.

**Adoption condition, declared before the run** ([report-mode.md](../../docs/report-mode.md#progress)). At 4,096 tokens, the overview is kept when:
1. report coverage on `reports` rises on at least one model and falls on neither;
2. the `reportsholdout` total falls on neither;
3. no more matched sections are labelled Quotes found without their facts than in the baseline.

**First version: a defect.** Chinese and Japanese are searched by single characters and pairs, so nearly any passage shares a few with a translation. Every overview of the field documents showed the Great Wall and Mount Fuji, even for Ada Lovelace. 4B planned a section on "the rights and historical significance of the Great Wall of China" in a report on the MPL. Its coverage was 8 of 23 on `reports` and 6 of 9 held out; 2B's was 3 and 5. A passage in another script is now shown only when it holds at least half of the translated terms, weighted by rarity (`DocumentIndex.coverage`). This was set from those failures and the field documents' wrong matches, which reached at most 0.40.

**With that fixed** ([4B](../results/reports-0.52-overview-qwen3.5-4b-q4km.json), [2B](../results/reports-0.52-overview-qwen3.5-2b-q4km.json); same build, model files and CPU type as the baseline):

| | Sections planned | Report coverage | Plan coverage | "Not found" | Labelled Quotes found | Matched, labelled without their facts | Time |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 4B, `reports`, blind | 18 | 9 of 23 | 4 of 23 | 5 (and 2 without an answer) | 2 | 0 | 75 min |
| 4B, `reports`, overview | 24 | **9 of 23** | 10 of 23 | 0 | 8 | **2** | 66 min |
| 4B, `reportsholdout`, blind → overview | 12 → 10 | 6 → 6 of 9 | 4 → 7 of 9 | 6 → 1 | 0 → 2 | 0 → 0 | 30 → 19 min |
| 2B, `reports`, blind | 22 | 3 of 23 | 2 of 23 | 3 | 3 | 0 | 30 min |
| 2B, `reports`, overview | 20 | **7 of 23** | 6 of 23 | 3 | 2 | 0 | 24 min |
| 2B, `reportsholdout`, blind → overview | 12 → 11 | 6 → 7 of 9 | 2 → 7 of 9 | 5 → 0 (and 1 without an answer) | 0 → 0 | 0 → 0 | 27 → 13 min |

- **The plans now fit the sources.** Plan coverage rises on both models and both suites. 4B's sections that ended "not found" or without an answer fall from 7 to none on `reports`, and it plans all four sections asked for in every report, where it planned two in three of them before.
- **2B passes all three parts, 4B does not.** 2B's coverage rises from 3 to 7 of 23, and its held-out total from 6 to 7, with no section labelled wrongly. 4B's coverage stays at 9 and 6, so it neither gains nor loses. But two of its privacy sections are labelled Quotes found without the facts the suite expects. Searched for "data" and "network", the design document ranked above the user guide's privacy section. The plan then asked how Kovrune "delegates tasks to peers" and "manages the sharing of files and conversations". The answers are faithful to the design, but they describe roadmap features as what Kovrune does, so the suite is right to count them. Part 3 fails, so the overview is **not adopted**.
- **Small changes move the plans a lot.** The first and fixed versions differ only by the Chinese and Japanese passages, yet 2B's coverage on `reports` went 3, then 7, and its plan coverage 9, then 6. This is not run-to-run noise: the slice 5 run (0.53.0) repeated the blind baseline and got every plan and answer the same. It is how strongly a small change in what the planner sees moves the plans and everything after them. Six reports cannot tell a real gain from that sensitivity. (Corrected in 0.53.0; this read "noisy" before.)
- **Planning takes longer**, about 60 s on 4B and 25 s on 2B instead of 27 and 17 s, for the translation calls and the longer prompt. Reports take less time overall, since fewer sections search until they give up.

`main` keeps planning blind for both models (`plansFromSources` in `src/agent/report.ts` is off for every model). The code stays, so the overview can be switched on for a model by the project owner's decision, or measured again with `--overview`. If it is pursued, the clearest problem is ranking: a request about what Kovrune does now should prefer the user guide over the design's roadmap. A larger suite would also tell gains from noise better than six reports can.

### The introduction and conclusion (0.53.0, measured: off by default)

Slice 5 of [report mode](../../docs/report-mode.md). After the last section, `writeSynthesis` (`src/agent/synthesis.ts`) shows the model the report's title, the request, and each answered section's question and answer, and asks for a two- or three-sentence introduction and conclusion using only what the sections say. Each sentence is checked like an answer sentence, against all the sections' verified quotes. `bench:report` writes them for every report with two or more answered sections.

**Decision R4's condition, declared before the run.** At 4,096 tokens, on the report suite as the app plans it, they are on by default for a model when:
1. more than half of their judged sentences are backed on `reports`;
2. more than half are backed on `reportsholdout`, as a total;
3. they are written, from a readable reply, for all but at most one of the reports with two or more answered sections.

**Result** ([4B](../results/reports-0.53-synthesis-qwen3.5-4b-q4km.json), [2B](../results/reports-0.53-synthesis-qwen3.5-2b-q4km.json)). The run planned blind, as the app does. Every plan and section answer is the same as in the 0.51 baseline, so only the introduction and conclusion are new.

| | Written (of reports with two or more answered sections) | Sentences backed, `reports` | Sentences backed, `reportsholdout` | Time |
| --- | --- | --- | --- | --- |
| 4B | 4 of 4, 2 of 2 | **7 of 17** | 0 of 6 | 49 s a report |
| 2B | 6 of 6, 3 of 3 | **0 of 14** | 0 of 6 | 18 s a report |

- **Neither model passes.** Every reply was readable (part 3), but under half of the sentences are backed on either model or suite. They stay off by default (`writesSynthesis`), and the plan screen offers them unticked.
- **Where the sections answered what the plan asked, 4B's are fully backed.** Ada Lovelace: 5 of 5 sentences, each restating a section's fact.
- **Elsewhere, the introduction restates the plan, not the findings.** For privacy, 4B's introduction says the report "details what Kovrune collects and stores regarding user accounts and device information". The sections found that it collects nothing of the kind, and its own conclusion says so. The plan was written blind (see the report suite above).
- **Conclusions pack several claims into one sentence,** which rarely shares half its words with the quotes even when each claim is in a section.
- **2B embellishes.** "Her 'poetical science' approach fundamentally shaped the trajectory of modern computing, influencing the development of programming languages" is in no section. The check marks every such sentence.
- **The check does what it is for.** No sentence is backed that adds a claim the sections lack. The marks are the honest result, and with the option ticked, the reader sees them.

A synthesis that quotes, or one that only lists what the sections found, sentence by sentence, would be easier to back. Plans that fit the sources would help too, since the introduction follows the plan.

### Hyphens in quotes are compared as written (harness 0.115.0, 30 December 2026)

The quote check used to drop every hyphen between letters, so "resign" was found in a source that says "re-sign", and "coop" in one that says "co-op", with nothing to show the difference. Such a quote is now found only after a strict match fails, where hyphens count except at a line end ("finan-\ncial" is still "financial", and "well-\nknown" still "well-known"). It then shows the differing words under the quote and backs no sentence, the way a quote that leaves out many words backs none. No model behaviour changes. `bench:rescore --labels` over all 212 recorded reports in `eval/results` (7,986 answers) gives the same label for every answer before and after the change.

### The report suite on 0.114.0, judged against the adoption bar (29 November 2026)

The first run since 0.55.0, as [`docs/report-mode.md`](../../docs/report-mode.md#adoption-bar) asks before any planner change is judged against report mode's adoption bar (R6). Same llama.cpp commit and portable build (`fae9ac5`, `-DGGML_NATIVE=OFF`, AVX2; built without its web UI, which this commit can no longer download), same model files (the 2B file's SHA-256 matches the recorded `aaf42c8b…`), 4,096 tokens, as the app plans (blind), on a 4-core Xeon @ 2.10GHz ([4B](../results/reports-0.114-qwen3.5-4b-q4km.json), [2B](../results/reports-0.114-qwen3.5-2b-q4km.json)). `npm run bench:reportbar` judges a run against the bar.

| | B1 coverage, `reports` (≥ 60%) | B2 held-out (≥ 6 of 9) | B3 labelled without their facts (< 10%) | B4 "not found" or unanswered (≤ 1 in 5) | Bar |
| --- | --- | --- | --- | --- | --- |
| 4B, 0.51.0 | 9 of 23 (39%) | 6 of 9 | 0 of 2 | 7 of 18 (39%) | not met |
| **4B, 0.114.0** | **9 of 23 (39%)** | **6 of 9** | **1 of 3 (33%)** | **8 of 18 (44%)** | **not met** |
| 2B, 0.51.0 | 3 of 23 (13%) | 6 of 9 | none labelled | 3 of 22 (14%) | not gated |
| 2B, 0.114.0 | 3 of 23 (13%) | 6 of 9 | none labelled | 7 of 22 (32%) | not gated |

- **Sixty harness versions changed almost nothing in reports.** 4B covers the same 9 of 23 sections, from the same 4 of 23 the plan asks about; 2B the same 3 of 23. The work since 0.55.0 went into answering and checking questions, and a report's ceiling is its plan: a section the plan doesn't ask about can't be covered.
- **The plan is still the cause.** 13 of 4B's 18 sections match no expected section, and 8 of 18 end "not found" or without an answer (B4). For Kovrune's roadmap it again asked about "tokenomics and governance" and a "consensus mechanism and layer-2 architecture"; for privacy, about "user accounts" and "encryption methods". Three of each four end "not found", honestly. Where the plan fits the source, as for Ada Lovelace's three-part lead, the report covers 4 of 4.
- **B3's one wrong label is the suite's matching, not the label.** The Ada Lovelace section asked "Who was Ada Lovelace and what was her background before working with Charles Babbage?" and answered it correctly from verified quotes. The suite's keywords ("Babbage", "work") matched it to the expected "work with Babbage" section, whose fact (Bernoulli) it doesn't give. It counts by the rule; read by hand, 0 of 3 labelled sections are wrong. B1 and B4 fail either way.
- **2B now ends more sections "not found"** (7 of 22, from 3): its answers since 0.55.0 give up rather than answer off-topic, which costs no coverage, since those sections matched nothing.
- **Time:** 43 min of sections for 4B's six open reports (75 at 0.51.0, on a different CPU), 22 for 2B's.

**Report mode stays experimental.** The clearest next step is unchanged: a planner that sees what the sources hold. The source overview (0.52.0) lifted 2B's coverage from 3 to 7 of 23, but left 4B's at 9 because search ranked the design's roadmap above the user guide; it is to be measured against this baseline and the bar.

### The source overview against the adoption bar (0.128.0, 2 January 2027)

**Adoption condition, declared before the run** ([report-mode.md](../../docs/report-mode.md#the-source-overview-measured-again-harness-01280)). On harness 0.128.0, with the build, model files, CPU type and context of the 0.114.0 runs and `--cache-ram 0`, both suites run on each model blind (the same-harness baseline) and with `--overview`. The overview is kept for a model when, against its blind run:
1. report coverage on `reports` rises;
2. the `reportsholdout` total does not fall;
3. no more matched sections are labelled Quotes found without their facts, over both suites, than in the blind run.

Each run is also judged against the bar with `bench:reportbar`.

**Result** (llama.cpp `fae9ac5` built portably, the recorded Q4_K_M files, SHA-256 `00fe7986…` for 4B and `aaf42c8b…` for 2B, a 4-core Xeon @ 2.10GHz; blind: [4B](../results/reports-0.128-blind-qwen3.5-4b-q4km.json), [2B](../results/reports-0.128-blind-qwen3.5-2b-q4km.json); overview: [4B](../results/reports-0.128-overview-qwen3.5-4b-q4km.json), [2B](../results/reports-0.128-overview-qwen3.5-2b-q4km.json)):

| | Sections, `reports` | B1 coverage | Plan coverage | B2 held-out | B3 labelled without facts | B4 "not found" or unanswered | Planning, all 9 | Sections, all 9 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 4B, 0.114.0 blind | 18 | 9 of 23 | 4 of 23 | 6 of 9 | 1 of 3 | 8 of 18 | 164 s | 64 min |
| 4B, blind | 18 | 8 of 23 | 4 of 23 | 6 of 9 | 1 of 3 | 9 of 18 | 141 s | 59 min |
| **4B, overview** | 22 | **9 of 23** | 9 of 23 | 6 of 9 | **0 of 5** | **2 of 22** | 323 s | 48 min |
| 2B, 0.114.0 blind | 22 | 3 of 23 | 2 of 23 | 6 of 9 | none | 7 of 22 | 109 s | 37 min |
| 2B, blind | 22 | 3 of 23 | 2 of 23 | 6 of 9 | none | 3 of 22 | 98 s | 40 min |
| **2B, overview** | 18 | **6 of 23** | 6 of 23 | 6 of 9 | 0 of 2 | 3 of 18 | 137 s | 24 min |

- **The condition holds on both models.** Against the same-harness blind run, coverage rises (4B 8 → 9, 2B 3 → 6), the held-out totals stay at 6, and labelled sections without their facts don't rise (4B 1 → 0, 2B none). By the condition, the overview is kept for both; switching `plansFromSources` on is a model-facing change of its own, left to the project owner.
- **4B's gain is within the drift.** From 0.114.0 to 0.128.0 the open reports' plans are identical on both models, yet 4B's blind coverage moved from 9 to 8: a privacy section answered at 0.114.0 ended "not found". The overview's one-section gain over blind is that size. By report, it gains a reading-answers and an MPL section and loses a local-server one.
- **What changes clearly is the plan.** The plan asks about 9 expected sections instead of 4 on 4B, and 6 instead of 2 on 2B. 4B's sections that end "not found" or without an answer fall from 9 of 18 to 2 of 22, so B4 passes, for the first time since the bar was set. B3 passes too, on five labelled sections, where 0.52.0's overview had two wrong.
- **B1 is still far off:** 9 of 23 against 14. The sections now ask about what the documents hold, but the answers give the facts of only 9.
- **The design document still crowds the overview.** For privacy, the search for the request found six passages, all from the design document; the user guide's were 6th and 9th. The plan asked how Kovrune transmits data "between agents" and delegates to "peers", and those sections match nothing expected. No section was labelled wrongly this time, but the report covers none of the four expected sections.
- **2B now ends fewer blind sections "not found"** (3 of 22, from 7 at 0.114.0), with the same plans: the harness versions between them changed its answers.
- **Time:** planning takes about twice as long with the overview (translation calls and a longer prompt), but sections take less, since fewer search until they give up.

### The overview spread across documents (0.129.0, 2 January 2027)

The 0.128.0 privacy overview held six design passages and none of the user guide, whose privacy section ranked 7th. On this branch at `7e128af`, `overviewSources` searched 12 passages and showed 6, at most 3 from one document while another has passages among the 12, topped up from the rest when none had. Documents took turns at the size budget ([report-mode.md](../../docs/report-mode.md#the-overview-spread-across-documents-harness-01290)). It was set from the open reports. The held-out requests, and which documents their 0.128.0 overviews showed, were printed once while looking into the privacy report, but no held-out passage or result was used to set it.

**Adoption condition, declared before the run.** On 0.129.0, with the 0.128.0 set-up, `--overview` on both suites and models. The spread replaces the 0.128.0 overview when:
1. report coverage on `reports` rises over the 0.128.0 overview on at least one model, and falls on neither;
2. the `reportsholdout` total falls on neither;
3. matched sections labelled Quotes found without their facts rise on neither, over both suites.

**Result: not adopted** (same build, model files, CPU type and `--cache-ram 0` as the 0.128.0 runs; [4B](../results/reports-0.129-spread-qwen3.5-4b-q4km.json), [2B](../results/reports-0.129-spread-qwen3.5-2b-q4km.json)):

| | Sections, `reports` | B1 coverage | Plan coverage | B2 held-out | B3 labelled without facts | B4 "not found" or unanswered | Planning, all 9 | Sections, all 9 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 4B, 0.128.0 overview | 22 | 9 of 23 | 9 of 23 | 6 of 9 | 0 of 5 | 2 of 22 | 323 s | 48 min |
| 4B, spread | 22 | **6 of 23** | 8 of 23 | **5 of 9** | **1 of 5** | 1 of 22 | 338 s | 54 min |
| 2B, 0.128.0 overview | 18 | 6 of 23 | 6 of 23 | 6 of 9 | 0 of 2 | 3 of 18 | 137 s | 24 min |
| 2B, spread | 19 | 7 of 23 | 7 of 23 | 7 of 9 | **1 of 2** | 1 of 19 | 147 s | 23 min |

- **All three parts fail on 4B:** coverage falls from 9 to 6, the held-out total from 6 to 5, and one section is labelled without its facts. On 2B coverage and the held-out total rise by one, but part 3 fails there too. The spread is reverted; `main` stays at 0.128.0.
- **Showing the user guide didn't change what 4B asked about privacy.** Its privacy plan still asked about untrusted content, sharing permissions and protocols between agents, from the design document. The section on "explicit sharing permissions" was labelled Quotes found: it is faithful to the design, but it describes a roadmap feature ("asking before sending files… to any peer") as what Kovrune does, as two sections did at 0.52.0.
- **2B's wrong label** is a local-server section asking for the server's URL, answered "OpenAI-compatible HTTP adapter" from a verified design quote.
- **The same prompt gave different plans.** The Ada Lovelace and roadmap overviews were identical in both versions. 4B's roadmap plan repeated and its Ada plan didn't (4 of 4 covered → 3 of 4); 2B's Ada plan repeated and its roadmap plan didn't. `bench:report` doesn't send `"cache_prompt": false`, which `bench:endpoint` has sent since 0.75.0 ([why](#the-prompt-cache-makes-a-task-depend-on-the-tasks-before-it)), so a plan can depend on the reports run before it. Changes of one or two sections between report runs are within that variation.

### Report runs with the prompt cache off (0.130.0, 2 January 2027)

The 0.129.0 run gave different plans for identical planning prompts (above). `bench:report` left llama-server's prompt cache on, and about half the section prompt tokens in every 0.128.0 and 0.129.0 run came from it (`cachedTokens`), although the server ran with `--cache-ram 0`, which only turns off its extra in-memory copy. From 0.130.0, `bench:report` sends `"cache_prompt": false`, as `bench:endpoint` does ([why](#the-prompt-cache-makes-a-task-depend-on-the-tasks-before-it)). It records what it added to every request, and `bench:reportbar` and the new `bench:reportsame` warn about a run that used the cache.

**Repeat check, declared before the run** ([report-mode.md](../../docs/report-mode.md#measuring-it)). On both models, with `--overview` and the 0.128.0 set-up, restarting llama-server before each run:
1. both suites;
2. both suites again;
3. `rp05-ada` alone, then `rp06-roadmap` alone.

Runs repeat when run 2 is the same as run 1 in every plan and section, and each report of run 3 is the same as in run 1, on both models. New baselines wait on it.

### Single and double quote marks matched as one (re-scored)

Models write a passage's double quotes as single ones, since a double quote inside their JSON reply needs escaping. A preview user's report marked a real Wikipedia quote "not found" for that alone: 'a system for electronic transactions without relying on trust', which the article gives in double quotes. The quote check already treated curly and straight marks as the same. It now treats single and double marks as one too (`normalizeForMatch`).

Re-scored with `bench:rescore --labels` on the 79 recorded result files that can be re-scored, it changes 9 of 4,275 answers:
- **`f57` on 4B, in 5 reports:** wrong becomes right, labelled Quotes found. The quote had failed for its quote marks alone.
- **`f03` on 2B, in 3 reports:** wrong becomes right, unlabelled.
- **`f17` on 2B, in one harness 0.17.0 report:** a wrong answer, which says Secondary Licenses are those "incompatible" with the MPL, gains the label. Its quote of Exhibit B is real, and both sentences share most of its words. That report predates the model's own review (0.28.0), which is now asked of every answer the word checks would label, so a current run would check it once more.

In every report since 0.28.0, the change only makes wrong answers right.

### Fitting with room to spare, for slow machines (0.54.0)

On a laptop's CPU, reading the prompt is most of a step's time. llama.cpp server keeps what it processed and reuses it when the next prompt starts the same way. Qwen3.5 is a hybrid model, whose recurrent layers cannot be rolled back, so the server resumes from checkpoints it saves at the start of the newest message and near the end of each prompt. A conversation that only grows costs little: in a short check on two `multi` tasks, the server processed 2,892 of 11,873 prompt tokens and took the rest from its cache.

But once the conversation no longer fits, `fitToContext` shortens or removes the oldest tool result, near the start, and does so again at nearly every later step. The server then processes everything after it again. A preview user's server log showed three or four steps in a row that each re-read about 2,000 tokens, 3–4 minutes a step on that laptop, with only 16–26% reused.

**The change.** With `fitHeadroom`, a conversation that no longer fits is fitted to that share less than the budget, so the next steps only add to the end. It is not applied on the last step, where nothing follows. The harness now records the prompt tokens the server took from its cache (`usage.prompt_tokens_details.cached_tokens`) and its prompt time, per call and per task, and prints the totals. `--fit-headroom` sets the value to measure. The app keeps 0 until it is adopted.

**Measuring it.** Runs on one build and CPU repeat exactly (the 0.53.0 report run reproduced 0.51.0), and the change acts only once a conversation does not fit. So a task that never had to fit gives the same result either way. The baseline runs every task. The variant, `fitHeadroom` 0.25, runs only the tasks whose baseline had to fit, plus three control tasks that did not, to check that they repeat. The held-out suites are read as totals.

**Adoption condition, declared before the run.** At 4,096 tokens, on `field`, `holdout`, `multi` and `multiholdout`, headroom 0.25 is adopted when, for both Qwen3.5-4B and 2B:
1. passed tasks do not fall on `field` or `multi`, and the held-out totals (`holdout`, `multiholdout`) do not fall;
2. answers labelled Quotes found that fail their task do not rise, over the four suites;
3. on the tasks that had to fit, the prompt tokens the server processed fall by at least 20%.

**At 4,096 tokens, no 4B task had to fit**, so the change cannot act there, and part 3 has no tasks to be met on. The baseline ([json](../results/field-0.54-cache-qwen3.5-4b-q4km.json)) is also a fresh 4B run on `main`: `field` 80 of 89, `multi` 9 of 13, `holdout` 35 of 37, `multiholdout` 5 of 8, and 4 of 103 answers labelled Quotes found failed. The largest prompt was 3,035 tokens. The server processed 178,554 of the 466,678 prompt tokens sent, and took the rest from its cache. That is 0.84 times the least possible (each task's largest prompt plus its replies, processed once), since the system prompt is cached between tasks too. A conversation that only grows wastes nothing. The three control tasks, run again with headroom, repeated exactly. The 2B run at 4,096 tokens was not started: in the 0.48.0 multi run, none of 2B's 21 tasks had to fit either.

So the offline suites do not reach the state the preview user's laptop was in. There, after a reply was cut off at 512 tokens, the limit was raised to 1,024 for the rest of the question (0.50.0), which leaves less room for the conversation. Long PDF reads and Wikipedia and OpenAlex results then had to be fitted at every step.

**The stress test, declared before its run.** At 2,048 tokens, as in the earlier fitting changes (0.43.0–0.45.0), on their task lists: 38 tasks for 4B and 82 for 2B (the tasks that lost results at 2,048 tokens, plus 11 controls), from `pdf`, `research`, `unanswerable`, `field` and `holdout`. The baseline runs them all with headroom 0. Headroom 0.25 then runs the ones whose baseline had to fit, plus three that did not. Headroom 0.25 is adopted when, for both models:
1. passed tasks, over the suites other than `holdout`, do not fall, and the `holdout` total does not fall;
2. answers labelled Quotes found that fail their task do not rise;
3. on the tasks that had to fit, the prompt tokens the server processed fall by at least 20%.

**Result: not adopted** ([baseline](../results/field-0.54-ctx2048-qwen3.5-4b-q4km.json), [headroom 0.25](../results/field-0.54-ctx2048-headroom-qwen3.5-4b-q4km.json)).
- **The waste is real at 2,048 tokens.** 27 of 4B's 38 tasks had to fit, as in 0.42.0. On them, the server processed 73,394 prompt tokens, 1.92 times the least possible, and reading prompts took 3,410 of their 5,615 s. The 11 tasks that did not fit stayed at 0.74 times the least.
- **Headroom cut it by less than asked, and cost two tasks.** On the tasks that had to fit, the server processed 17.4% fewer tokens (60,631), under the 20% asked for. Prompt time fell by 20% (2,728 s) and wall time from 94 to 81 minutes. But `pdf` fell from 2 to 1 and `field` from 20 to 19 of 23. `p04` lost the annual report's "EUR 96,000" when that read was shortened sooner, and answered without the amount. `f24` answered after two reads instead of three, missing what the third gave. `holdout` stayed at 9 of 9, answers labelled Quotes found that failed stayed at 2, and the three controls repeated exactly.
- **2B was not run to the end.** The condition needs both models, so 4B's result decides it. The 2B baseline was stopped after it started.

`main` keeps `fitHeadroom` at 0. The recording of cache use stays: any change meant to make steps faster can now be judged by the prompt tokens the server processes.

What would help most is not reaching this state on a 4,096-token context. On the preview user's laptop, the state followed a cut-off reply, after which every later call kept 1,024 tokens free for its reply (0.50.0), searches and reads included, which need fewer than 100. Keeping the raised limit for final answers only would leave the conversation that much more room.

### Room for the raised reply limit only where a long answer is due (0.55.0)

After a reply is cut off at 512 tokens, the retry gets 1,024 (0.31.0), and since 0.50.0 every later call of the question keeps that limit. So every later call also keeps 1,024 tokens free, searches and reads included, which need under 100. On a 4,096-token context, with long reads, that left the conversation fitted, and processed again by the server, at every step. That is the state of the preview user's slow laptop (see the fit-headroom section above).

**The change.** With `longReplyRoom: "when-answering"`, the context keeps room for the raised limit only on the retry right after a cut-off and on the last step, where a long answer is due. Other calls ask for as much of the raised limit as the room left allows, at least 512. A reply cut off by that room is retried with the full raised limit. Before any cut-off, nothing changes. The default stays `"always"` until measured. `bench:report` now records each section's cut-off replies, the results it had to fit away, and its cache use (`--long-reply-room` sets the value).

**Measuring it.** No offline field task has a cut-off reply (none in the 0.54.0 4B baseline), so it is measured on the report suite at 4,096 tokens, whose broad section questions get long answers, planned as the app plans. The baseline runs every report. The variant runs only the reports with a section whose reply was cut off, plus one that had none as a control. A report without a cut-off cannot differ.

**Adoption condition, declared before the run.** `"when-answering"` is adopted when at least one model has sections with a cut-off reply, and every such model meets all of these:
1. report coverage on `reports` does not fall, and the `reportsholdout` total does not fall;
2. matched sections labelled Quotes found without their facts do not rise, and sections that end without an answer do not rise;
3. on the sections with a cut-off reply, the prompt tokens the server processed fall by at least 20%.

**Result: no effect, not adopted** (baselines: [4B](../results/reports-0.55-qwen3.5-4b-q4km.json), [2B](../results/reports-0.55-qwen3.5-2b-q4km.json); `"when-answering"`: [4B](../results/reports-0.55-longroom-qwen3.5-4b-q4km.json), [2B](../results/reports-0.55-longroom-qwen3.5-2b-q4km.json)). The baselines repeat the 0.53.0 run's reports exactly.

| | Sections with a cut-off reply | Prompt tokens processed on them | Coverage, `reports` / held out | Labelled wrong | No answer |
| --- | --- | --- | --- | --- | --- |
| 4B | 6, in 4 reports | 22,922 → 22,922 (0%) | 9 → 9 of 23 / 6 → 6 of 9 | 0 → 0 | 2 → 2 |
| 2B | 7, in 5 reports | 13,415 → 13,275 (−1.0%) | 3 → 3 of 23 / 6 → 6 of 9 | 0 → 0 | 0 → 0 |

- **4B's sections came out identical.** After every cut-off, the retry was the final answer, and both settings keep the full room for a retry. 2B's 13 cut-off replies, in 7 sections, likewise ended at the answer. One section differed slightly, by 140 tokens. The controls repeated exactly.
- **The targeted case never happened.** In the preview user's log, a 568-token answer was rejected by the check that the model reads what it quotes, and then each 26-token read was fitted at the raised limit. That case needs a long answer that quotes search snippets, followed by reads, with long documents or open sources. The offline report suite does not reproduce it.
- **No harm was seen either**, in 13 sections with cut-off replies. So the case for the change rests on its design and on the unit test, which scripts the user's sequence (a cut-off, then reads) and fits nothing where `"always"` fits three results away. Under the declared condition it is not adopted: `longReplyRoom` stays `"always"`. Switching it on without a measurement that reaches the case would be the project owner's decision.

### Short forced reads: the passage around a quote (0.56.0, measured, not adopted)

When an answer quotes an open-source document seen only as a search snippet, the read-first rule sends the model to read it. Since PR #116, that read gives the part holding the quote: a whole part, about 1,800 characters. A preview user's arXiv question had five such reads in a row, each leaving less room and making the server process the conversation again, 25 of 47 minutes on a laptop CPU.

**The change.** With `forcedReadPassage`, that read gives only the passage around each quote: the quote and about 300 characters on each side, cut at word boundaries, with the part to read for more. A quote not found in the document still gets the whole part, so the model can see what it got wrong. A part the model names is given whole, and the user's own documents are not affected. Off until measured: `--forced-read-passage` sets it.

**Measuring it.** The offline suites use no open sources, so the rule never sends the model to one. `--as-source` serves the field documents as an open source, "the document archive": same documents, same search, but reached as Wikipedia or arXiv are, with snippets, the read-first rule and session reads. Each task now records the objections that sent the model on (`objections`). The baseline runs `field`, `holdout`, `multi` and `multiholdout` this way. The variant runs only the tasks where the rule sent the model to read what it quoted, plus three that it did not, which must repeat. The held-out suites are read as totals. Prompt tokens processed carry the server's cache over from the task before, so the first task of a run counts a few hundred more.

**Adoption condition, declared before the run.** At 4,096 tokens, through the archive, `forcedReadPassage` is adopted when, for both Qwen3.5-4B and 2B:
1. passed tasks do not fall on `field` or `multi`, and the held-out totals do not fall;
2. answers labelled Quotes found that fail their task do not rise;
3. on the tasks where the rule sent the model to read, the prompt tokens the server processed fall by at least 20%.

A model with no such task is untested, and the change is not adopted on its account.

**Result: not adopted** (through the archive, on an Intel Xeon @ 2.10GHz with llama.cpp `fae9ac5` built with `-DGGML_NATIVE=OFF`. Baselines: [4B](../results/field-0.56-archive-qwen3.5-4b-q4km.json), [2B](../results/field-0.56-archive-qwen3.5-2b-q4km.json). Short forced reads: [4B](../results/field-0.56-archive-passage-qwen3.5-4b-q4km.json), [2B](../results/field-0.56-archive-passage-qwen3.5-2b-q4km.json)).

| | Tasks sent to read | Prompt tokens processed on them | Passed: `field` / `multi` / held out | Labelled Quotes found, wrong |
| --- | --- | --- | --- | --- |
| 4B | 54 (34 not held out) | 47,786 → 37,894 (20.7% fewer) | 76 → 76 of 89 / 4 → 4 of 13 / 34 → 34 of 45 | 3 of 85 → 4 of 86 |
| 2B | 8 (3 not held out) | 7,797 → 9,718 (24.6% more) | 63 → 63 of 89 / 1 → 1 of 13 / 26 → 26 of 45 | 12 of 64 → 12 of 63 |

- **4B saved what was asked for, just.** On its 54 tasks, prompt time fell from 1,514 to 1,257 s and wall time from 76 to 72 minutes. Of the 34 tasks that can be named, 24 took the same steps, most with fewer tokens processed. Six processed more; on four of them, with the same steps, the cache carried over from the task before differed. No task passed or failed differently. But one more answer was labelled Quotes found and failed. It is on a held-out multi task that failed in both runs, so only the count is read. That breaks condition 2.
- **2B read more.** On `f24`, 2B was given the passage around its quote and answered the same, but only after four more reads of the same document: once by its ID, which gives the part that best matches the question, then three times by its parts' IDs. In the baseline, one read of the part was enough. Of the 8 tasks, 4 were followed by another read, against 2 in the baseline. So the processed tokens rose, and condition 3 fails.
- **The test bed worked.** The read-first rule sent 4B to read in 54 of 147 tasks, and 2B in 8. The three controls repeated exactly on both models.

`main` keeps `forcedReadPassage` off. The archive source (`--as-source`) and the recorded objections stay, so a later change to how open sources are read can be measured offline.

A short passage saves the most when the model trusts it, as 4B mostly did. 2B, at least once, went looking for the rest. So the next try could give the passage and a little more of the part, or show the passage only when the quote was found exactly. Both would need a new condition, declared before the run.

### DataCite beyond arXiv: a check before building the source

The arXiv source searches DataCite for arXiv's records only. DataCite also registers works from thousands of other repositories, but it holds their records, not their text, so a DataCite source adds over OpenAlex only where a work's full text can be read from a web page. Before building one, a check (2026-11-03) searched DataCite for 8 questions (retrieval-augmented generation, coral reef bleaching, malaria vaccines in children, Ada Lovelace's analytical engine, urban heat islands, transformer quantization, arsenic in groundwater, the Ming Great Wall), as the source would: the words joined with OR, sorted by relevance, texts only (articles, preprints, reports, theses, conference papers), without arXiv's records. Of the top 20 results of each, 160 in all:

- **Zenodo hosts 95 (59%)**, and 18 of 20 on each AI question. The other 65 are spread over dozens of university repositories and journals. No record gives a direct file link (`contentUrl`).
- **51 (32%) repeat a title already found**: Zenodo gives each version a DOI, and the work as a whole another.
- **142 (89%) have an abstract of more than 200 characters.**
- **Zenodo's files can be read from a web page.** Its API and its file downloads send `Access-Control-Allow-Origin: *`, and a concept DOI's record redirects to the latest version. Of the 95 Zenodo results, 90 are open, 2 restricted and 3 deleted (HTTP 410); 82 have a PDF. Of the 47 distinct records with a PDF, 46 were downloaded (one is over 15 MB) and all 46 have text (`pdftotext`: a median of 21,000 characters, 8 pages).
- **What the model would see**: of the first 5 distinct works of each question, 18 of 40 (45%) can be read in full, from 0 of 5 (malaria vaccines, mostly university repositories) to 4 of 5 (retrieval-augmented generation, the Great Wall).

So the source was built (`src/sources/datacite.ts`): it keeps the first record of each title, reads Zenodo works from their first PDF up to 20 MB, and reads any other work, or one whose PDF can't be read, as its abstract, saying why. Relevance was looked at, not measured: the titles mostly match the question, but older subjects bring in loosely related work (Ming dynasty musical instruments for the Great Wall). No offline suite measures the source; it is off by default, like the other open sources. Zenodo answers Node's own `fetch` with "403 Forbidden: unusual traffic" while it answers `curl` and Chromium (a page on another origin got the record, through the version redirect, and the PDF), so the harness, which runs in Node, can't read Zenodo; in the app, the source was tried end to end in Chromium.

### Headings kept with what they introduce (0.57.0, defect fix, models not yet run)

A preview user's report card (a Word file, November 2026) has a short heading before each table ("Mathematics") and a page header above each term ("Student Name: …", "Grade: 6", "Learning Record – Third Term"). The chunker packed paragraphs until a chunk was full, so a heading was often the last paragraph of one chunk and its table the first of the next: of the 10 parts, 9 ended with the next subject's name, and every table after the first started a part without its subject. A model reading such a part could not tell which subject a row was about, or took it from the heading at its end, which belongs to the next table. Asked about the student's knowledge and skills, Qwen3.5-4B read one part, found no name in it, and answered "not found".

So a chunk no longer ends with heading-like paragraphs: they move to the start of the next chunk, if they fit there with the paragraph they introduce (`src/documents/chunk.ts`). A heading-like paragraph is a Markdown heading, or one to four lines, each at most 80 characters, none ending a sentence (".", "!", "?", ";", ","; a closing ":" counts as a heading). Some short lines that are not headings pass too; moving one only moves where two chunks meet, and quotes are checked against the whole document. `tests/documents.test.ts` has the report card's layout with made-up names: it fails before the change (a part ends "…\n\nMathematics") and passes after.

| Retrieval | Before | After |
| --- | --- | --- |
| Research (19), PDF (4) | 100% | 100% (unchanged) |
| Field (74), its 7 documents | 97.4% documents, 93.3% passages, 69 complete | **unchanged** |
| Field + 100, 300 or 1,000 generated documents, seeds 1–5 (15 runs) | passages 88.8–91.0%, 67–69 complete | **one answer passage and one complete task fewer in every run** (`f46`); one cited document fewer in 11 of 15 (`f84`, which already missed its answer passage) |

- **What changed in the field documents:** the user guide's parts now start at their section headings ("## 2. Choose where the model runs", "## 4. Ask questions"), so it is 11 parts instead of 10, and the MPL's clause titles ("2.4. Subsequent Licenses", "5. Termination") start the parts of their clauses. The other documents are unchanged.
- **What is lost:** `f46` asks in French which permission lets the preview site reach a server on one's own computer; the answer ("Apps on device") is in the English user guide. With the guide's sections starting at their headings, that paragraph is now a part of its own (752 characters), and among generated documents another part of the guide outranks it on the few words the French question shares with it ("site"). It is the same task in all 15 runs. `f84` asks about two documents; in 11 runs one of them, the user guide, drops out of the results, but its answer passage was not found before either. Tuning the rule to keep it would be tuning to one task, which this suite exists to prevent, so the floors in `tests/retrieval.test.ts` were lowered by that one passage: 300 generated documents, seed 1, now 89.9% of answer passages and 68 complete.
- **Not yet run on a model.** This was adopted as a [defect fix](#rule-for-prompt-and-guard-changes) at the project owner's request, before the model runs the clause asks for, because llama.cpp could not be built where it was written. Next: run research, unanswerable, pdf, field and held-out on Qwen3.5-2B and 4B against 0.56.0, and record the comparison here. By the clause, it is reverted if, on either model, a protected suite loses at least two more tasks than it gains, or loses with a p-value below 0.25.

### Office documents (0.58.0)

The field documents are text, Markdown and one PDF. A preview user researches Word files, Excel workbooks and CSV files (November 2026), which Kovrune reads since #122–#126, and the first of them, a report card, showed two defects no suite could: table columns lost (#123) and headings cut from their tables (#124). The **office suite** asks about such files (`eval/field/office.ts`):

```bash
npm run bench:endpoint -- --model <model> --suites office,officeholdout --modes constrained --out eval/results/<name>.json
```

- **Documents,** made up and built by `office/source/make.py` (LibreOffice 24.2 for the .docx and .xlsx), read through the app's own extraction:
  - `report-card-2025.docx`: a report card in the user's layout, three pages with the student's name and term only at the top of each, a heading before each subject's table of marks (◯ under Excellent, Good or Needs Improvement), a behaviour table, comments and a two-column staff table. Its marks differ between the First and the Third Term, and 4 of its 7 parts do not say which term they are: the gap [fix B](../../docs/office-formats.md) would close.
  - `orders-2025.xlsx`: 60 orders with dates (`yyyy/m/d`) and yen amounts under a title row, customers on a second sheet, returns on a hidden third.
  - `inventory-sjis.csv`: 60 parts in Japanese, saved as Japanese Excel saves CSV (Shift_JIS, the yen sign as byte 0x5C).
  - The library also holds the seven field documents, as other documents a user has. The field suite's own library is unchanged.
- **Questions:** 15 in `office`, 7 in `officeholdout`, which is read only as totals, as the other held-out suites are. Over the three documents: marks asked for by term (the facts differ between terms), a question needing two tables, behaviour and comments, the staff table; an order's total and status, a phone number, a city and a contact that need the two sheets, the hidden sheet; and stock, a warehouse, a price and a date asked in Japanese. Each suite has a question the documents do not answer (a Calligraphy mark, an email address, a fax number). They were written before any model ran on them, and are not changed to fit a run.
- **Search alone** (`bench:retrieval`, no model): the cited documents for all 19 answerable questions, the answer passages for 18; `o03` (two subjects' tables) finds one of the two. For a mark, the fact ("Good") is in every part of the report card, so this measure cannot tell whether search found the right term's part; only the model runs can.
- **Not yet run on a model.** The plan, on the project owner's laptop overnight:
  1. **The heading fix's revert check (#124, 0.57.0):** research, unanswerable, pdf, field and holdout at `9e5092c` (0.56.0) and at this version, on Qwen3.5-4B, then 2B, compared with `bench:compare` by [the defect-fix clause](#rule-for-prompt-and-guard-changes). The office suite cannot run at 0.56.0, which reads no spreadsheets.
  2. **The office suite's baseline:** office and officeholdout at this version, on both models. Fix B is then built only if the report card's questions fail for want of their term, and measured against this baseline.

  ```bash
  llama-server -m Qwen3.5-4B-Q4_K_M.gguf -c 4096 -np 1 --jinja --port 8080
  npm run bench:endpoint -- --base-url http://127.0.0.1:8080/v1 --model qwen3.5-4b --context 4096 \
    --extra-body '{"chat_template_kwargs":{"enable_thinking":false}}' --modes constrained \
    --suites research,unanswerable,pdf,field,holdout,office,officeholdout --out eval/results/office-0.58-qwen3.5-4b-q4km.json
  ```

### Clinical units, directions and significance (0.59.0, defect fix)

An audit from a health sciences researcher's point of view ran the sentence check (`src/agent/support.ts`) on sentences from trial reports. With a real quote, these wrong sentences were all marked backed, so only the model's own review stood between them and **Quotes found**, and that review catches few wrong answers ([audit F2](../../docs/ai-ml-audit.md#f2-high-the-word-checks-pass-contradictions-and-the-self-review-rarely-catches-them)):

| The quote says | The answer says | Before | After |
| --- | --- | --- | --- |
| mortality was **lower** (HR 0.82) | mortality was **higher** (HR 0.82) | backed | **not backed** |
| 500 **µg** daily | 500 **mg** daily | backed | **not backed** |
| 7.2 **mmol/L** | 7.2 **mg/dL** | backed | **not backed** |
| **no** significant difference (P=0.41) | a significant difference | backed | **not backed** |
| fever was **present** in 62% | fever was **absent** in 62% | backed | **not backed** |
| HR **0·82** (as The Lancet prints it) | HR 0.82 | not backed | **backed** |
| HR 0.82 (a quote of "0·82" typed with a full stop) | | quote not found | **found** |

What changed:
- **Clinical units** (`UNITS`): mg, µg (also "mcg", "ug"), ng, g, kg, mL, L, mmol, µmol, nmol, mEq, IU, mm (with "mmHg", since sources write "mm Hg" too), cm and kcal. Only a unit's first word is compared, so "mg/kg" and "mg/day" are one unit here.
- **Directions** (`OPPOSITES`): ten pairs of opposites (higher/lower, increased/reduced, improved/worsened, greater/smaller, longer/shorter, gain/loss, present/absent, positive/negative, superior/inferior, above/below). A sentence that says one side is not backed when the quotes and titles say only the other. Quotes that say neither leave it to the other checks, so "lower risk" may still paraphrase a hazard ratio. A right answer that turns a comparison round is marked too; that is the cheaper mistake.
- **Significance** (`significance`): a sentence that says something was significant is not backed when the quotes speak of significance only to deny it ("no significant", "not statistically significant", "non-significant", "did not reach" or "failed to reach significance"). A negation reaches four words and stops at a comma or "but", so "no change in weight, but a significant fall in blood pressure" still says something was significant. The "not" rule (0.36.0) checks only a "not" the sentence adds, not one it drops, and this is the drop that matters most in a trial report.
- **Middle-dot decimals** (`normalizeForMatch`): "0·82" between digits reads as 0.82, in quotes and sources alike, one character for one so offsets hold.

**Effect on recorded runs: none.** Sentence support runs after the model's final answer, and decides only the label and whether the review is asked, so `bench:rescore` gives the exact effect. Over every report it can re-score (4,836 answers, 2,090 labelled **Quotes found**), no label and no count of backed or judged sentences changed. So it costs no right answer its label on these suites; but these suites have no clinical text, so they cannot show what it gains either. That needs a biomedical suite: openly licensed trial and cohort reports with questions on effect sizes, units, negative results and table values, a third held out.

`tests/support.test.ts` ("clinical units, directions and significance") fails on four of its five tests before the change and passes after. Adopted as a [defect fix](#rule-for-prompt-and-guard-changes): the model runs the clause asks for would repeat their recorded actions, since nothing before the final answer changed.

**Limits:** English words only for directions and significance; a quote that says both sides of a pair backs either ("costs were higher, while mortality was lower" backs "mortality was higher"); compound units are compared by their first part.

### Clinical trial reports (0.60.0)

The `clinical` and `clinicalholdout` suites ask 33 questions over ten open-access trial reports: effect sizes, negative results, doses and table values. They have their own documents, library and README: [`eval/clinical/README.md`](../clinical/README.md). Search alone finds the cited paper for 29 of 30 answerable questions and 84.1% of answer passages. The first runs: Qwen3.5-4B passes 17/23 and 7/10, Qwen3.5-2B 13/23 and 4/10, and answers labelled **Quotes found** are wrong 3 of 20 and 5 of 14 times. Re-scored at 0.61.0, with two task defects fixed, 4B passes 19/23 and is wrong 2 of 20 times under the label ([results](../clinical/README.md#the-first-model-runs-0600)).

### A target is not a count (0.62.0, defect fix)

In the clinical suite's first runs, both models gave a trial's planned sample size (25) as the number it recruited (18), quoting the sample size calculation, and both answers were labelled **Quotes found** (`c09`). A sentence that says how many were recruited, enrolled, randomised or included is no longer backed by a quote that gives that number only as a target: a planning word ("desired", "planned", "target", "calculated", …) just before it, or "was calculated" just after. `tests/support.test.ts` fails before and passes after. Re-scoring every recorded report changes only those two labels: 4B's wrong answers under the label go from 2 of 20 to 1 of 19, 2B's from 5 of 14 to 4 of 13. `bench:rescore` now uses a recorded review only where the app would ask for one, which changes one more label in an experiment that was not adopted. Details: [the clinical suite](../clinical/README.md#a-target-is-not-a-count-0620).

### A document's first parts first (0.63.0, measured, not adopted)

A search change, measured on the clinical suites and not adopted ([#141](https://github.com/bowo-prasetyo/kovrune/pull/141), closed unmerged). Search ranked a long document's own parts by relevance times a weight for their position (1 + 0.3 × e^(−(n−1)/3)), so a paper's abstract could take a slot from its own Discussion:
- **A first design was rejected:** it weighted every document's first parts, and lost cited documents in a larger library (93.5% to 88.3% with 300 generated documents).
- **Search alone, the second design:** the clinical suite's recorded searches showed every fact for 52 of 58 tasks instead of 46. The field suite lost one answer passage (`f46`).
- **Models:** on the clinical suites, `c06` passed on both models and `c02`, a value only in a table, failed on both; the totals moved by one task either way.
- **Why not adopted:** the field and protected suites were not run. The change helps the abstract and costs the tables, by its design, for about even in total.

Details: [the clinical suite](../clinical/README.md#a-papers-first-parts-first-0630-measured-not-adopted).

### Replaying recorded runs (0.64.0)

The rule asks for both models' runs of research, unanswerable, pdf, field and holdout before and after a change, on one machine: about 13 hours on the 4-core container where the clinical suite was written. Most of those runs repeat: in the lead-weight experiment (0.63.0, [#141](https://github.com/bowo-prasetyo/kovrune/pull/141)), re-running every search recorded in the 0.42.0 and 0.30.0 runs through both versions of search changed none of research's, unanswerable's or pdf's, and 34 of field's 101 (29 of 89 tasks). Those runs are where the time goes, and they cannot change.

`bench:replay` (`eval/replay.ts`, `eval/harness/replay.ts`) tells them apart without a model:
- **Recording:** `runBenchmark` records each task's model calls, in order, as the app records a question to resume it (`ReplayingModel`, `RecordedCall` in `src/agent/replay.ts`): the agent's steps, and the calls for translating search terms and checking the answer, each with the conversation's fingerprint (`replies` in each task's result).
- **Replay:** each version's own `runBenchmark` runs the task with a model that gives the replies back and logs every request (`ReplayModel`): messages, token limit, temperature, JSON schema.
- **Comparison:** whatever a change touches before the model's input is compared, from search and reading to prompts, guards, context fitting and translation, by running the code itself; nothing in the agent loop is re-implemented.
- **Self-check:** a recording must replay on the code that made it, each request the very conversation its fingerprint recorded, or the task is "undecidable" and run.

**Checked against real runs.** Qwen3.5-2B ran eight tasks on `main` (0.62.0's search), with replies recorded ([json](../results/replay-check-main-qwen3.5-2b-q4km.json)).
- **Against `main`:** replaying them on `main` called all eight "same".
- **Against the lead weight:** replaying them against the lead-weight branch ([#141](https://github.com/bowo-prasetyo/kovrune/pull/141)) called three "same" (`r01`, `r05`, `c13`) and five "differs" (`f01`, `f28`, `c02`, `c06`, `c16`, each from its second or fourth request).
- **The real run:** 2B then ran the same eight tasks with the lead weight ([json](../results/replay-check-lead-qwen3.5-2b-q4km.json)). The three "same" tasks took the same actions and gave the same final answers; the five "differs" did not.
- **Merge:** merging the three replayed results with the five re-run ones gave a complete report that `bench:compare` read as a whole.

The recording of `main` was made with this version's harness (0.64.0); the run with the lead weight was made on its branch, at 0.63.0, which records no replies, and is compared by its actions and answers. Recording the eight tasks twice on `main` gave the same actions and answers both times.

**Limits:**
- **"Same" holds for the machine, model file and server build that recorded the run.** Runs do not repeat across machines, so the baseline must be run where the change was.
- **Labels and scoring are not the model's input.** `bench:rescore` applies a version's to recorded answers.
- **Reports from before 0.64.0 cannot be replayed.** They have no replies.

### A long document's outline (#144, measured, not adopted)

Measured on an unmerged branch ([#144](https://github.com/bowo-prasetyo/kovrune/pull/144), closed), at a harness it numbered 0.65.0 before `main` gave that number to the 0.8B browser model; its reports say 0.65.0. Reading a part of a long document showed the model its outline, once: the parts with their headings and table captions. On the clinical suites, Qwen3.5-4B passed 21/23 instead of 19/23 and 8/10 instead of 7/10, reading the Findings and Table 1 by their part IDs; Qwen3.5-2B, which re-reads the parts it has read, did not use it (12/23 and 5/10, against 13/23 and 4/10).

By the rule, both models ran research, unanswerable, pdf, field and holdout, the base only on the tasks `bench:replay` said differ (76 of 160 on 2B, 74 on 4B). The first 4B run lost `f75` and `f83`: the MPL-2.0's underlined (Setext) headings were not taken, so its outline left out its last sections and the model read parts 1 to 6 in order. With that fixed, and the 19 and 20 licence tasks the fix changes run again, nothing regresses but field does not improve: 4B 80/89 → 80/89, 2B 63/89 → 63/89 (2 gained, 2 lost), holdout 34/37 → 34/37 and 24/37 → 25/37. So the outline is not adopted. Reports: `field-outline-base-*`, `field-outline-*`, and the first run's `field-outline-nosetext-*`. Details: [the clinical suite](../clinical/README.md#a-long-documents-outline-144-measured-not-adopted).

### A prompt the server refuses as too long (0.66.0, defect fix)

The agent fits each prompt to the context by `estimateTokens` (3.5 characters a token), which counts ordinary text short: on a trial report's part it estimated 476 tokens where Qwen3.5's tokenizer counted 549, and on the user guide's 507 where it counted 622. In the outline experiment (#144, above), a held-out clinical task's prompt reached 4,111 tokens against llama.cpp's 4,096, and the task ended in an error. Since 0.66.0, on llama.cpp's `exceed_context_size_error`, the agent fits the conversation to as much less as the prompt was over and asks the step again, up to three times (`contextOverflow` in `src/agent/agent.ts`, with unit tests). The refused step is not counted.

**Measured with `bench:replay`, by the defect clause.** Only a task that would end in that error takes the new path. Replaying both models' recorded runs of research, unanswerable, pdf, field and holdout on the code without the outline (`field-outline-base-*`, 160 tasks each, none of which errored), `main` against the fix, found every task the same: the fix changes nothing in a run that fits, so no model runs were needed. In the outline experiment, the task that had errored was run again with the fix and finished normally.

### Engineering units, signs, powers of ten and changes (0.67.0, defect fix)

An audit from an engineering researcher's point of view ran the sentence check (`src/agent/support.ts`) on sentences from datasheets, test reports and a two-column paper extracted with pdf.js. With a real quote, 13 of 18 wrong sentences were marked backed: the unit list had software and clinical units only, `numbers()` dropped minus signs and split powers of ten into their digits, and no opposites were engineering ones. As with the clinical checks of 0.59.0, only the model's own review then stood between them and **Quotes found**:

| The quote says | The answer says | Before | After |
| --- | --- | --- | --- |
| 276 **MPa** | 276 **GPa** | backed | **not backed** |
| 600 **V**; 2.4 **MHz**; 15 **mW**; 45 **kN** | 600 **kV**; 2.4 **GHz**; 15 **W**; 45 **N** | backed | **not backed** |
| 100 **nF**; 20 **dBm**; 350 **°C** | 100 **µF**; 20 **dB**; 350 **K** | backed | **not backed** |
| 15 **mW** | 15 **MW** | backed | **not backed** |
| from **−40 °C** to 85 °C | from **40 °C** to 85 °C | backed | **not backed** |
| **− 25 °C** (pdf.js sets the sign apart) | **25 °C** | backed | **not backed** |
| 1.2 × 10^**-3**; 1e**-6** | 1.2 × 10^**3**; 1e**6** | backed | **not backed** |
| 40 **m Ω** (pdf.js sets the prefix apart) | 40 **kΩ** | backed | **not backed** |
| the **maximum** deflection; a **tensile** force; the **inlet**; **passed** | **minimum**; **compressive**; **outlet**; **failed** | backed | **not backed** |
| improved **from 96.4% to 97.1%** | improved **from 97.1% to 96.4%** | backed | **not backed** |
| a change of −3.2% | fell by 3.2% | backed | backed |
| 1.2 × 10⁻³ | 0.0012 | not backed | **backed** |

What changed:
- **Engineering units** (`ENGINEERING_UNITS`): pressure and stress (Pa, hPa, kPa, MPa, GPa, mPa, bar, mbar, psi, ksi, atm), force (N, kN, MN, N·m as "Nm", lbf), voltage, current, charge, power and energy (V, mV, µV, kV, MV, A, mA, µA, nA, kA, Ah, mAh, W, µW, mW, kW, MW, GW, Wh, kWh, MWh, GWh, J, mJ, kJ, MJ, eV to GeV), frequency (Hz to THz, rpm), resistance, capacitance and inductance (Ω, mΩ, kΩ, MΩ, pF to mF, nH to mH), temperature (°C, °F, K), decibels (dB, dBm, dBi, dBc, dBA, dBW, dBV), and µm, nm, ns, µs. Symbols are read **in their case** (`normalizeForMatch(…, { keepCase: true })`), since "mW" and "MW", or "mPa" and "MPa", differ only there. A symbol in another case is not read as a unit, so it is left to the other checks, as before. Symbols that are also common words or other units are left out: "F", "H", "S", "T", "us".
- **Signs** (`numbers`): a "-", "−" or "–" before a number is its sign, unless a letter or digit stands before it, so "LSA-2024-07", "61000-4-2" and "20–30" have none. A minus sign that pdf.js sets apart ("− 25") is joined to its number. A sentence may give the size of a negative quoted number when it says the value changed downwards ("fell", "decreased", "dropped", "minus" and others, `FALL`); words for a low value ("lowest", "below") do not count.
- **Powers of ten** (`numberText`): "1.2 × 10^-3", "1.2×10⁻³", "1.2e-3" and "2.5 × 10 − 6" (as pdf.js gives a superscript) are written out as one number, so they match "0.0012" and do not match "10^3". A superscript after a digit stays an exponent, where compatibility forms alone made "10⁶" read as 106. After "×", a power needs "^" or a sign, so "4 × 10 mm" stays a size.
- **Prefixes set apart** by pdf.js: "40 m Ω" reads as 40 mΩ, "71 ° C" as 71 °C.
- **Opposites** (`OPPOSITES`): "exceed" joins "above", against "below", and there are eleven new pairs: maximum/minimum, tensile/compressive, inlet/outlet, upstream/downstream, heating/cooling, charge/discharge, leading/lagging, faster/slower, stronger/weaker, pass/fail, accepted/rejected.
- **Changes** (`changesBacked`): a change "from" one number "to" another that the quotes give only the other way round is not backed.
- **The cross-check** (`answersAgree` in `src/agent/crosscheck.ts`) compares numbers with their signs too, with the same allowance for the size of a fall, and before the word-for-word match, which drops a leading "−" as punctuation.

**Effect on recorded runs: none.** `bench:rescore`, run on each report on its own (six files it cannot read: M0 benchmarks and one early slice report), re-scores 6,487 answers in 87 reports, 2,856 of them labelled **Quotes found**. No label and no count of backed or judged sentences changed. `answersAgree`, run again on the 993 recorded cross-checks against their answers, gives the same verdict for every one. So it costs no right answer its label on these suites. But these suites have no engineering text, so they cannot show what it gains either. An engineering suite would: open datasheets, public test reports and two-column papers, with questions on units, signs, limits and table values, a third held out.

`tests/support.test.ts` ("engineering units, signs, powers of ten and changes") fails on all six of its tests before the change and passes after; the new cases in `tests/crosscheck.test.ts` fail before and pass after too. Adopted as a [defect fix](#rule-for-prompt-and-guard-changes): sentence support and the cross-check's comparison run after the model's final answer, so the model runs the clause asks for would repeat their recorded actions.

**Limits:** opposites are single English words, so "falls short of the target" is not read as the opposite of "exceeds"; compound units are still compared by their first part ("N·m" and "N", "m/s" and "m"); "h" is still hours, so a henry written "H" reads as hours; a word for a fall anywhere in the sentence lets any of its numbers drop a sign; and words split apart by pdf.js ("R DS(on)" for "RDS(on)") still share fewer words with a quote than they should, which this change does not address.
### A cross-check that could not be completed does not take the label (0.67.0)

Since 0.40.0, Qwen3.5-4B's answers that its review confirms are cross-checked: the model is shown the question and the quoted passages without the answer, and asked for the answer it reads there (`src/agent/crosscheck.ts`). An answer whose cross-check read another answer, or none, lost its label. So did one whose cross-check reply could not be read at all, or whose call failed: such a check found nothing against the answer, but `agrees` was false all the same. A user asked "What do people use paracetamol for?" with the browser build of 4B, and a right answer with five right Wikipedia quotes was labelled **Quotes found, answer not confirmed**, "the model found no answer in them". On llama.cpp, the same question, answer and passages cross-check cleanly. Since 0.67.0, a cross-check counts against the answer only when it read an answer, or found none (`crossCheckRejects` in `src/agent/support.ts`); one that gave nothing to compare leaves the label to the other checks, and the label then says it could not be completed, and why (cut off at its length limit, a reply that is not an answer, which is shown, or a call that failed; the reply has been saved with the answer since the change before).

**Measured with `bench:rescore`.** The change is to the label rule, after the agent loop, so rescoring every recorded report gives its exact effect: of 6,487 recorded answers in 87 benchmark reports (six older reports, from before sentence support, cannot be rescored, on `main` either), 3 change label, and no task passes or fails differently. All three are `f17` ("Which licenses count as Secondary Licenses under the MPL-2.0?") with 4B at a 2,048-token context, in `field-0.44-ctx2048-shorten`, `field-0.54-ctx2048-headroom` and `field-0.54-ctx2048`: right answers that now keep **Quotes found**. Their cross-checks were saved without a reply, so why they could not be read is not known; like the paracetamol question, the answer is a list, which a reply cut at 48 tokens can leave unfinished.

### Each claim of a sentence checked (0.68.0)

A user asked "What is the difference between paracetamol and ibuprofen?". The answer's "Ibuprofen can cause adverse effects including diarrhea, vomiting, abdominal pain, and is associated with a higher risk of gastrointestinal bleeding and hypertension compared to paracetamol" was counted as backed: it shares more than half its words with the quote "Compared to Ibuprofen—which can have adverse effects that include diarrhea, vomiting, and abdominal pain—paracetamol is well tolerated with fewer side effects", which says nothing of bleeding or blood pressure. Its "higher" was not caught either: the direction check marks a direction only when the quotes state its opposite, and these state neither. Since 0.68.0, a sentence is also split where it joins a second claim to its first (`CLAIM_BREAK` in `src/agent/support.ts`): "and" before a verb ("…, and is associated with…"), ";", "while", "whereas" and ", but". A plain list, "diarrhea, vomiting, and abdominal pain", is not split. Each part with enough words to judge must share most of its words with the quotes, as the whole sentence must (`clausesBacked`).

**Measured with `bench:rescore`.** Of 7,319 recorded sentences, 2 change, both the same right answer of the experimental 0.8B model to `f24`, in `small-qwen3.5-0.8b-q4km` and its completeness run: "Kovrune supports the local model server **llama.cpp** …, while **Ollama** is marked as experimental in the design documentation", whose quote is "**llama.cpp server** is the supported local server; Ollama is experimental". Its second part shares 2 of 5 claim words with the quote ("marked" and "in the design documentation" are not in it), and both answers lose their label. No task passes or fails differently. The benchmark answers seldom join two claims in one sentence; the browser answers this was found in do.

### PDF layout, abbreviations and OpenAlex limits (0.70.0)

Three changes for engineering and scientific libraries, measured on a new suite of engineering documents and questions, `engineering` (25) and `engineeringholdout` (10), described in [eval/engineering/README.md](../engineering/README.md):

- **PDF pages read by layout** (`src/documents/pdf-layout.ts`). pdf.js gives a page as pieces of text with positions. They were joined with a space between every two, so a subscript, a superscript or a symbol from another font read apart ("f sw", "40 m Ω", "− 25 °C", "10 − 6"); no paragraph was marked; and a running header or footer was read into every page. Pieces that touch are now joined without a space; a paragraph ends at a wider gap, or at an indent or a move to the next column after a sentence; and a line at the top or bottom of at least 60% of the pages is read only where it first appears, with page numbers dropped. Quotes of text read before 0.70.0, or from PDFs whose pieces do not touch, are still found: the quote check also joins a minus sign, a unit prefix before Ω and a power of ten to what follows (`normalizeForMatch` in `src/agent/evidence.ts`), and still tells −25 from 25.
- **Abbreviations a library defines** (`src/tools/abbreviations.ts`). A search in words ("zero-voltage switching") adds the abbreviation the library defines for them ("ZVS"), found with the algorithm of Schwartz and Hearst, so it finds the later passages that use only the abbreviation. The reverse, adding the long form's words to a query that has the abbreviation, was tried and dropped: it moved clinical answer passages down (81.4% found against 88.4%).
- **OpenAlex** asks for 25 candidates and keeps the 5 best, can be limited to a first year, a field and open-access works, and reads a work's full text through arXiv or Europe PMC when that source is ticked too. These need the network and are covered by unit tests only.

**Retrieval** (`bench:retrieval`, no model): field 69 → 70 of 74 tasks with everything found, clinical 24 → 25 of 30 (cited documents 96.7% → 100%), the others, `cs` included, unchanged; engineering is 32 of 32 before and after, since its questions are found by search either way.

**Rescore:** the label rule and checks are unchanged, and `bench:rescore --labels` over every recorded report gives the same lines on `main` and on this branch, before and after `main`'s 0.68.0 and 0.69.0 were merged in.

**Engineering suites**, before (the suites on `main`'s code at 0.67.0) and after (this change on the same code, before `main`'s 0.70.0 and 0.69.0 were merged; neither touches PDF reading or search), constrained mode, 4,096-token context:

| Model | engineering | engineeringholdout | Quotes found, wrong | Reports |
| --- | --- | --- | --- | --- |
| Qwen3.5-4B, before | 23/25 | 9/10 | 1 of 21, 0 of 7 | [json](../results/engineering-0.68-base-qwen3.5-4b-q4km.json) |
| Qwen3.5-4B, 0.70.0 | 23/25 | **10/10** | 1 of 21, 0 of 8 | [json](../results/engineering-0.68-qwen3.5-4b-q4km.json) |
| Qwen3.5-2B, before | 19/25 | 7/10 | 0 of 9, 0 of 6 | [json](../results/engineering-0.68-base-qwen3.5-2b-q4km.json) |
| Qwen3.5-2B, 0.70.0 | **22/25** | **8/10** | 0 of 10, 0 of 5 | [json](../results/engineering-0.68-qwen3.5-2b-q4km.json) |

No task was lost on either model; 2B gained `e03`, `e10` and `e12`, and both gained one held-out task. With so few discordant tasks McNemar's p is 0.25 at best, so this shows no harm and points the right way, not more. `e10` is the abbreviation case: before, 2B searched "zero-voltage switching" and never read the passage "ZVS was achieved above 35% load"; after, it quoted it. `e12` and `e03` are less clear: before, 2B misquoted "The converter was tested" as "The prototype was tested", and gave the +22 V maximum gate voltage for the minimum; after, it quoted and answered right, which may be the cleaner text or run-to-run change. 4B's one wrong labelled answer, `e17`, is the same before and after.

**Field, pdf and holdout**, measured after adoption, against the recorded `field-outline-base` reports (the code without the outline, 0.65.0; 0.66.0 and 0.67.0 change only the overflow retry and the cross-check label). `bench:replay` cannot stand in for these runs, since the read tool's choices list every part ID and the design PDF is now cut into 32 parts instead of 37.

| Model | pdf | field | holdout | Quotes found, wrong (field) | Report |
| --- | --- | --- | --- | --- | --- |
| Qwen3.5-4B, before | 4/4 | 80/89 | 34/37 | | [json](../results/field-outline-base-qwen3.5-4b-q4km.json) |
| Qwen3.5-4B, 0.70.0 | 4/4 | 80/89 (1 gained, 1 lost) | 36/37 | 1 of 61 | [json](../results/field-0.70-qwen3.5-4b-q4km.json) |
| Qwen3.5-2B, before | 3/4 | 63/89 | 24/37 | | [json](../results/field-outline-base-qwen3.5-2b-q4km.json) |
| Qwen3.5-2B, 0.70.0 | 3/4 | 67/89 (7 gained, 3 lost) | 23/37 | 1 of 35 | [json](../results/field-0.70-qwen3.5-2b-q4km.json) |

Read with care: the base ran on llama.cpp `09338b8` on a 2.30 GHz Xeon, these on `fae9ac5` on a 2.10 GHz one, and [results do not repeat across builds and machines](#runs-repeat-on-one-machine-not-across-machines). Only 45 of 89 field tasks on 4B and 29 of 89 on 2B took the same actions, so most of the gains and losses are the run, not the change. (The engineering runs above shared one build and machine.) None of the losses traces to the change:
- 4B `f83` answered right, but stopped before reading the design and so did not cite it; its first three steps were the base's.
- 2B `f79` and `f82` are over a Wikipedia lead, which neither PDF reading nor any abbreviation touches; the first searched other words and its quote was not found in the lead, the second answered a question the lead does not answer.
- 2B `f62`: search ranked first the design part that holds "Local only", and 2B read it, then answered "Telemetry is off by default".

2B's holdout is one lower (2 gained, 3 lost, 8 of 37 tasks with the same actions), within what a change of build moves. By the rule's letter that is a regression of one held-out task; nothing in the losses points to the change, and field gains four. A run of the base on the same build and machine would settle it.

**2B on one build and machine (settled).** The code before the change (`f3a94f3`) was then run on `fae9ac5` and the same model file, first as before and then, with the change, with llama-server's [prompt cache turned off](#the-prompt-cache-makes-a-task-depend-on-the-tasks-before-it):

| Qwen3.5-2B, `fae9ac5` | pdf | field | holdout | Same actions (field, holdout) | Report |
| --- | --- | --- | --- | --- | --- |
| Before, cache on | 3/4 | 65/89 | 25/37 | | [json](../results/field-0.70-base-qwen3.5-2b-q4km.json) |
| 0.70.0, cache on | 3/4 | 67/89 (5 gained, 3 lost) | 23/37 (1 gained, 3 lost) | 35 of 89, 9 of 37 | [json](../results/field-0.70-qwen3.5-2b-q4km.json) |
| Before, cache off | 3/4 | 68/89 | 25/37 | | [json](../results/field-0.70-base-nocache-qwen3.5-2b-q4km.json) |
| 0.70.0, cache off | 3/4 | 68/89 (3 gained, 3 lost) | 25/37 (1 gained, 1 lost) | 53 of 89, 23 of 37 | [json](../results/field-0.70-nocache-qwen3.5-2b-q4km.json) |

With the cache on, the same-build comparison was still mostly noise: 42 of the 85 tasks whose actions differed first parted where the model was given the same request and replied differently. `f28` is one: same request (input hash `c25036b3`), same build, and the first search differed; run on its own, it took the same actions on both versions and passed both times. With the cache off, none did: every one of the 51 tasks that differ first differs in what the code showed the model (in each of the six that changed result, at the fourth request), so each difference is the change's doing. The totals are equal on every suite, so the change regresses neither field nor holdout on 2B, and the one-task holdout drop above was the run. `f26` and `f61`, two of the cache-on gains, also pass in the cache-off base. 4B has not been rerun this way; its holdout was not lower (36 against 34).

### Laboratory units, opposites and names (0.71.0, defect fix)

An audit from a biological and biomedical sciences researcher's point of view ran the sentence check (`src/agent/support.ts`) on 22 wrong sentences from bench papers: cell culture, immunoblots, cloning, gene regulation, mouse genetics and microbiology. With a real quote, 17 were marked backed. The clinical checks of 0.59.0 had units for doses and readings, not for concentrations, volumes or sizes; their opposites were for outcomes, not for what a gene or a drug did; and a name that one character tells apart passed whenever the rest of the sentence matched. Only the model's own review then stood between these sentences and **Quotes found**:

| The quote says | The answer says | Before | After |
| --- | --- | --- | --- |
| 10 **µM**; 45 **nM**; 150 **mM** | 10 **mM**; 45 **µM**; 150 **M** | backed | **not backed** |
| 5 **µL**; 55 **kDa**; 300 **bp** | 5 **mL**; 55 **Da**; 300 **kb** | backed | **not backed** |
| 12,000 **× g**; 10^5 **PFU** | 12,000 **rpm**; 10^5 **CFU** | backed | **not backed** |
| 2 **mM** glutamine | 2 **mm** glutamine | backed ("mM" read as millimetres) | **not backed** |
| **upregulated**; **activates**; **agonist**; **knockdown** | **downregulated**; **inhibits**; **antagonist**; **overexpression** | backed | **not backed** |
| **enriched**; **resistant**; **wild-type**; **male**; in **vitro** | **depleted**; **susceptible**; **mutant**; **female**; in **vivo** | backed | **not backed** |
| TNF-**α**; ER**α**; IL-1**β** | TNF-**β**; ER**β**; IL-1**α** | backed | **not backed** |
| CD45**+**; Tlr4**−/−**; **S. aureus** | CD45**−**; Tlr4**+/+**; **S. epidermidis** | backed | **not backed** |
| TNF-α; CD45+; S. aureus | TNF-alpha; CD45-positive; Staphylococcus aureus | backed | backed |
| *Mus musculus* but not *Rattus norvegicus* | *Rattus norvegicus* but not *Mus musculus* | backed | backed |

What changed:
- **Laboratory units** (`ENGINEERING_UNITS`, read in their case, and `UNITS`): molar concentrations (M, mM, µM, nM, pM, fM, and "micromolar" and the like), daltons (Da, kDa or kD, MDa), a centrifuge's "× g" (`numberText` writes it "xg", so it is a unit apart from rpm), enzyme units (U, mU), volumes (µL, nL), lengths of DNA, RNA and protein (bp, nt, aa), and counts of colonies and plaques (CFU, PFU). "kb" and "Mb" stay one unit with kilobytes and megabytes, as they share a symbol and a scale, so "300 kb" is not backed by "300 bp" and "4 KB" is still backed by "4 KiB". Before, "mM" was read as millimetres and "µM" as no unit, so "10 mM" was backed by "10 µM".
- **Laboratory opposites** (`OPPOSITES`), fourteen pairs: upregulated/downregulated, activate/inhibit, agonist/antagonist, overexpression/knockdown (or knockout, silencing), enriched/depleted, resistant/sensitive (or susceptible), wild-type/mutant, male/female, in vitro/in vivo, dominant/recessive, induced/repressed, hypermethylated/hypomethylated, phosphorylated/dephosphorylated, gain-of-function/loss-of-function.
- **A pair a sentence states both sides of is not judged** (`directionsBacked`), for every pair, not only the new ones. "Compound C inhibited the activation of AMPK" says which is which in its word order, which a word check cannot read; without this, it would be marked against a quote that says only "inhibited". This is the rule a quote already had: one stating both sides backs either.
- **Names one character tells apart** (`namesBacked`): a name with a Greek letter, a cell marker with its sign, a genotype, and a species with its genus shortened to its initial must be in the quotes, the cited titles or the question. They are compared in one form (`nameKey`): lower case, Greek letters by name ("TNF-α" is "TNF-alpha"), no hyphen inside ("IL-1β" is "IL1beta"), "-positive" as "+" and "-negative" as "−". A name inside a longer one counts ("TNF-α-induced"), so do two words run together ("TNF α", "CD45 positive"), and "S. aureus" is backed by "Staphylococcus aureus". A plain "-" ends a marker only after a name with a capital and a digit ("CD8-"), so the "pre-" of "pre- and post-treatment" is a hyphen.

**Effect on recorded runs: none.** `bench:rescore`, run on each report on its own (the same six files as before cannot be read), re-scores 6,627 answers in 91 reports, 2,933 of them labelled **Quotes found**, and gives the same line for every one as on `main` at 0.70.0. No label and no count of backed or judged sentences changed, nor whether any task passes. So it costs no right answer its label on these suites, the clinical, CS and engineering suites included. But no suite has a bench paper, so they cannot show what it gains either. That needs a laboratory suite: openly licensed cell, animal, genomics and microbiology papers, with questions on concentrations, directions of regulation, genotypes, figure legends and methods, a third held out. Added at 0.72.0 as `lab` and `labholdout` ([lab suite](../lab/README.md)); its model runs come next.

`tests/support.test.ts` ("laboratory units, opposites and names") fails on all three of its tests before the change and passes after. Adopted as a [defect fix](#rule-for-prompt-and-guard-changes): sentence support runs after the model's final answer, so the model runs the clause asks for would repeat their recorded actions.

**Limits:**
- A word check cannot read word order, so two species, genes or groups swapped within a sentence that names both still pass ("in rats but not mice" for "in mice but not rats").
- Species written out in full are not checked: without italics, "Rattus norvegicus" cannot be told from two ordinary words.
- Greek letters as names only count when attached to the name ("TNF-alpha", "IL-1beta"); a lone "alpha" or "beta" is too often a word ("a beta release"). "µ" is the micro prefix, so "µ-opioid receptor" is not checked.
- "M" after a number is molar, so "3 M users" is read as 3 molar; it changes a label only when a quote gives the same number another unit.
- Opposites are single English words, so "loss of function" written as three words is not read as a pair. Like every opposite, a right answer that paraphrases one side with the other's word ("blocked activation" for "inhibited") is marked, which asks the reader to check: the cheaper mistake.
- Gene symbols that differ in a digit (BRCA1, BRCA2) and point mutations (R175H, R273H) were already caught by the number check; symbols that differ only in letters (KRAS and HRAS) are left to the share of shared words.

### Tables, table notes, abbreviations and snippets (0.73.0)

Four changes from the [CS suite's first runs](../cs/README.md#four-changes-from-the-first-runs-0730): long tables split between rows, with their label, caption and column names repeated in each later piece; a note after a part that cites a table held in another part; a result kept for a passage that uses only an abbreviation the query spells out; and search snippets that end at a whole word. On this suite's documents they change only snippets, in 7 parts, and no `bench:retrieval` figure; their runs are recorded with the CS suite's. Measured on both models, `field` is unchanged on 4B (80 of 89) and loses `f82` on 2B (69 to 68), from a snippet's last words; research, unanswerable, pdf and holdout are unchanged on both. The abbreviation's place was taken out in 0.77.0 ([decisions](../cs/README.md#the-other-suites-and-the-rules-decisions-0770)).

### A backed name with a plain suffix (0.74.0, defect fix)

The laboratory names check of 0.71.0 marked a right answer in the lab suite's first 2B run. Asked whether PPARαBATKO mice differed in body weight, 2B answered, rightly, that "PPARα deletion did not alter body weight gain in HFD-induced obese mice, meaning the body weight of PPARαBATKO mice was similar to that of control mice", and quoted Figure 2's legend: "BAT specific deletion of PPARα does not alter glucose tolerance or body weight gain in HFD-induced obese mice." The rule marked the sentence because `PPARαBATKO`, a Greek-letter name, is not in that quote, which names only the gene, `PPARα`; the mouse line is the paper's own, three paragraphs away ([lab suite](../lab/README.md#the-0710-laboratory-checks-fired-once-in-86-answers-and-that-once-was-a-false-positive)).

Since 0.74.0, a distinguishing name is also backed when it adds a **plain suffix** to a name the quotes, titles or question give (`plainSuffix` in `src/agent/support.ts`): the suffix must be letters and digits only, and must not begin with a Greek letter's name. Both names are compared in `nameKey`'s form, where a Greek letter reads as its name and a sign is kept.

| The quotes say | The answer says | Before | After |
| --- | --- | --- | --- |
| PPARα | PPARα**BATKO** | not backed | **backed** |
| TNF | TNF-**β** | not backed | not backed |
| ER | ER**β** | not backed | not backed |
| CD45 | CD45**+** | not backed | not backed |
| Tlr4−/− | Tlr4**+/+** | not backed | not backed |
| TNF-α | TNF-β | not backed | not backed |

The four cases the rule exists for keep their marks because there the suffix **is** the distinguishing character: "beta" is a Greek letter's name, and "+" and "+/+" are signs, none of which a plain suffix may be.

**This narrows the rule, and the narrowing has a cost.** A suffix can change what a name refers to: a gene and the mouse line named after it are not the same thing, and a quote may speak only of the gene. The sentence must still share most of its words with the quotes, so the other checks still apply, but a sentence that attributes a gene's result to the line would now pass the names check. The fuller fix is to look for the name in the documents the model read, as `inSourceSupport` looks for sentences; that needs the read documents in `sentenceSupport`, and its own measurement.

**Effect on recorded runs: one sentence.** `bench:rescore`, run on each report on its own, re-scores 7,321 answers and gives the same line as `main` for every one: no label, no task result and no count of judged sentences changes. Recomputing the sentence marks of the lab suite's two runs with and without the change, the only difference is 2B's `l07`, which goes from 0 of 2 sentences backed to 1 of 2. Its first sentence stays marked, as it should: "PPARαBATKO mice differed from control mice in body weight" is what the paper denies.

`tests/support.test.ts` ("a backed name with a plain suffix") fails before the change and passes after. Adopted as a [defect fix](#rule-for-prompt-and-guard-changes): sentence support runs after the model's final answer, so the model runs the clause asks for would repeat their recorded actions.

### Physics: siunitx quantities, physics units and opposites (0.90.0, defect fix)

An audit from a physicist's point of view ran the LaTeX converter (`src/documents/latex.ts`) on a REVTeX paper and the sentence check (`src/agent/support.ts`) on sentences from physics papers. It found two defects of the kinds the engineering (0.67.0) and laboratory (0.71.0) audits found in their fields.

**The converter lost every unit written with siunitx.** It read a command it did not know as its argument's text, so `\SI{1.5}{\milli\electronvolt}` was "1.5" and the abstract "a gap of \SI{1.5}{\milli\electronvolt} … at \SI{300}{\milli\kelvin} in a field of \SI{9}{\tesla}" was "a gap of 1.5 … at 300 in a field of 9". The model could not quote a unit the text did not have, and the sentence check had none to compare. Many condensed-matter, AMO and applied-physics papers write quantities with siunitx, and particle-physics papers with hepunits (`125\,\GeV`, `139\,\invfb`); the converted text still passed `readableLatex`, so the PDF was not read instead. Now (`src/documents/siunitx.ts`):

| The source says | Read before | Read now |
| --- | --- | --- |
| `\SI{1.5}{\milli\electronvolt}`, `\qty{12.5}{\pico\second}` | 1.5, 12.5 | 1.5 meV, 12.5 ps |
| `\num{1.2e-3}~\si{\per\second}` | 1.2e-3 | 1.2 × 10⁻³ s⁻¹ |
| `\qty{0.52 +- 0.01}{\volt}`, `\num{3.2(4)}` | as written, in math | (0.52 ± 0.01) V, 3.2(4) |
| `\SI{73}{\kilo\metre\per\second\per\mega\parsec}` | 73 | 73 km s⁻¹ Mpc⁻¹ (km/s/Mpc with `per-mode=symbol`) |
| `\SIrange{10}{20}{\kelvin}`, `\numlist{1;2;3}`, `\ang{1;2;3}` | 10 20, 1;2;3, 1;2;3 | 10 K to 20 K, 1, 2 and 3, 1°2′3″ |
| `\DeclareSIUnit\gauss{G}` … `\SI{50}{\gauss}` | 50 | 50 G |
| `139\,\invfb` (hepunits) | 139 | 139 fb⁻¹ |

Quantities are read after the paper's own macros are expanded, so a macro that writes one (`\newcommand{\Hc}{\SI{50}{\gauss}}`) reads too, and a paper's own `\GeV` wins over hepunits'. A unit command the converter does not know is written as its name, never dropped. The physics package's `\qty{\frac{a}{b}}`, whose argument is not a number, is left as before.

**The unit check knew no physics units.** With a real quote, these wrong sentences were marked backed:

| The quote says | The answer says | Before | After |
| --- | --- | --- | --- |
| 2.5 **TeV**; 1.5 **meV** | 2.5 **GeV**; 1.5 **MeV** | backed | **not backed** |
| 20 **mK**; 9 **T**; 30 **fs** | 20 **K**; 9 **mT**; 30 **ps** | backed | **not backed** |
| 139 **fb⁻¹**; 16 **Mpc**; 3.9 **Å** | 139 **pb⁻¹**; 16 **kpc**; 3.9 **nm** | backed | **not backed** |
| 2 **Gyr**; 4 × 10⁶ **M☉**; 12 **mJy**; 2 **mSv** | 2 **Myr**; 4 × 10⁶ **M**; 12 **Jy**; 2 **Sv** | backed | **not backed** |
| 125.10 ± 0.14 **GeV** | 125.10 **MeV** | backed | **not backed** |
| an **upper** limit; masses **excluded** | a **lower** limit; masses **allowed** | backed | **not backed** |
| **attractive**; **antiferromagnetic**; **redshifted**; **first-order**; **retrograde** | **repulsive**; **ferromagnetic**; **blueshifted**; **second-order**; **prograde** | backed | **not backed** |
| CD8 T cells | CD8 T cells (quote: CD8**+** T cells) | backed | backed |

What changed:
- **Physics units** (`ENGINEERING_UNITS`, read in their case): energies (μeV, meV, TeV, PeV, EeV), temperatures (mK, μK, nK), magnetic fields (T, mT, μT, nT, Oe, kOe), lengths (fm, picometres, Å, pc, kpc, Mpc, Gpc, ly, au), times (ps, fs, attoseconds, kyr, Myr, Gyr), cross sections and luminosities (barns, nb, μb, pb, fb), angles (rad, mrad, μrad), mHz, PHz, solar masses (M☉, M⊙, Msun), flux densities (Jy, mJy, μJy), Torr, mTorr, and radiation (Gy, mGy, Sv, mSv, μSv, Bq, kBq, MBq, GBq, Ci, mCi, μCi). "T" is a tesla after a number; a T cell names its number the same way in a quote and an answer, so it is backed as before. Left out as also common words or other units: "G" (gauss), "pm" (the time of day), "as", "mb" (megabytes), "ab".
- **Uncertainties** (`measures`): a value with its uncertainty takes the unit after both, so "125.10 ± 0.14 GeV" and "(0.52 ± 0.01) meV" give their values in GeV and meV. Before, the value counted as given with no unit, which backs any unit.
- **Opposites** (`OPPOSITES`): upper/lower (lower is also higher's opposite), excluded/allowed, attractive/repulsive, ferromagnetic/antiferromagnetic, paramagnetic/diamagnetic, redshift/blueshift, endothermic/exothermic, clockwise/counterclockwise, convex/concave, boson/fermion, n-type/p-type, electron-doped/hole-doped, underdoped/overdoped, longitudinal/transverse, first-order/second-order, spin-up/spin-down, prograde/retrograde, oblate/prolate, timelike/spacelike, overdamped/underdamped, overestimate/underestimate, heavier/lighter, hotter/colder, brighter/fainter. Hyphenated words are written joined ("firstorder"), as `normalizeForMatch` leaves them; the earlier lists' hyphenated forms ("wild-type") never matched, though their joined twins did.

**Effect on recorded runs: none.** `bench:rescore`, run on each report on its own, re-scores 9,492 answers in 138 reports, 4,344 of them labelled **Quotes found** (27 files it cannot read: M0 benchmarks, the slice report, and the rereview, cross-check, completeness, citation, paging and Europe PMC side reports, which fail the same way before and after). No label and no count of backed or judged sentences changed, so the change costs no right answer its label on these suites. They have no physics text, so they cannot show what it gains either; a physics suite would.

`tests/support.test.ts` ("physics units and opposites") fails on three of its four tests before the change and passes after (the fourth, T cells, guards against a false alarm); `tests/siunitx.test.ts` is new. Adopted as a [defect fix](#rule-for-prompt-and-guard-changes): the sentence check runs after the model's final answer, and the LaTeX converter changes only papers that use siunitx or hepunits, which no suite reads.

**Limits:** compound units are still compared by their first part, so "73 km/s/Mpc" and "73 km/s/kpc" are one unit; the siunitx output follows its default options (no digit grouping is applied, so "12345" stays one number; `per-mode` is the only option read); a concise uncertainty "1.50(5)" is not read as "1.50 ± 0.05", so a right answer written that way is marked; the number check does not read LaTeX, so a quote of `$1.2\times10^{-3}$` does not back "1.2 × 10⁻³"; and no physics suite exists to show how often any of this happens in answers.

### Physics suite, PDF exponents, LaTeX macros and math in quotes (0.91.0)

The 0.90.0 limits named what a physics suite would show. `eval/physics/` is that suite ([its README](../physics/README.md)): six made-up documents (three LaTeX papers read through the converter, a two-column PDF, a commissioning report and a table) and 36 questions, ten held out. Its first runs, with Qwen3.5-4B, found four defects, and re-scoring found a fifth. All are fixed:

| Where | Before | Now |
| --- | --- | --- |
| A PDF's raised exponent (`pdf-layout.ts`) | "2.0 × 105 atoms", "cm−3", "87Rb" | "2.0 × 10⁵ atoms", "cm⁻³", "⁸⁷Rb" |
| A paper's `\ensuremath` macro outside math (`latex.ts`) | `\sqs` "s = 13 TeV", `\Zpsi` "Z'_" | "√s = 13 TeV", "Z′_ψ" |
| A REVTeX title, set after `\begin{document}` | read twice | read once |
| A quote of kept LaTeX math written another way (`evidence.ts`) | `σB` for `$\sigma B$`, `\text{c}` for `\mathrm{c}`, `\text` sent as a tab: not found | found |
| A number from the digits of a name (`support.ts`) | "4 nm" backed as 5 − 1, from "CsKa3Sb5" and "S1" | not backed |

And recommendation 3 of the audit, in the number check (`support.ts`):

| The quote says | The answer says | Before | After |
| --- | --- | --- | --- |
| `$1.2\times10^{-3}$` | 1.2 × 10⁻³ | not backed | backed |
| `$\Delta = 0.75(3)$ meV` | 0.75 MeV | backed (no unit read) | **not backed** |
| 1.50(5) meV | 1.50 ± 0.05 meV; 1.50 ± 0.07 meV | not backed; not backed | backed; **not backed** |
| `$m = 2.10^{+0.12}_{-0.09}$ TeV` | 2.10 GeV | backed | **not backed** |
| 5.9 standard deviations | 5.9σ; 5.9 GeV | not backed; backed | backed; **not backed** |

What changed:
- **Superscripts in PDFs:** a piece of digits or signs set at least a quarter of a line higher, in smaller type, is written with superscript characters, as is one set before what it belongs to (a mass number). Quotes typed the old way ("10−6") still verify, as NFKC folds superscripts. The engineering paper's "2.5 × 10−6 A" now reads "2.5 × 10⁻⁶ A".
- **`\ensuremath`:** outside math, its argument is read as math.ts reads math; inside kept math, the command is dropped.
- **LaTeX math in the number check:** a quote with `$` or a backslash is read through math.ts first (`src/documents/math.ts`, moved from the app so the agent can use it). A concise uncertainty "1.50(5)" is written out as "1.50 ± 0.05" (digits right before the parentheses only, so "Eq. (3)" and "Fig. 1(b)" are left alone); an asymmetric one takes the unit after it; "σ", "sigma" and "standard deviations" are one unit, and "5.9σ" is a quantity, not a name.
- **Quotes of LaTeX math:** a quote that fails is compared again with the math of both sides read out, and in the quote, a tab, backspace or form feed before a letter is read as the command whose backslash the JSON reply lost. A space after a Greek letter is dropped on both sides.
- **Names' digits:** a digit written right after a letter ("Ka3", "S1", "H2O") is still a number to find, but no longer one to add or subtract to back a "by how much".
- **Facts in their case:** a task may give `casedFacts`, compared in their case (`scoring.ts`), so a suite can tell "meV" from "MeV".

**Effect on recorded runs: none.** `bench:rescore`, run on each report on its own, re-scores 9,492 answers in 138 reports, 4,344 of them labelled **Quotes found** (the files 0.90.0 lists still cannot be read). No label and no count of backed or judged sentences changed, so neither the quote check's second reading nor the number check's LaTeX, concise uncertainties, σ and name digits cost a right answer its label on these suites. The physics reports are new in this version and are not part of that count.

**Effect on the physics suite:** before, 20 of 26 open and 10 of 10 held-out tasks; after, 19 and 10 as run, and 23 and 10 re-scored with the quote and name-digit fixes. No labelled answer is wrong in any of them ([results](../physics/README.md#results)).

Tests: `tests/pdf-layout.test.ts` ("superscripts in PDF text"), `tests/latex.test.ts` ("particle-physics macros and REVTeX titles", "quotes of LaTeX math written another way"), `tests/support.test.ts` ("numbers in LaTeX, concise and asymmetric uncertainties, and significances"), `tests/math.test.ts` and `tests/field.test.ts` ("physics suite", "facts scored in their case"). Each new test of the checks fails before its change. Adopted as a [defect fix](#rule-for-prompt-and-guard-changes): the quote and sentence checks run after the model's final answer, and the converter changes only text the suites' documents did not have (raised PDF digits, `\ensuremath` outside math, a REVTeX title).

**Limits:** search does not read math, so a question about the "upper critical field" misses a table whose column is headed `$H_\mathrm{c2}(0)$`, and a value written only in math, like ph03's ratio, is hard for the model to find. A superscript is found by its height and size, so a PDF that sets exponents at the baseline in small type, or raises whole words, reads as before. Compound units are still compared by their first part. The suite is one author's, with made-up documents and one run of one model.

### INSPIRE-HEP as an open source; NASA ADS can't be (0.92.0)

A physicist's review of Kovrune's sources (after 0.91.0) found the field's own databases missing: particle physicists search INSPIRE-HEP and astronomers NASA ADS, whose citation graphs are curated and far more complete than OpenAlex's, and which hold conference contributions and collaboration notes that never reach arXiv. Both were checked from the app's origin before anything was written:

| | INSPIRE-HEP | NASA ADS |
| --- | --- | --- |
| A web page may call it | yes: `Access-Control-Allow-Origin: *`, preflight with `Authorization` allowed | **no**: it answers cross-origin requests only from `https://ui.adsabs.harvard.edu`; for the app's origin, localhost and `null` it sends no `Access-Control-Allow-Origin` |
| Key | none | a free token, sent in `Authorization` |
| Limit | 15 requests per 5 seconds per address | 5,000 a day per token |

So ADS would need a server to relay requests, which Kovrune, local-first, does not have; only INSPIRE is added (`src/sources/inspire.ts`, the **INSPIRE-HEP** box).

**Searching.** INSPIRE's search needs every word of a query, reads "a …" as an author search, "t …" as a title search, "and"/"or"/"not" as operators and ":", "/", quotes and brackets as syntax, and its plain search reads full texts and references too. Measured on a dozen physicist's queries before writing the source, some of them:

| Query | INSPIRE's own relevance order | Plain search, most cited first | Kovrune's search |
| --- | --- | --- | --- |
| observation of a new boson higgs 125 GeV | discovery papers not in the first 25 | ATLAS's discovery first | CMS's paper on the new boson first |
| muon g-2 | not tried | Planck 2018 results first | "The Muon g-2" first |
| W boson mass CDF | not tried | a two-Higgs-doublet review first | CDF's 2022 measurement first |
| a search for dark photons | not tried | nothing ("a" read as an author search) | LHCb's dark-photon search first |
| Planck 2018 results cosmological parameters | Planck not in the first 25 | Planck's parameters paper first | Planck's parameters paper first |

Kovrune's search keeps a query's content words (letters, digits and inner ".+-", so "g-2" and "fb-1" stay; "a", operators and question words go), asks for records with all of them in the **title**, most cited first, and fills the five results with records that have them in the title, abstract or author list. A search that finds nothing is tried again without plain numbers ("0.20", not "GW170817"), then with the first three words. Results leave out the author lists: a collaboration's paper lists thousands of names (ATLAS's Higgs discovery: 2,932). A record is read through the search with the fields it needs, since the record's own URL ignores the field list: 110 kB against 1.1 MB for that paper.

**Reading.** A record reads as its title, authors (or "ATLAS Collaboration (2,932 authors)"), journal reference ("Phys.Lett.B 716 (2012) 1-29"), DOI, arXiv number, report numbers, INSPIRE TeX key, citations with and without self-citations, linked references, and abstract (the arXiv one first; a publisher's JATS XML and MathML titles are read as text). With **arXiv** ticked, a record on arXiv is read in full from there, under its INSPIRE ID with INSPIRE's details first, as OpenAlex works are. **Export papers as BibTeX** keys it by its TeX key (`@article{ATLAS:2012yve, …}`) and cites a large collaboration by its name.

**Citations.** "citing inspire:1124337: dark matter" and "references of inspire:1124337: Higgs" use INSPIRE's `refersto:` and `citedby:` searches; the paper can be named by its record, arXiv ID, DOI or title, and INSPIRE's own forms are read. Within a reference list, titles are not searched first: there are few records, and a question about them names an author as often as a topic ("Higgs" finds his 1964 papers, whose titles do not name him); a topic that matches none lists the references most cited first. As for OpenAlex, the model is told it can follow citations only when the user ticks **Let the model follow citations through INSPIRE (experimental)**, and a read record's note then names INSPIRE's forms.

**Effect, live.** `npm run bench:inspire` (`eval/inspire-model.ts`) asks eight questions about real papers with no documents: five values from an abstract, a journal reference, and two papers in a reference list. Qwen3.5-4B (Q4_K_M, constrained, 4,096-token context, llama.cpp `fae9ac5` built portably) answered each once with OpenAlex and arXiv, and once with INSPIRE-HEP and arXiv; both were told they can follow citations. An answer passes when it is found, its quotes verified, and it gives the facts.

| Question | OpenAlex + arXiv | INSPIRE + arXiv |
| --- | --- | --- |
| i1 ATLAS Higgs discovery: journal and volume | pass | pass |
| i2 CDF W mass (Science, not on arXiv) | pass | pass |
| i3 Muon g-2 at 0.20 ppm: a_μ | not found | not found |
| i4 LHCb pentaquarks: the two masses | not found (the masses in its answer) | right, quote not verified → **pass** re-scored |
| i5 Daya Bay: sin²2θ₁₃ | wrong (0.024, sin²θ₁₃), unverified | right, quote not verified → **pass** re-scored |
| i6 CMS 2012: local significance | wrong (2.8σ), unverified | pass |
| i7 A 1964 Higgs paper cited by the ATLAS discovery | pass | pass |
| i8 Gell-Mann's 1964 paper cited by LHCb's pentaquarks | not found | pass |
| **Passed** | **3 of 8** | **5 of 8; 7 of 8 re-scored** |

INSPIRE's runs were faster too where both passed (i1 164 s against 369 s, i2 299 s against 910 s). One run of each, on one day: the databases change daily, and a single task can go either way on another run.

The first INSPIRE run passed 3 of 8 and found two defects, both fixed before the run above:

1. **A paper named by its arXiv ID was not found.** Asked about the references of "the ATLAS Higgs boson discovery paper (arXiv:1207.7214)", the model searched INSPIRE for "ATLAS Higgs boson discovery paper arXiv:1207.7214" and "arXiv:1507.03414"; split into words, the IDs matched nothing, so it never read the record or saw how to follow its references. A plain query naming an arXiv ID or DOI now looks that record up and lists it first (`namedPaper`). With it, i7 and i8 pass.
2. **Quotes of LaTeX without its markup failed.** i4 quoted LHCb's caption "the P_c(4450)^+ state" where the source has `$P_c(4450)^+$`, whose math reading ("P_c(4450)⁺") no longer matches; i5 quoted Daya Bay's "\nsin^22\theta_{13}=0.092…" for `\sin^22\theta_{13}=0.092…`, a backslash its JSON turned into a line break. Both are the paper's words. A quote that fails both earlier comparisons is compared once more with "$" and "\" removed on both sides (`src/agent/evidence.ts`). This check runs after the answer, so re-scoring gives its effect: i4 and i5 pass, from the quotes the run recorded and the same arXiv texts read again. Re-scoring every recorded report changes no label: 9,492 answers in 138 reports, 4,344 of them labelled, and the 72 answers of the two 0.91.0 physics reports, against main's code.

Still failing: i3. INSPIRE's first result was the paper, and the model read it, then its arXiv source again, from its first part (with the abstract) to parts 29 to 34, and answered that the value is not given. The abstract writes it in math, `$a_\mu\text{(FNAL)} = 116\,592\,055(24) \times 10^{-11}$`, which the model did not take for the number asked.

Reports: `eval/results/inspire-0.92-qwen3.5-4b-q4km.json` (the OpenAlex outcomes come from the first run's log, which a time limit stopped before it wrote its report).

`tests/inspire.test.ts` is new (queries, papers named by ID, records, searches, citations, full texts, the citation note and the app's settings), with a BibTeX test in `tests/answers.test.ts`, INSPIRE's host in `tests/csp.test.ts`, and the quote comparison without markup in `tests/latex.test.ts` ("quotes of LaTeX without its markup"), which fails before the change. That comparison is adopted as a [defect fix](#rule-for-prompt-and-guard-changes).

**Limits:** INSPIRE covers high-energy physics and neighbouring fields; condensed matter, optics and most of astronomy are thinly covered, so OpenAlex and arXiv stay the sources for those. Most-cited-first ranks landmark papers above the newest, so a question about recent work should say so in its words. A record without an arXiv version (CDF's W mass in Science) is read as its abstract only. ADS remains out of reach for a web page.

### Chemistry: mhchem formulas, chemistry units, opposites and names (0.93.0, defect fix)

An audit from a chemistry researcher's point of view ran the LaTeX converter (`src/documents/latex.ts`) on formulas written with mhchem and chemformula, and the sentence check (`src/agent/support.ts`) on 51 wrong sentences from synthesis, catalysis, electrochemistry, spectroscopy and materials papers, each with a real quote and each with one fact changed. It found defects of the kinds the engineering (0.67.0), laboratory (0.71.0) and physics (0.90.0) audits found in their fields, and one in the converter that every field shares.

**The converter read \ce as a cedilla.** Its rule for letter accents (`\c{c}` is "ç", `\v{s}` "š") matched any command starting with `c`, `v`, `u` or `H` followed by a letter, so it took the command's second letter for the accented one:

| The source says | Read before | Read now |
| --- | --- | --- |
| `\ce{CO2}`, `\ch{H2SO4}` | eCO2, hH2SO4 | CO₂, H₂SO₄ |
| `\ce{[Ru(bpy)3]^2+}`, `\ce{Fe^{3+}}`, `\ce{HCOO-}` | e[Ru(bpy)3]^2+, eFe^3+, eHCOO- | [Ru(bpy)₃]²⁺, Fe³⁺, HCOO⁻ |
| `\ce{N2 + 3H2 <=> 2NH3}` | eN2 + 3H2 <=> 2NH3 | N₂ + 3H₂ ⇌ 2NH₃ |
| `\ce{Fe^{II}}`, `\ce{CuSO4*5H2O}`, `\ce{^{13}C}` | eFe^II, eCuSO4*5H2O, e^13C | Fe(II), CuSO₄·5H₂O, ¹³C |
| `\pu{-92 kJ/mol}`, `\pu{25 kJ.mol-1}` | -92 kJ/mol, 25 kJ.mol-1 (as written) | −92 kJ/mol, 25 kJ mol⁻¹ |
| `\chemfig{C(-[2]H)}` | hemfigC(-[2]H) | (left out: a drawn structure has no text) |
| `\vec v`, `\verb` (outside math) | ěc v, ěrb | v, verb |

A letter accent is now a command of its own (`\c` not followed by a letter), and `src/documents/mhchem.ts` reads `\ce`, `\cee`, `\cf`, `\ch` and `\pu` as the PDF prints them, after the paper's macros, as siunitx is read: counts as subscripts, a coefficient kept as it is, a charge as a superscript (after `^` or at the end of a formula, a monatomic ion's digits as its charge, "Fe3+" as "Fe³⁺"), an oxidation state in roman numerals in brackets ("Fe(II)", as papers also write it), isotopes, hydrates, arrows with their conditions, and a lone `^` or `v` as a gas or a precipitate. Every arXiv paper written with mhchem lost its formulas, so the model could not quote "CO₂" and the sentence check had none to compare.

**The sentence check knew little chemistry.** With a real quote, 38 of the 51 wrong sentences were marked backed; 50 are marked now, and every right twin of each stays backed:

| The quote says | The answer says | Before | After |
| --- | --- | --- | --- |
| 12 **ppm**; 500 **ppm**; 1.0 **mmol** | 12 **ppb**; 500 **%**; 1.0 **mol** | backed | **not backed** |
| 2 **mol%**; 5 **equiv** | 2 **wt%**; 5 **mol%** | backed | **not backed** |
| δ 6.25 **ppm**, J = 15.8 **Hz** | δ 6.25 **Hz**, J = 15.8 **ppm** | backed | **not backed** |
| 92% **ee** and 85% **yield** | 92% **yield** and 85% **ee** | backed | **not backed** |
| **−**1.25 V vs SCE (a reduction potential) | **+**1.25 V vs SCE | backed ("reduction" read as a fall) | **not backed** |
| **oxidized** to the aldehyde; the **reductant**; the **nucleophile**; the **kinetic** product | **reduced** to the aldehyde; the **oxidant**; the **electrophile**; the **thermodynamic** product | backed | **not backed** |
| **acidic** conditions; **hydrophobic**; **exergonic**; electron-**donating**; **downfield**; **equatorial**; **insoluble**; **amorphous**; **promotes** | **basic**; **hydrophilic**; **endergonic**; electron-**withdrawing**; **upfield**; **axial**; **soluble**; **crystalline**; **suppresses** | backed | **not backed** |
| **(R)**-ibuprofen; the **(E)**-alkene; the **cis** isomer; the **endo** adduct; the **para** position; **meta**-substituted; **L**-alanine | **(S)**; **(Z)**; **trans**; **exo**; **ortho**; **para**-substituted; **D**-alanine | backed | **not backed** |
| **Pd**/C; **CO₂**; **Ni(0)**; **Cs₂**CO₃ | **Pt**/C; **CO**; **Ni(II)**; **K₂**CO₃ | backed | **not backed** |
| in **water**; **THF**; the **methyl** ester; in **CDCl₃** | in **DMSO**; **DMF**; the **ethyl** ester; in **DMSO-d₆** | backed | **not backed** |
| palladium on carbon; iron(III); tetrahydrofuran; Ni(II) | Pd/C; Fe(III); THF; Ni | backed | backed |

What changed:
- **Chemistry units** (`UNITS`): ppm, ppb and ppt, mol, equiv (or eq, equivalents), and mol%, wt%, vol% and at% (`numberText` writes "2 mol%" as "2 molpct", so it is a unit apart from "%"). A **percentage keeps what it is of** when the word after it, or the word before it with "of", "was", "=" or ":", says (`percentOf`): ee, de, er, yield, conversion, selectivity, Faradaic efficiency, purity. A percentage whose kind one side leaves unsaid is the same unit as one whose kind it says, so "an enantioselectivity of 92%" is backed by "92% ee". Digits right after a letter or a bracket belong to a formula or a name, and no longer count as a bare number in the unit comparison: the "2" of "2 mol% Pd(OAc)2" let "2 wt%" pass, as if the quote gave 2 with no unit.
- **A reduction potential is not a fall** (`saysFall`): in a text about potentials, voltammetry or a reference electrode ("vs SCE", "vs Fc/Fc⁺"), "reduction" names a reaction, so a sentence saying it does not give the size of a fall without its sign.
- **Chemistry opposites** (`OPPOSITES`), 27 pairs: oxidant/reductant, nucleophile/electrophile, hydrophobic/hydrophilic, anodic/cathodic, exergonic/endergonic, soluble/insoluble, miscible/immiscible, stable/unstable, electron-donating/withdrawing, donor/acceptor, upfield/downfield, shielded/deshielded, amorphous/crystalline, concerted/stepwise, intra/intermolecular, homogeneous/heterogeneous, polar/nonpolar, aromatic/antiaromatic, protonated/deprotonated, reversible/irreversible, axial/equatorial, racemic/enantiopure, chiral/achiral, aerobic/anaerobic, hydrogenation/dehydrogenation, anhydrous/hydrated, promote/suppress. Those whose words are also ordinary ones are read from the words that say them (`src/agent/chemistry.ts`): oxidation against reduction only where "reduced" names a reaction ("reduced to the alcohol", "reductive", "reduction potential", not "reduced mortality" or "reduced to 5%"), acid against base only as "acidic", "alkaline", "basic conditions" or "acid-catalysed", and kinetic against thermodynamic only as a product, control, isomer or enolate.
- **Descriptors in exclusive sets** (`chemistry.ts`), read as opposites are: a sentence that says one is not backed by quotes that say only another of its set, and one that states two of a set is not judged. The sets: CIP descriptors in brackets before a hyphen or a word for an isomer ("(R)-", "(1R,2S)-", "the (S) enantiomer"), E and Z, optical rotation, D and L, cis and trans, syn and anti (as words, so "anti-inflammatory" is none), endo and exo, ortho, meta and para (and o-, m-, p-, but not "meta-analysis" or "p-value").
- **Formulas, metals, solvents and substituents** (`chemistry.ts`), compared with the quotes, cited titles and question as names are:
  - a word is read as a formula when it parses as element symbols and the groups organic chemists write as symbols (Me, Et, Ph, OAc, and ligands such as bpy and dba inside brackets), with counts, an oxidation state or a charge: "CO2", "Pd(OAc)2", "[Ru(bpy)3]2+", "Fe(III)", "Ni(0)". It is compared in one form, so "Fe(III)", "Fe³⁺" and "iron(III)" are one. A formula is not backed when the quotes give another with the same elements in the same order and not it ("CO" against "CO₂", "Ni(II)" against "Ni(0)"); one element alone ("Ni") claims no state and is backed by any;
  - a metal, by symbol or name ("Pd", "palladium", "Cu-catalysed"), must be one the quotes name, when they name one: "Pt/C" is not backed by "Pd/C", nor "Cs₂CO₃" by "K₂CO₃";
  - solvents by their names, abbreviations and formulas (THF and tetrahydrofuran, DCM and CH₂Cl₂, CDCl₃ and DMSO-d₆ apart from chloroform and DMSO, 28 in all), and substituents (methyl, ethyl, isopropyl, tert-butyl, phenyl, benzyl and others): each the sentence names must be one the quotes name, when they name one of the kind.
  - Words that are not formulas are not read as them: acronyms in capitals ("UK", "PBS", "CO" alone) are compared only with formulas, never as metals; a lone roman numeral ("phase II") is no formula; symbols that are also words, surnames or groups ("In", "As", "Li", "Ac", "Ar") are not read alone; a name before "et al." ("Ni et al.") is an author; and "lead", "tin", "gold" and "mercury" are not read as metals by name, since they are ordinary words as often.

**Effect on recorded runs: none.** `bench:rescore`, run on each report on its own (the 39 side reports it cannot read fail the same way on `main`), re-scores 9,564 answers in 140 reports, 4,388 of them labelled **Quotes found**, and gives the same line for every one as on `main` at 0.92.0: no label, no count of backed or judged sentences, and no task's pass changed. A first version did change one: the field suite's right answer "puddled iron (fer puddlé)" lost its label in eight reports, because the cited document's title, "Tour Eiffel (Wikipedia, lead section)", named lead. Metals named by ordinary words were taken out before this measurement. The suites have no chemistry paper, so they cannot show what the checks gain either; a chemistry suite would (recommendation 3 of the audit).

`tests/support.test.ts` ("chemistry units, opposites and names") fails on five of its nine tests before the change and passes after; the other four guard against false alarms (oxidation words that are not a reaction, panels and prefixes that are not descriptors, one name written another way, and surnames, acronyms and ordinary words), and pass before and after. `tests/mhchem.test.ts` is new; its three tests of the converter fail before. Adopted as a [defect fix](#rule-for-prompt-and-guard-changes): the sentence check runs after the model's final answer, and the converter changes only papers that use mhchem, chemformula or a command the accent rule took for an accent.

**Limits:**
- The digits of a formula are numbers to the number check, as the digits of "CD45" are: an answer writing "H₂O" for a quote's "water", or "Fe³⁺" for "Fe(III)", is marked for its "2" or "3". Turning that off would let a wrong digit in a formula pass where the quote writes it too.
- A word check cannot read word order: "(R) inverts to (S)" for "(S) inverts to (R)" passes, as both are stated, and so do two solvents or metals swapped within a sentence that names both.
- A "not" the answer drops is not checked, as before (f02, f09): "increased the yield" is backed by "did not change the yield".
- Formulas are read from their words, not their structure: "C2H6O" is ethanol or dimethyl ether alike; names (IUPAC, trivial, trade) are compared as words, so "2,4-dinitrophenol" against "2,6-dinitrophenol" is caught by its numbers (read as 2.4 and 2.6), and "propan-2-ol" against "isopropanol" is not one name.
- Only the solvents and substituents listed are known, and only metals are compared by element: a non-metal swapped in a name ("chloro" for "bromo") is left to the share of shared words.
- Structures drawn with `\chemfig` and in images, and structures given as SMILES or InChI, are not read.

### Mathematics: theorem-like statements, numbered as amsthm numbers them (0.94.0, defect fix)

An audit from a mathematician's point of view ([`docs/math-audit.md`](../../docs/math-audit.md)) ran the LaTeX converter (`src/documents/latex.ts`) on the sources of 48 recent arXiv mathematics papers, six each from math.AG, AP, CO, DG, GT, NT, PR and RT. It found two defects in how it read theorems, lemmas and the other statements a paper numbers (M1 and M2), and the 0.94.0 converter fixes both.

**Statements under the paper's own names lost their heading.** The converter wrote a heading for ten fixed environment names (`theorem`, `lemma`, …, `claim`) and dropped `\newtheorem`. Most papers declare their own: `\newtheorem{thm}{Theorem}[section]`, `\newtheorem{conj}[thm]{Conjecture}`. In 37 of the 48 papers, 507 statements read as plain paragraphs, among them 23 conjectures, which then read as facts. arXiv 2611.24215 states a conjecture that read "For χ = 1 (the trivial character), there is an isomorphism …".

**No statement was numbered, and a reference to one gave its section's number.** A `\label` in a statement fell through to the section around it, so `Lemma~\ref{lem:key}` read "Lemma 3" for the PDF's "Lemma 3.2", and `\cref{thm:main}` read "Section 2". In arXiv 2611.23874, "we prove Theorem 1.2 … we prove Theorem 1.4" read "we prove Theorem 1 … we prove Theorem 1".

| The source says | Read before | Read now |
| --- | --- | --- |
| `\newtheorem{lem}[thm]{Lemma}` … `\begin{lem}[Key Lemma]\label{lem:key}` in Section 3 | (no heading) | Lemma 3.2 (Key Lemma). |
| `\newtheorem{conj}[thm]{Conjecture}` … `\begin{conj}` | (no heading) | Conjecture 1.4. |
| `\begin{proof}[Proof of Theorem~\ref{thm:main}]` | Proof (Proof of Theorem 1). | Proof of Theorem 1.1. |
| `By \cref{lem:density} and Lemma~\ref{lem:key}` | By Section 3 and Lemma 3 | By Lemma 3.1 and Lemma 3.2 |
| `\newaliascnt{lem}{thm}\newtheorem{lem}[lem]{Lemma}` (aliascnt, for cleveref) | (no heading) | lemmas numbered with theorems |
| `\declaretheorem[sibling=theorem]{lemma}`, `[numbered=no]` (thmtools) | Lemma. | Lemma 3.3., Remark. |
| `\declaretheorem{main}` with `\renewcommand{\themain}{\Alph{main}}` | (no heading) | Theorem A. |
| `\numberwithin{equation}{section}`, `\eqref{eq:count}` | (2) | (2.1) |
| `\begin{equation}\tag{H2}\label{H2}`, `\eqref{H2}` | … (3), and (3) | … (H2), and (H2) |
| `\begin{appendix}\section{…}` (the appendix package) | ## 4 …, Lemma 4 | ## A …, Lemma A.1 |
| `\section{Proof of \texorpdfstring{\cref{thm:main}}{Theorem 1.1}}` | Proof of Section 3Theorem 1.1 | Proof of Theorem 1.1 |
| an `amsbook` with `\numberwithin{thm}{section}` | (no heading), "Theorem 4" | Theorem 4.4.19, chapter, section, number |

What changed (`statementSetup`, `numberStatements`):
- **Declarations are read before they are dropped**, from the paper and its style files, in order: `\newtheorem{env}{Name}[within]`, `\newtheorem{env}[shared]{Name}`, `\newtheorem*`, llncs's `\spnewtheorem` in the same forms, thmtools's `\declaretheorem` (`name`, `numberwithin`, `sibling`, `numbered=no`), aliascnt's `\newaliascnt`, and `\numberwithin` for statements and equations. A counter's `\the…` macro, when it is only counters and text (`\Alph{main}`, a fixed "A"), says how it prints.
- **One pass numbers statements and equations in document order**, with the sections, as amsthm and LaTeX do: a counter declared `[section]` restarts at each section, a shared counter runs on across the environments that share it, equations included, a starred section does not count, the appendix letters sections (chapters in a book), and a book's sections print with their chapter. A `\tag` is an equation's number without stepping the counter.
- **A statement reads "Theorem 2.3 (Title).", a proof given a title reads as its title ("Proof of Theorem 2.3."), and a reference to a statement gives its number, with its printed name for `\cref` and `\autoref`.** A standard name no declaration covers, from the document class, keeps its heading unnumbered as before, and `conjecture`, `problem`, `question`, `hypothesis`, `notation`, `fact` and `observation` join the standard names.
- Two fixes found on the way: `\begin{appendix}`, `appendices` and `subappendices` are read as `\appendix`, and `\texorpdfstring{TeX}{bookmark}` keeps its TeX only.

**Measured against the PDFs.** For each of the 48 papers, every statement heading and every reference to a statement ("by Lemma 3.2") the converted text writes was looked for, with its number, in the paper's own PDF as pdf.js reads it:

| | Before | After |
| --- | --- | --- |
| Statement headings written | 1,165 | 1,671 |
| …with a number that the PDF has | 0 | 1,514 of 1,518 |
| Conjectures with their heading | 0 | 18, in 12 papers |
| References to statements whose number the PDF has | 2,171 of 3,239 (67%) | 3,385 of 3,403 (99.5%) |
| Time to convert the 48 sources | 1.43 s | 1.53 s |

The four headings still wrong are in one paper that declares an environment named `algorithm`, which the converter takes for a float, so its counter misses a step. The 18 references still missing have several causes, none common: that paper's three references to its Theorem 4.13, citation notes naming another paper's statement ("[10, Remark 3.2]"), which the check counts though they are not references, and a few references printed with another name than the PDF gives them.

**Effect on recorded runs: none.** No committed document declares a theorem-like statement, tags an equation, numbers equations within sections or sets an appendix environment: the three physics papers, the only LaTeX in any suite before this one, convert to exactly the same text. So no recorded answer can change, and none was re-scored. The effect on answers is measured by the new mathematics suite ([eval/math](../math/README.md)), which needs the fix: 10 of its 31 answerable questions name a numbered statement of one of its LaTeX papers or ask for one's number, and 3 more ask whether a statement there is proved.

`tests/latex.test.ts` ("theorem-like statements, numbered as amsthm numbers them") fails on all seven of its tests before the change and passes after.

**Limits:**
- Statements built from other environments (`\newenvironment{mythm}{\begin{thm}}{\end{thm}}`), thmtools's `restatable`, numbers set by hand (`\setcounter`), and a counter's `\the…` macro that does more than print counters, keep the default number, which may differ from the PDF's.
- An environment named like a float (`algorithm`, `figure`) is read as the float.
- A section's own heading in a book is still numbered without its chapter ("## 2 B" for the PDF's "1.2 B"), as before; statements in it print the chapter.
- Labels inside a statement's list items get the statement's number, not the item's.

### Quotes of math in any common form (0.95.0, defect fix)

The mathematics suite's first runs ([eval/math](../math/README.md#results)) failed six right answers on the quote check (ma02, ma03, ma04, ma05, ma07, ma15), the audit's M4 ([`docs/math-audit.md`](../../docs/math-audit.md)). The converter keeps a paper's inline math as LaTeX, and the model quoted it in another form, seldom inside dollar signs, mixing LaTeX it copied with ASCII and Unicode it typed:

| The source says | The model quoted | Before | After |
| --- | --- | --- | --- |
| `Let $p \geq 7$ be a prime. Every Teller set $A \subseteq \mathbb{Z}/p\mathbb{Z}$ …` | Let p >= 7 be a prime. Every Teller set A \subseteq \mathbb{Z}/p\mathbb{Z} … | not found | found |
| `$|A \cap (A + r)| \geq |A|^2/(2p)$` | \|A ∩ (A + r)\| ≥ \|A\|^2/(2p) | not found | found |
| `V \geq 0 \quad \text{and} \quad V \in L^{d/(2s)}(\mathbb{R}^d), (H1)` | V >= 0 and V in L^{d/(2s)}(R^d), (H1) | not found | found |
| `\|V\|_{L^{d/(2s)}} < \frac{1}{8}. (H2)` | ‖V‖_{L^{d/(2s)}} < 1/8. (H2) | not found | found |
| `… answer.` (blank line) `Question 1. Is the sequence $\tau(\mathbb{F}_5^n)^{1/n}$ …` | … answer.\\n\\nQuestion 1. Is the sequence τ(ℱ_5^n)^{1/n} … | not found | found |
| `Let $p \geq 7$ be a prime` | Let p >= 5 / p > 7 / p ≤ 7 be a prime | not found | not found |
| `$|A \cap (A + r)|`, `$\Re(s) > 1$`, `\frac{1}{8}` | \|A ∪ (A + r)\|, Im(s) > 1, Re(s) ≥ 1, 1/4 | not found | not found |

The 0.91.0 and 0.92.0 comparisons did not reach these: the first reads math only inside dollar signs, and only when the quote has LaTeX or a Greek letter; the second drops "$" and "\\" but keeps the commands' names, so "geq" is not "≥".

**What changed.** `mathMatchKey` (`src/documents/math.ts`) writes a text so that the common forms of a formula are one, and the quote check (`src/agent/evidence.ts`) tries it last, on both the quote and the source, when either has math in it (LaTeX, a script mark, ">=", or a Unicode math symbol, arrow or script). In it:
- LaTeX commands are read as their symbols wherever they are, in or out of "$" (`\geq` is "≥", `\cap` "∩"), a wrapper as its argument (`\mathbb{Z}` is "Z", `\operatorname{Re}` "Re"), `\frac{a}{b}` as "a/b" and `\sqrt{x}` as "√x";
- "$", braces, "^" and "_" are dropped, and NFKC then makes "²" "2" and "ℤ" "Z", so `$|A|^2$`, "|A|^2" and "|A|²" are one;
- ASCII relations are their symbols (">=" is "≥", "->" "→"), "∈" reads as the word "in", "ℜ" and "ℑ" as "Re" and "Im", and the variant Greek letters (ϕ, ϵ, ϑ) as the usual ones;
- spaces around relations, operators, brackets and punctuation are ignored, so "p/4 + 3" is "p/4+3";
- a line break written out as "\\n" by the model's JSON is a break, not a command `\nQuestion`.

Every number, relation, operator and letter is kept, so a quote with other math still fails. What the key loses: "x^2" and "x_2" are one, as are "x2"; a set's braces; and spacing. A quote that differs only in those is found.

**Effect on recorded runs.** `bench:rescore`, run on each report on its own with the code of `main` and of this change, re-scores 9,632 answers in 142 reports (the other 39 files are side reports it cannot read, the same on both), 4,402 of them labelled **Quotes found** before and 4,411 after:
- **No label is lost, and no answer stops passing.**
- **Mathematics suite** (the 0.94.0 run on the 0.94.0 converter): six answers pass that failed (ma02, ma03, ma04, ma05, ma07, and held-out mah09); four of them gain **Quotes found**, all right. Two answers the scorer counts wrong gain it too: ma15, which gives assumption (H1)'s content, "V ≥ 0 and V ∈ L^{d/(2s)}", without naming it, and is right in substance; and held-out mah01, which is asked for the bound in Z/pZ × F₅ⁿ and quotes the bound in F₅ⁿ word for word, a real error. Re-scoring does not ask the model's own check again, which the app asks once a quote verifies. A model run of the suite on this change asked it: the model gave the same 24 open answers as at 0.94.0, the suite went from 11/24 and 5/10 to 16/24 and 6/10, and the model's check passed mah01, so held-out false reassurance on this suite rises from 0 of 4 to 1 of 5 ([suite](../math/README.md#quotes-of-math-in-any-common-form-0950)). The answer is off the question, which no quote check can see, but it is a rise, so adopting the change is the project owner's decision under the [rule for label changes](#rule-for-prompt-and-guard-changes). The 0.94.0 base run, recorded on the old converter's text, gains the same kinds of labels (ma05, held-out mah08, right; held-out mah01, wrong).
- **Everywhere else, one task changes:** field f11 on Qwen3.5-2B, in 19 reports, now passes. Its quote of the design document, "… re-planned for the actual team (issue #36). ### M0 — Benchmark gate (2–3 weeks)", is real, and failed because the source has a line break inside the Markdown link "[issue\\n#36](…)", which the normalizer's link rule does not span; with spaces dropped around brackets, it does. The answer, "2–3 weeks", is right; it is too short to take the label, and does not.

`tests/latex.test.ts` ("quotes of math in any common form") fails on its first two tests before the change and passes after; the third guards wrong quotes, which fail both before and after.

**Limits:**
- Most right mathematical answers whose quote verifies still do not take **Quotes found**: the sentence check finds few of their words in the quote, because the answer restates the question ("the smallness condition … on the potential V") around a formula the quote gives alone. That is the share of words the label rule asks for, not the reading of math, and is left as it is.
- Commands the key does not know keep their names, so a quote writing `\Hom` as "Hom" matches, but one writing a paper's own macro by its meaning does not.

### The question's formula, quoted "no" answers, and formulas, quantifiers and status (0.96.0)

Three changes from the mathematics suite's 0.95.0 run ([eval/math](../math/README.md#results)) and the audit ([`docs/math-audit.md`](../../docs/math-audit.md), M3).

**1. An answer about another formula than the question's is not labelled** (`formulaOffQuestion` in `src/agent/mathematics.ts`, `offQuestion` in `support.ts`). Held-out mah01 asks for the bound on Teller sets in Z/pZ × F₅ⁿ. The answer gives Theorem 1.2's bound in F₅ⁿ, quoted word for word; the model's check said yes and the cross-check agreed, so 0.95.0 labelled it **Quotes found**. Now, when a question names a formula that relates or combines things ("Z/pZ × F₅ⁿ", "s ≤ 1/2", "k = 3"), the answer or a verified quote must have it, compared as math (0.95.0's `mathMatchKey`, so "$\mathbb{Z}/p\mathbb{Z} \times \mathbb{F}_5^n$" counts). Otherwise the label is **Quotes found, answer not confirmed**, naming the formula, and the model's check is not asked. A formula naming one object ("F₅ⁿ") sets the scene and is not required: held-out mah08 asks whose bound "for Teller sets in F₅ⁿ" the paper improves, and its right answer's quote does not repeat it. Greek letters, underscores and slashes between longer words do not make a formula ("PPARα", "Q4_K_M", "CRISPR/Cas9"). Of the 420 questions in the suites, 21 name a formula (mathematics, physics and one CS question); 9 relate things, eight of them mathematics and cs04's "(α=0.1)".

The completeness check (`completeness.ts`) asks the model the same, but it is limited to Qwen3.5-2B: on Qwen3.5-4B's recorded answers it took the label from 23 right answers to catch 1 wrong one. This check is code, needs no model call, and can be re-scored.

**2. A "not found" answer that comes with quotes is asked about once** (`src/tools/research.ts`). The system prompt says a not-found answer gives no evidence, yet the model reported "not found" with the quote that answers the question when the answer is "no", "not proved" or "not known": ma01 ("No, the paper does not prove that …; it conjectures it"), ma11 and ma20 ("I(8) is not known; a search ruled out every N < 60"), in every math run. Across the recorded runs, 60 answers came this way: 23 to answerable questions and 37 right refusals. So the model is asked, not overruled: "If the passages you quoted answer the question, also when the answer is "no", "not proved" or "not known", set "found" to true and keep the quotes. If they do not answer it, keep "found" false and give no evidence."

**3. Formulas, quantifiers and status the quotes state otherwise** (`mathBacked` in `mathematics.ts`), as the physics and chemistry opposites are read:
- a formula no quote has, when a quote has one of the same shape, with relations, set operations, real and imaginary parts, extremes and numbers each standing for their kind: "φ(n) ≥ φ(m)" is not backed by "φ(n) ≤ φ(m)", "Re(s) ≥ 1" by "Re(s) > 1", "Im(s) > 1" by "Re(s) > 1", nor "O(n^{1/2} log n)" by "O(n^{3/2} log n)". Relations in words ("at least", "less than") are read as symbols first;
- "every" or "for all" when the quotes say only "there exists", and the reverse;
- "proves" when the quotes say only "conjectured", "open", "not known" or "no proof", and the reverse. A proof denied ("we have no proof") is not a proof.

Of the audit's nine wrong sentences, five are now marked (the changed bound, as before, and the flipped inequality, the changed exponent, strict for non-strict, Im for Re), against one; the right paraphrase stays backed. Still passed: a dropped hypothesis; a conjecture called proved when the quote leaves out its "Conjecture" heading; "O(n³ log n)" for "O(n^{3/2} log n)", another shape whose "3" the quote has; and a quantifier swapped where the quote states both "there exists" and "every".

**Effect on recorded runs.** `bench:rescore`, each report on its own, with the code of `main` and of this change: 9,666 answers in 143 reports. **The only change is mah01, which loses its wrong label in the three reports that had it.** No right answer loses its label, and no recorded sentence is marked by the formula, quantifier or status rules. A first version also took the label from two right answers, mah08 (a question formula naming only the setting) and ma07 (a quote's "we have no proof" read as "proved"); both were fixed before these figures.

**Model runs** (Qwen3.5-4B, the suite's setup):
- **The nine tasks** whose recorded 4B answers were "not found" with quotes (five unanswerable, four answerable, three of those held out), on `main` and on this change: the same tasks pass on both, and every refusal stays a refusal. The question was asked once, in held-out h03, where the model kept "not found" and dropped its quote. In the other tasks the model did not answer "not found" with quotes this time. Reports: `eval/results/quoted-notfound-0.95-base-qwen3.5-4b-q4km.json`, `quoted-notfound-0.96-qwen3.5-4b-q4km.json`.
- **The mathematics suite:** 19/24 and 6/10, from 16/24 and 6/10 at 0.95.0. ma01, ma11 and ma20 pass: in each the question was asked, and the model reported its quoted "no" or "not known" as found. Labelled and wrong: 1 of 10 open (ma15, right in substance, which names (H1) only by its content) and **0 of 4 held out**, against 1 of 5 at 0.95.0: mah01 is no longer labelled. Report: `eval/results/math-0.96-qwen3.5-4b-q4km.json`, re-scored with the final code (the run started before the two fixes above, which change only labels).

`tests/support.test.ts` ("mathematics: the question's formula, formulas, quantifiers and status") and `tests/guards.test.ts` ("a not-found answer with quotes") fail before the change and pass after.

**Limits:**
- Change 2 is a prompt the model reads only in that case, so it costs one model call there, and was measured on 34 + 9 tasks, not on every suite. The 37 recorded right refusals with quotes did not recur on these runs except once, so how often a refusal turns into an answer is not measured beyond that.
- Change 1 looks only for formulas, so an answer about another *thing* named in words ("the second bound" for "the first") is still left to the model's checks.
- The status rule needs the words in the quote or the title: a quote of a conjecture without its heading says nothing of its status.

### arXiv subjects, and proofs across parts (0.97.0)

The audit's M5 and M7 ([`docs/math-audit.md`](../../docs/math-audit.md)).

**zbMATH Open can't be offered (M5).** It is the natural source for mathematics: records with MSC codes and reviews, linked to arXiv. Its API (`api.zbmath.org`) answers searches, but sends no `Access-Control-Allow-Origin` header on any endpoint, for any origin tried (Kovrune's own, `null`, `localhost`), and answers a preflight with 405. A web page can't read it, so, as NASA ADS (0.92.0), it is not a source.

**arXiv subjects instead** (`src/sources/arxiv.ts`, `SourcePrefs.arxivSubjects`). DataCite's arXiv records carry each paper's arXiv categories ("Combinatorics (math.CO)") and, for many, the MSC codes the authors gave ("11B75, 20K01"), which zbMATH would have given most. Two changes:
- **A setting limits arXiv searches to archives or categories** the user names under arXiv, **Subjects**: "math", "math.CO, math.NT", "hep-th". DataCite matches a category or a hyphenated archive as a phrase (`subjects.subject:"math.CO"`, `"hep-ex"`), in any case, and a bare archive by its codes' prefix (`subjects.subject:*math.*`), since the phrase "math" also matches "Mathematical Physics (math-ph)" and a wildcard with a hyphen matches nothing (each form checked live). A paper cross-listed in a named subject counts. Empty, the default, searches all of arXiv as before, with the same query.
- **Each result shows its categories and MSC codes** before its abstract: "[math.NT, math.CO; MSC 11B30, 15A06] Let A be …", so the model and the user see a paper's field, which a title often does not say.

Live, Kovrune's arXiv search for "spectral gap" gave two quant-ph papers first; limited to "math", its five results are all mathematics (math.LO, math.SP, math.GR, math.MG, math.OA). "random walk on graphs" gave two cond-mat.stat-mech papers among five; limited to "math", none. A setting is the user's choice, not the model's, so no prompt changes and no benchmark run is affected: no suite reads arXiv live.

**Proofs across parts (M7)** (`src/documents/chunk.ts`, `latex.ts`, the read tools). A long paper is read a part of about 1,800 characters at a time, and a proof runs over several parts, so a model reading the middle of one could not tell which result it proved, and a statement at the end of one part was read without its proof, which began the next.
- **A statement moves on with the start of its proof**, as a heading moves on with what it introduces (0.57.0): when a part would end on "Lemma 3.2. …", with its displayed equations, and the next paragraph is "Proof. …", the statement starts the next part, if it fits there.
- **A proof ends with "∎"**, which the LaTeX converter now writes at `\end{proof}`, where amsthm prints its box, so where a proof ends is known. PDFs print the box as "∎", "□" or "■", read the same way.
- **A part that starts inside a proof says whose**: "[This part continues the proof of Theorem 1.1, which begins in teller-sets#3.]", before its text, as tables and figures say where they are cited. A proof titled only "Proof" proves the statement before it. A proof is taken to end at its box, or at the next statement or heading.

On the audit's 48 arXiv mathematics papers, at the app's part size: statements cut off from the proof that follows them, 139 before and 17 after (those that do not fit in one part with it); parts starting with a proof, 191 and 75; and 1,001 of 3,278 parts start inside a proof and now say whose (a sample of six, each checked, all inside one). In 43 of the 48 papers, the converted text has as many "∎" as proofs; the other five differ by one to five, from proofs written outside the proof environment or environments nested in one.

**Effect on recorded runs: none.** Of the 1,617 parts of every suite's library, only the parts of the mathematics suite's two LaTeX papers change, and they changed where they break, not what the documents say beyond the box. Re-scoring the four mathematics reports gives the same labels on `main` and on this change, since a quote is checked against its whole document, and search finds every cited document and answering passage for the suite's 31 answerable tasks, as before. No suite has a proof long enough to be read across parts, so what the notes gain on answers is not measured; a suite question that needs one would be.

`tests/documents.test.ts` ("statements and proofs across parts") and `tests/arxiv.test.ts` ("arXiv subjects") fail before the change and pass after.

**Limits:**
- A proof environment of the paper's own (`\begin{pf}`), or a proof written as a paragraph starting "Proof." without the environment, has no box, so it is taken to run to the next statement or heading.
- A part that starts inside a proof says whose; one that holds the end of a proof whose start is in another part says nothing more.
- The subjects setting limits the arXiv source only: OpenAlex and INSPIRE searches, which read papers from arXiv, are not limited by it.

### Chemistry suite and chemical names in search (0.98.0)

Recommendations 3 and 4 of the chemistry researcher's audit (0.93.0, above). **A chemistry suite**, `chem` (40 questions) and `chemholdout` (12), over eight CC BY 4.0 papers from Europe PMC: two nickel-catalysed couplings, an enantioselective propargylation, two photoredox papers and a photocatalyst study, a copper CO₂ electrocatalyst, iron porphyrins and a computational frustrated Lewis pair. The questions ask for units (mol% and equiv, ppm and Hz, ns and µs, a potential and its reference electrode), one entry of a screening table, names a character apart, stereochemistry, directions, negatives and aliases ([chemistry suite](../chem/README.md)).

**Chemical names in search** (`src/tools/chemical-names.ts`): a built-in list of 161 solvents, bases, acids, reagents, catalysts, small molecules, techniques and metals, each with its spellings. A query naming one also searches the others, on the query side only, as the gene-name forms of 0.87.0. Before it, 13 of 30 spellings a chemist might type found their paper among the first three results ("dichloromethane" for CH2Cl2, "Hünig's base", "tricyclohexylphosphine" for PCy3); with it, 30 of 30, though the list was written with these in view. `bench:retrieval` is unchanged on every other suite, the chemistry suite gains one complete task (45 to 46 of 49), and `bench:replay` finds no task of the protected suites that would make a different request; With Qwen3.5-4B the suite scores 33/40 and 12/12 held out, with 2B 22/40 and 10/12. On the tasks whose requests differ, the list gains 2 and loses none on 4B and gains 1 and loses 2 on 2B: no measurable effect on answers either way, so its case rests on search ([results](../chem/README.md#results-with-models)).

### PubChem and ChemRxiv, chemistry files, and locants (0.99.0)

Recommendations 5 and 6 of the chemistry researcher's audit (0.93.0, above), the last two.

**PubChem** (`src/sources/pubchem.ts`), a source a user ticks. A search is a compound's name, synonym, CAS number or InChIKey. A question in words is read for the name it holds: "boiling point of tetrahydrofuran" is tried as written, then as "tetrahydrofuran". A name PubChem does not know is tried through PubChem's autocomplete. Each hit shows the compound's formula, weight and IUPAC name. Reading a compound gives:
- its computed properties and identifiers (IUPAC name, formula, weights, XLogP3, InChI, InChIKey, SMILES), said to be computed by PubChem;
- its CAS numbers, picked from its synonyms by their check digit;
- other names;
- its descriptions, each with its source;
- its measured properties from PUG View's "Experimental Properties", up to six values each, each with the database it came from ("66 °C (Hazardous Substances Data Bank (HSDB))").

A part PubChem does not give is left out, and the text says so. The search tool's usage line tells the model to query one compound's name, CAS number or InChIKey, not a question; it is shown only when PubChem is ticked.

**ChemRxiv through Crossref** (`src/sources/chemrxiv.ts`). ChemRxiv registers its DOIs (prefix 10.26434) with Crossref, so the DataCite source never finds them. A search uses Crossref's `prefix:10.26434,type:posted-content` filter and keeps the first of each title, since every version of a preprint has a DOI of its own. A DOI in the query is looked up directly. A preprint is read as its title, authors, year, DOI and abstract (Crossref's JATS, as text), with its journal version's DOI when Crossref records one. Its full text, on chemrxiv.org, is not read. A reference gives "ChemRxiv" as the venue.

**Checked against the live services** (a follow-up, 2026-11-20). When the sources were written, this container's network refused both hosts. They were checked once it could reach them:
- **Both let a web page call them**: PubChem's PUG REST and Crossref's REST API answer with `Access-Control-Allow-Origin: *`.
- **PubChem works as written.** Searches by name ("sodium borohydride"), CAS number ("109-99-9"), formula-like name ("Pd(OAc)2" finds palladium(II) acetate), the name in a question, and a name with a locant ("2,4-dichlorophenoxyacetic acid") each found the compound. The properties request with `SMILES` is accepted, and synonyms, descriptions and PUG View's experimental properties have the fields the code reads (THF reads as 9,146 characters, with six boiling points and their sources).
- **Two PubChem fixes.** PubChem's autocomplete suggested "Carcainium" for "unobtainium", so a suggestion is now used only when it is at most one edit in five characters from what was typed (`closeSpelling`). Other databases' identifiers listed among the synonyms ("DTXSID80893977", "CHEBI:50985", "EC 241-004-4", "87L0B9CPPA") are left out of a compound's other names (`isDatabaseId`).
- **One ChemRxiv fix.** Crossref refused every search (HTTP 400): it cannot select `subtype`, one of the fields the search named. It is no longer asked for. Searches then return ChemRxiv preprints with their abstracts. Crossref's `is-preprint-of` relation has the form the code reads; 33,427 ChemRxiv preprints carry one. ChemRxiv's DOIs come in three forms ("chemrxiv-2025-x7nv1", "chemrxiv.15009496/v1", "chemrxiv.14393762.v1"), all of which the code takes.

The tests (`tests/pubchem.test.ts`, `tests/chemrxiv.test.ts`) answer from records in these forms, cut down. A run with a model on either source is still to be done.

**Chemistry files** (`src/documents/chemfiles.ts`). Three kinds of file are now read when added:
- **CIF:** each item as "cell length a: 3.7155(4)", and each loop as a table whose rows are labelled with their columns, as spreadsheets are. Unknown values ("?" and ".") are left out, and a loop is read up to 2,000 rows.
- **Molfiles (V2000 and V3000) and SD files:** each structure's name, its formula and molecular weight, the atoms and bonds drawn, and its data items. The formula and weight are worked out from the atoms, with the hydrogens each atom's usual valence leaves (charges and radicals counted), and the text says they were worked out. Checked on ethanol, benzene with aromatic bonds, DMSO (sulfur at valence 4), pyridinium and acetate.
- **JCAMP-DX:** a spectrum's header lines with their meaning ("Observe frequency (MHz): 400.13"), its number of points and range, and its peak table, `(XY..XY)`, `(XYW..XYW)` or `(XYM..XYM)`. The points themselves are not read.

**Locants** (`numbers` in `src/agent/support.ts`). The positions in a chemical name were read as numbers: "2,4" in "2,4-D" as 2.4, "1,3,5" in "1,3,5-triazine" as 135, "1,10" in "1,10-phenanthroline" as 1.10. So a quote naming 2,4-D backed "2.4 mg", and one naming 1,3,5-triazine backed "135 °C". A list of positions of one or two digits, with optional primes, followed by a hyphen and a letter or bracket, is now kept whole as "2,4-". Only the same positions match it, so "2,6-dinitrophenol" is still not backed by "2,4-dinitrophenol". "1,5-fold", "1,000-fold", "at 1,5 mol%" and "compounds 2,4 and 6" are still numbers. Positions with a letter ("4a,8a-") are not read this way: the text the check reads has already lost the hyphen after a letter.

**Effect on recorded runs: none.**
- `bench:rescore`, each report on its own, with the code of `main` and of this change, gives the same label for every one of 9,928 answers in 154 reports.
- `bench:retrieval` is identical on every suite.
- No benchmark task uses the new sources or file kinds, and the prompts change only when PubChem is ticked.

`tests/support.test.ts` ("locants in chemical names") fails on `main` and passes with the change. `tests/chemfiles.test.ts` covers the three readers and the file picker's new kinds.

**Limits:**
- No model has been run on PubChem or ChemRxiv yet.
- PubChem's safety and hazard data (GHS) are not read.
- A spectrum without a peak table can't answer where a band or peak is.
- Hydrogens counted from usual valences can be wrong for metals, hypervalent atoms written without their charges, and radicals the file does not mark.
- A CIF's long loops are cut at 2,000 rows.

### More formulas as text, hypotheses and bound quantifiers, and proofs found by search (0.100.0)

The audit's last open items ([`docs/math-audit.md`](../../docs/math-audit.md)): M8, what was left of M3, and measuring what M7's proof notes gain.

**More of a paper's math read as text (M8)** (`readableFormula` in `src/documents/math.ts`). The answer view and the quote check read a formula with a command they did not know as raw LaTeX. Now also read:
- every letter of `\mathbb`, `\mathbbm`, `\mathds` and `\mathfrak` (𝔸ⁿ, 𝔽_q, 𝔤𝔩ₙ, 𝟙), not only the number sets;
- operators a paper declares (`\Irr`, `\Hom`, `\GL`, `\Gal`, `\End`: a command of a capital and one to six more letters) and `\tr`, `\ord`, `\rank` as upright names: "Irr (G)", "Hom (V, W)";
- relations and arrows (`\leqslant`, `\hookrightarrow`, `\twoheadrightarrow`, `\rtimes`, `\nmid`, `\asymp`), `\pmod{p}` as " (mod p)", `\binom{n}{k}` as "C(n, k)", the accents `\breve`, `\check`, `\acute`, `\grave`, `\mathring`, `\underline`;
- spacing and invisible commands dropped with their argument (`\hspace{…}`, `\phantom{…}`, `\label{…}`).

On the audit's 48 arXiv papers, inline formulas shown as raw LaTeX go from **5,838 to 1,165 of 62,667** (9.3% to 1.9%). Most of the rest use a paper's own macros (`\wt`, `\ol`, `\mf`), which a paper defines with `\newcommand` in ways a reader would have to expand.

**What M3 still let through** (`mathBacked` in `src/agent/mathematics.ts`, `sentenceSupport` in `support.ts`). Of the audit's nine wrong sentences, 0.96.0 marked five. Three more now:
- **A dropped hypothesis.** "φ(n) ≤ φ(m) holds for all n and m" against "If n ∣ m then φ(n) ≤ φ(m)": when a quote states a conclusion under a condition ("if", "whenever", "provided", "assuming", "suppose") and the sentence has the conclusion's formula but no condition word, the sentence is not backed. "If n ∣ m, then …" and "When n divides m, …" stay backed.
- **A quantifier swapped when the quote says both kinds.** "For every constant c > 0, every planar graph …" against "There exists a constant c > 0 such that every planar graph …": each quantifier is read with the word it binds ("every *constant*", "exists a *constant*"), so a noun bound one way in the quote and the other in the sentence is marked, whatever else the quote says.
- **A conjecture quoted without its heading.** A quote from inside "Conjecture 1.4. Every toy ring …" that leaves out "Conjecture 1.4" now counts as a conjecture: the sentence check reads the start of the paragraph the quote stands in, as the quote check found it, so "the paper proves that every toy ring …" is not backed, and a quote from inside "Theorem 2.1. …" backs "proves".

Eight of the nine are now caught. The one left is "O(n³ log n)" for "O(n^{3/2} log n)", whose "3" the quote has in another place. The right sentence for each stays backed.

**Effect on recorded answers: none.** `bench:rescore` with the code of `main` and of this change, each report on its own: 9,928 labels in 187 reports, all the same. No recorded sentence states a conclusion without its condition, swaps a bound quantifier, or quotes a conjecture without its heading, so the rules took no label, right or wrong. (Six early reports, from before the current report format, can't be re-scored, on either.)

**Measuring the proof notes (M7).** 0.97.0 notes, on a part that starts inside a proof, whose proof it is, but no suite needed it. A made-up paper is added to the mathematics suite, `eval/math/docs/vasquez-colourings.tex`: two theorems whose proofs both run in three steps over several parts, with a "Step 3" each and a different constant and lemma in each. The part with Theorem 4.1's Steps 2 and 3 does not name the theorem; only its note does. Three questions: ma25 (which constant Step 3 of Theorem 4.1's proof needs: 12, not Theorem 3.1's 37), ma26 (which lemma Step 3 of Theorem 3.1's proof uses: Lemma 2.3) and held-out mah11 (which lemma Step 2 of Theorem 4.1's proof uses: Lemma 2.2). Search alone finds the answering part for all three among its first three results.

Qwen3.5-4B, the suite's setup, on the three, with the notes off and on: **the same answers, 1 of 3 both times.** ma26 passes. For ma25 and mah11 the model read only the first result, which for "Theorem 4.1 Step 3" is the part with Theorem 3.1's Step 3 (it also has Theorem 4.1's statement), and answered 37, with **Quotes found** (a real quote, of the wrong proof), or that the documents do not say. With the notes on, the part it read said "[This part continues the proof of Theorem 3.1 …]" and the model answered 37 all the same. The note was shown only when a part was read, and the part that answers was second in the search results, with nothing in its snippet to say which proof it is in.

Two changes follow from this:
- **Search carries the note** (`DocumentIndex` in `src/tools/search.ts`): a part inside a proof is indexed by what the proof proves ("Theorem 4.1"), as titles are, and its snippet starts with its note. Only the mathematics library has such parts (two, both in the Vasquez paper), and `bench:retrieval` gives the same results on every suite. On a first run with it, cut short by a restart of the machine, the model still read the part with Theorem 3.1's Step 3 for ma25 and answered 37: the note in front of it did not stop it.
- **An answer about one proof whose quotes all stand in another's is not labelled** (`proofOffQuestion` in `src/agent/mathematics.ts`). The quote check now records, for each verified quote, the statement whose proof it stands in (`CheckedEvidence.proof`, from `proofAt` in `chunk.ts`, which reads a proof's start, box and the next statement as the notes do; for a quote of math in another form than the source's, from where its words before the first formula are). When a question asks about "the proof of Theorem 4.1" and every verified quote stands in another statement's proof, the answer is shown as **Quotes found, answer not confirmed**: "your question asks about the proof of Theorem 4.1, and the quotes stand in the proof of Theorem 3.1. The answer may come from the same step of another proof". A quote outside any proof, as the statement itself, leaves the answer alone. Like 0.96.0's check of the question's formula, it is code, needs no model call, and can be re-scored.

**Effect on recorded answers.** Re-scoring the 187 reports with this change gives the same 9,928 labels as `main`: no recorded question asked about a proof except the mathematics suite's ma03, whose right answer quotes the proof it asks about and keeps its label. On this change's own runs, **ma25's 37 loses its wrong label** (in both); ma26's right answer keeps its label.

| Code | `math` | `mathholdout` | Labelled "Quotes found", wrong |
| --- | --- | --- | --- |
| 0.96.0 (24 and 10 tasks) | 19/24 | 6/10 | 1 of 10 open, 0 of 4 held out |
| 0.100.0, note on reading only, as run | 20/26 | 7/11 | 3 of 12 open, 0 of 5 held out |
| the same answers, re-scored with 0.100.0 | 20/26 | 7/11 | 2 of 11 open, 0 of 5 held out |
| **0.100.0** | **20/26** | **9/11** | 2 of 11 open, **0 of 5 held out** |

- **The three proof questions:** 1 of 3 with the notes off, 1 of 3 with the note on reading only, **2 of 3** with 0.100.0. Held-out mah11 passes: its search's snippets said which part continues which proof, and the model read the parts in turn, as far as Theorem 4.1's Step 2, and answered Lemma 2.2, the first time it read that part in any run. ma25 still answers 37 from Theorem 3.1's Step 3, but **is no longer labelled**: it is shown as an answer from another proof. One run each, so whether the snippet's note is what made the model read on is not shown; what the label does is code and holds on any run.
- **The other tasks** pass and fail as at 0.96.0, except held-out mah03, which passes, with the same answer as before and, this time, a quote that verifies: within the run's noise.
- **Labelled and wrong:** ma15 (assumption (H1) given by its content, not its name, as at 0.96.0) and ma18 ("3", the right number, which the scorer's phrasings "is 3", "= 3" do not match). Both are right in substance. **None held out.**

Still failing on the open set: ma06, ma15's fact, ma18's phrasing, ma22, ma23 (as at 0.96.0) and ma25.

Reports: `eval/results/math-0.100-nonote-qwen3.5-4b-q4km.json` (the three questions, notes off), `math-0.100-readnote-qwen3.5-4b-q4km.json` (the suite, note on reading only) and `math-0.100-qwen3.5-4b-q4km.json` (the suite, 0.100.0).

`tests/math.test.ts` ("more of a paper's math read"), `tests/support.test.ts` ("mathematics: hypotheses, bound quantifiers and a statement's heading") and `tests/documents.test.ts` ("finds a part inside a proof by what the proof proves") and `tests/support.test.ts` ("mathematics: a quote from another theorem's proof") fail before the change and pass after; `tests/field.test.ts` checks that the Vasquez paper's last part names its theorem only in its note.

**Limits:**
- The hypothesis rule needs a condition word in the quote and the conclusion's formula in the sentence. A hypothesis stated as a separate sentence ("Let n divide m. Then …") or a conclusion given in words is not read.
- A bound quantifier is read for a noun right after it ("every constant"); "for every c > 0" binds a symbol, and the rule falls back to 0.96.0's, which needs the quote to state one kind only.
- The proof check needs the question to say "proof of" a numbered or named statement, and the document to mark where proofs start ("Proof.", as the converter and most PDFs write it); a question about "the second step of the main argument" is left to the model's checks.
- A paper's own macros are still shown raw; expanding `\newcommand` is the converter's job and would need its definitions kept with the text.

### Social sciences: numbers without a leading zero, note markers, tables, and OpenAlex (0.101.0)

Recommendations 1–5 of the social-sciences audit ([`docs/social-sciences-audit.md`](../../docs/social-sciences-audit.md)): five fixes in code every field shares, each measured without a model.

**Numbers without a leading zero (S1)** (`numberText` in `src/agent/support.ts`). APA style writes p, r, α and standardized β without the zero, and the sentence check read ".34" as 34, with no sign. A point with no letter, digit, point or comma before it now gets a zero, keeping its sign: ".05" is 0.05 and "r = −.34" is −0.34; "v.2", "3.5" and "..." are left alone. Of the audit's seven cases, six now come out as they should: "r = .34" and "34%" are no longer backed by "r = −.34", and "p < 0.05", "d = 0.45" and "alpha of 0.82" are backed by ".05", ".45" and ".82" (and "d = .45" by "0.45"). The seventh, "p > .05" for "p < .05", is a direction, the audit's S2.

**Footnote and citation markers a quote leaves out (S3)** (`withoutNoteMarkers` in `src/agent/evidence.ts`). A quote not found as written is compared once more with the source's markers blanked: superscript digits after a word of three letters or more or after closing punctuation ("with¹", "weak,³", "sharply¹⁻³"); one to three digits right after a word's closing punctuation and before a space ("weak.12 Yet"), not after "Fig.", "pp.", "No." and other abbreviations that number something; and numbers in square brackets ("[14]", "[3, 5]"). Only the source's markers are blanked, one space per character, so the passage shown is the source's, markers included. The audit's four quotes are all found; a unit's power ("30 km" for "30 km²"), "R" for "R²", "Fig." for "Fig.3", a marker in the quote that the source lacks, and a number left out of running text ("rose by points" for "rose by 12 points") are still not.

**PDF footnotes read after the sentence they would cut (S3)** (`footnotesAt` and `pageTexts` in `src/documents/pdf-layout.ts`). A page's footnotes are its last lines in one size at most 85% of the line above them, from the first that starts as a note does ("1 …", "¹ …", "* …"; not "Note: …" or "*p < .05"). When the text above them ends mid-sentence, they are read after the paragraph that finishes the sentence on the next page. On the audit's PDF, "… higher turnout in local elections among homeowners but not among renters" is now found; it was not, with the footnotes read between its halves. The 8 PDFs in the benchmark (33 pages) read exactly as before.

**JATS tables (S4)** (`table` and `placedFloats` in `src/sources/jats.ts`), for papers read from Europe PMC:
- **Tables after the article** (`<floats-group>`, as MDPI places them) were left out. Each is now written after the paragraph that first cites it, and any no paragraph cites at the end, as the clinical suite's converter has always placed them (`eval/clinical/source/jats2md.py`). The audit's IJERPH survey paper ([PMC12562420](https://europepmc.org/article/PMC/PMC12562420)) has its four tables, from none, its logistic regression among them.
- **Merged cells** fill every column and row they cover, as the Word reader does (`documents/tables.ts`): a header cell spanning columns is written in each, a data cell once, and a cell spanning rows is repeated in each. In [PMC12753609](https://europepmc.org/article/PMC/PMC12753609)'s OLS tables, "Model D" now stands over its three columns, and each row of standard errors repeats its variable's name and has each error under its estimate, where every error stood one column left.
- **A data cell set all in bold** is written bold (`**0.499 (0.326, 0.763)**`): the IJERPH paper marks its significant estimates so, and says so only in the table's note.
- **A table without a label** gets no empty heading ("****").

The clinical suite's carrageenan paper, which `tests/europepmc.test.ts` converts from Europe PMC's XML, still gives its document byte for byte: it has no merged cells, no floats and no all-bold cells.

**OpenAlex (S5, S6)** (`src/sources/openalex.ts`, `createZenodoReader` in `src/sources/datacite.ts`):
- **Retractions.** OpenAlex's `is_retracted` is asked for: a retracted work shows "RETRACTED" in its search result, and its text starts with a warning, as Europe PMC's retracted papers do. Checked live: LaCour and Green's "When contact changes minds" (*Science*, 2014) now reads "Note: OpenAlex marks this work as retracted. …".
- **Fields.** The field limit offers Social Sciences, Psychology, Economics, Econometrics and Finance, Business, Management and Accounting, Decision Sciences, and Arts and Humanities, after the eleven it had. Checked live: "social trust and voter turnout" in Social Sciences finds three papers on trust and turnout first.
- **Zenodo copies.** With **DataCite** ticked, whose works are read from Zenodo already, an OpenAlex work with a copy on Zenodo is read from that copy's PDF, after arXiv and Europe PMC; a record's own link ("zenodo.org/records/…") is preferred to a DOI, which may name all its versions. A record without a PDF that can be read fails, so the work is read as its abstract, not as a bare record. Checked live on three Social Sciences works from OpenAlex, each with a Zenodo copy, that the right record is asked for; Zenodo itself could not be reached from this network, so reading its PDF is checked against a recorded reply, with the code the DataCite source already read Zenodo with.

**Effect on recorded answers: none.** `bench:rescore --labels` on every report with the code of `main` and of this change: 10,005 labels in 157 reports, all the same (the other 39 files are not benchmark reports, or are the six early reports that can't be re-scored, on either). No recorded answer wrote a number without its leading zero or quoted past a marker. `bench:retrieval` gives the same results on every suite. No suite reads OpenAlex or Europe PMC live, so no benchmark result changes.

`tests/social-sciences.test.ts` covers each fix: 15 of its 17 cases fail before the change and pass after; the other two check what must not change ("3.5", "v.2"; "km²", "Fig.3") and pass on both.

**Limits:**
- A footnote marker after a word of one or two letters ("in US¹") is not blanked, so a power stays a power ("km²", "R²").
- Footnotes are found only at the foot of a page, in a smaller size than the text above them, starting with a note's number or symbol. Endnotes, notes in the same size, and notes set beside the text are read where they stand. A moved footnote is shown as on the next page.
- Merged cells in PDFs are not read: a PDF's table has no cells, only text where it stands, and an empty cell still leaves no trace ("Homeowner 3.05***" doesn't say it is Model 2's).
- OSF Preprints, RePEc, EconStor and HAL were not checked as sources: this network blocked them.

### A part given a second time, and broad "how" questions (0.104.0)

From a preview user's two searches on build `1d92a47`. Both are about the same thing from different sides: an answer that is checked and wrong anyway.

**A part given a second time points at the other parts** (`repeatPartNote` in `src/tools/research.ts`). Asked "How does blood circulate?", the trace read Wikipedia's "Circulatory system (part 1 of 21)" twice. The agent's repeat guard compares the call, not what came back (`executed` in `src/agent/agent.ts`), so two calls that give the same part pass it: asking for the document gives the part that best matches the question, and asking for that part by its ID gives it again. The outline is shown at the first read only (`outlined` in `src/sources/session.ts`), so by the second read the model no longer has the one thing that would have moved it on, and the read cannot return anything new. A read that gives a part already given now adds the outline again, once per document. As `pagingNote` of 0.103.0 it only points: giving another part in place of the one asked for was measured before and cost a right answer ([`eval/cs/README.md`](../cs/README.md#reading-a-long-paper-part-after-part-measured-not-adopted)). Library documents are untouched — the branch is the open-source one, and a long library document is listed as parts for the model to choose from.

**Broad "how" questions, asked live** ([`eval/mechanism-model.ts`](../mechanism-model.ts), `npm run bench:mechanism`). The user's answer was four sentences from one Wikipedia lead saying what the circulatory system is, has and carries, every quote word for word and every sentence backed: "✓ Quotes found". The suites ask for facts an answer either gives or does not, so a definition offered in place of a mechanism is a kind of wrong answer they cannot show. Five questions now ask how something works, each with the steps a mechanism answer has to name; `stepsGiven` counts the groups the answer gives. The counts are weak on purpose — a step the paper the model found does not hold is not the model's fault — so they describe one day's answers, not whether a change is better. The user's own answer scores 1 of 3 (`tests/mechanism-questions.test.ts`).

**Grounding and responsiveness are separate axes, and come apart in both directions.** Qwen3.5-4B, Europe PMC and DataCite, cache off, greedy ([baseline](../results/mechanism-0.104-base-qwen3.5-4b-q4km.json)):

| | sentences backed | steps named | reads | documents / sources |
| --- | --- | --- | --- | --- |
| m1 blood circulation | 2 of 2 | 2 of 3 | 1 | 1 / 1 |
| m2 neuron signal | 0 of 4 | 3 of 3 | 4 | 3 / 2 |
| m3 insulin and glucose | 1 of 2 | 2 of 3 | 5 | 4 / 1 |
| m4 antibiotic resistance | 1 of 1 | 3 of 3 | 2 | 2 / 2 |
| m5 mRNA vaccine | 3 of 3 | 2 of 3 | 3 | 2 / 2 |

m2 names every step asked for — action potential, calcium influx, vesicle fusion, neurotransmitter into the cleft, receptors — with 0 of 4 sentences backed: answered from the model's own knowledge, every sentence marked, which is right. The user's circulation answer is the opposite corner, 2 of 2 backed and 1 of 3 steps. A label says whether the words came from a source, and nothing yet says whether the question was answered.

**The note changed nothing measured.** No question read a part twice on either model or either side (`repeatedParts` 0 throughout), so the note provably never showed: on Qwen3.5-4B four of the five runs took exactly the same actions as the baseline, and on Qwen3.5-2B three of five. The divergent ones split after 6, 5 and 2 identical actions, where the live searches had returned something else in the half-hour between the sides; 2B's m2 took the same six actions on both sides and only ended its answer differently ("a chemical signal (neurotransmitter) that …" against "… (neurotransmitter)."), with the same steps and the same count backed. Totals moved with those runs — 4B 12 to 13 steps of 15 and 7 of 12 sentences backed to 9 of 14, 2B 12 to 11 steps and 1 of 11 backed to 0 of 11 — and none of it is attributable to the change. It is adopted as a defect fix under [the rule](#rule-for-prompt-and-guard-changes) — a read that cannot return anything new, and an outline withheld exactly when the model has lost it — with `tests/repeat-part-note.test.ts` failing before and passing after, and no suite touching the path. The same happened to the paging note of 0.103.0; between them, the two cases the notes are for are easier to find in a user's trace than to make happen again.

**How much of what was searched was read.** Each run searches both sources before it may answer, and what it then opens is its own. On 4B, three of five runs read from both sources on each side; on 2B, **none of the ten did**. m3 on 4B opened four documents and all four from DataCite. Reads are as often parts of one document as documents: 2B's m2 read parts 1 and 2 of one Europe PMC paper and asked for the whole again in between, which the agent's repeat guard refused (the hint, not a part, so it counts as no part given twice).

Nothing is changed for this yet. The suites cannot show it either, because they read a local library with every document in it, and a question's documents are all there is; what a model does when it has searched five results from each of several sources and must choose is only visible live. The counts above are the first of it: the smaller the model, the narrower the reading, and a search whose results are never opened costs the answer nothing that the label can see.

**Limits:**
- **Not the user's sources.** Wikipedia, which the user's question read, is not reachable from the harness container, and OpenAlex had no requests left in the shared daily budget on the day these ran. The questions are biomedical, so Europe PMC answers them, and DataCite is there to make "how many of the sources searched were opened" a question with an answer. Wikipedia's leads are what the responsiveness case came from, and they are missing from it.
- **Live searches move.** Two runs of one question a little apart can read different documents, which is how the only divergent pair here diverged. A difference of one run is not a result.
- **The steps are one author's**, written from the questions, not from the papers the model finds, and counted as substrings. An answer can name a step in words the group does not hold.
### Social sciences: a suite, group comparisons and claim strength, transcripts, and every passage (0.105.0)

The social-sciences audit's open items ([`docs/social-sciences-audit.md`](../../docs/social-sciences-audit.md)): S8 first, since S2 needed it to be measured, then S2, S7, S9 and what was left of S5.

**S8: the social-science suite** ([`eval/socsci/`](../socsci/README.md)). Eight CC BY papers from Europe PMC, read with the app's own converter: two surveys with adjusted odds ratios by group, a panel regression with its standard errors in rows under its estimates, a field experiment's response rates, a Brexit realignment paper, a cash transfer evaluation, and three interview studies. Plus two made-up interview transcripts, one a WebVTT caption file. 34 open questions and 12 held out, on groups, directions, significance, table values, subgroups, negatives, who said what, and facts in the middle of a long answer. `bench:retrieval`: every cited document found, and every answering passage for 39 of 44 questions (the misses are values deep in tables, and s32's sentence among a paper's listed benefits).

**S2: the sentence check reads social-science results** (`src/agent/socialscience.ts`, and the opposites in `support.ts`):
- **Which group a comparison puts first.** A sentence's comparison ("A … more likely than B", or "compared with", "relative to", "versus") is not backed by a quote making it the other way round, with the same comparative: "White participants were 50% less likely than Black participants" against "Black participants were approximately 50% less likely … than White participants". The same finding said from the other side ("White participants were more likely than Black participants") stays backed, and the comparative opposites below are not judged for it. Each side is read from its own words, leaving out those both sides share ("participants", "two times").
- **Social-science opposites:** more and less (or fewer); rose, grew, declined and fell, with increase and decrease; widened and narrowed; majority and minority; supported and opposed; trust and distrust; agree and disagree; aligned and unaligned; employed and unemployed; approve and disapprove; rural and urban; richest and poorest; liberal and conservative; left- and right-wing.
- **Claim strength**, two rules. A sentence saying one thing *caused* another is not backed by quotes that say only that the two are associated, correlated or linked; and one saying a result is *demonstrated*, *proved*, *established* or *confirmed* is not backed by quotes that say only that it suggests, may or might. Only these explicit words count, not "led to" or "resulted in", and not a hyphenated name ("X-linked", "disease-associated"): re-scoring the recorded reports showed a first, broader version taking the label from right lab answers ([below](#what-re-scoring-the-recorded-answers-found)).
- **Percent and percentage points** are told apart: "rose by 7 percent" is not backed by "rose by 7 percentage points".
- **The interviewer's words.** When every verified quote is an interviewer's turn in a transcript (by its label, or the label of the line the quote stands in), a sentence that does not say what was asked is not backed: "the participant felt excluded" against "Interviewer: So would you say you felt excluded?".

On the audit's 24 wrong sentences, **22 are now marked, against 7**; all 24 right ones stay backed. The two left are a country swapped (Germany for France) and a subgroup left out ("only for girls in the poorest quintile"), which a word check cannot read. On the audit's real survey paper, all four wrong sentences (groups swapped both ways, "more" for "less", Republicans for Democrats) are now marked, and the right one stays backed.

**What S2 changes on answers a model wrote.** Qwen3.5-4B on the suite, re-scored with the S2 checks on and off (a copy of the code with them removed): **no label and no sentence mark changes**. 20 answers are labelled **Quotes found** either way, none of them wrong. The model turned no group comparison round and stated no association as a cause in its 46 answers: the checks guard against what the audit found a model can write, and this run did not write it. The run was made with the checks on, so where they marked a sentence the model's own check was not asked, and the re-score without them lacks that check's result; it changes nothing here, since no answer differs.

#### What re-scoring the recorded answers found

`bench:rescore --labels` on every report, with the code of `main` and of a first version of this change, changed 9 of 10,005 answers, all right ones, 5 of them losing **Quotes found**: a lab answer saying "reduced IL10 expression led to increased pathogen clearance" (l03, from a knockout, whose quote says clearance "was associated with" inflammation), recorded in four reports, and a held-out lab answer recorded in five. The claim-strength rule took them all. It was narrowed three ways, each found by switching one part off and re-scoring (the held-out answer by its label count only, without reading it): only explicit words of cause ("caused") and certainty ("demonstrated"), not "led to" or "resulted in", which restored l03; cause checked only against association words and certainty only against hedges, not one against the other; and no association word after a hyphen, since the held-out answer's only one was a gene's "X-linked". The audit's 22 of 24 still hold.

**Effect on recorded answers**, with the change as merged: **none**. 10,005 labels in 157 reports, all the same as `main`'s, and every sentence mark too (the other files are not benchmark reports, or are the six early reports that can't be re-scored, on either). `bench:retrieval` is the same on every other suite. Rebuilding the suite's documents with 0.105.0's references (two papers' reference lists change) changes no label of the suite's run.

**S7: interview transcripts.**
- **Caption files** (`src/documents/transcripts.ts`): WebVTT (`.vtt`, from Zoom, Teams, Otter) and SubRip (`.srt`) are read as transcripts, each speaker's consecutive cues joined into one turn, "Daniel [00:00:08]: …", with its start time; a speaker named in a voice tag or before a colon; a file naming no speaker read as paragraphs split at pauses of two seconds; WebVTT notes kept first. A quote of a sentence that ran over several cues is found in one piece.
- **Speaker notes** (`speakersContinued` and `partNotes` in `src/documents/chunk.ts`): a part that starts inside a speaker's turn says whose, "[This part continues what P07 says, in a turn that begins in interview-t01-rosa#3.]", where it is read, in its search snippet and in a session's reads, and search finds it by its speaker, as 0.97.0 and 0.100.0 do for proofs. A document counts as a transcript only when two labels each start three lines or more; the field suite's user guide, which has "Note:" lines, gets none. **Measured on the suite's two questions about the second half of a long answer** (s28, s30): both pass with the notes and without them, with the same reads; the questions name the interviewee, so search finds the part either way. The notes did not change these answers.
- **Find every passage** (`src/documents/concordance.ts`, `PassageFinder.tsx`): under the list of documents, every paragraph with all the words typed (in any form) or a "quoted phrase", with its document, page and, in a transcript, speaker, and **Download as CSV**. No model and no network request: for coding interviews, where a question's answer reads only a few passages.

**S9.**
- **References from `<element-citation>`** are written with their parts apart (`elementCitation` in `src/sources/jats.ts`): "Kobayashi M., Leidner A.J. … et al. Use of 21-Valent … MMWR Morb. Mortal. Wkly Rep. 2024. 73. 793–798. DOI: 10.15585/mmwr.mm7336a3.", not "…Wkly Rep.20247379379810.15585/…", and a label printed with its own point is not given a second. `<mixed-citation>` is read as before; the clinical suite's document still converts byte for byte.
- **Data under an ethics protocol:** a section of the user guide says what is stored, unencrypted, where, how to delete it, and what leaves the computer.
- **Backups with a password** (`src/app/research/backup-crypto.ts`): with a backup password, the backup's JSON is encrypted in the browser, AES-GCM with a key from PBKDF2-SHA-256 (600,000 iterations, random salt and IV); restoring it asks for the password, and a wrong one says so.
- **Not done:** an APA-formatted reference list in the Markdown export. The export's "Authors (year). Title. Venue. DOI" is close to it, and its BibTeX export imports into Zotero, which formats APA, or any style, exactly.

**S5: the field's repositories as sources.** With their hosts allowed, a request without an `Origin` header: HAL's API answers `Access-Control-Allow-Origin: *`, so a web page can search it (whether its PDF host allows downloads is not checked); Zenodo's too, as known. OSF Preprints and EconStor send no such header on that request, which is inconclusive, since many servers send it only to a request with an `Origin`; that request was not made. RePEc's API needs a registered access code, so it can't be an open source.

**The suite's first run.** Qwen3.5-4B (Q4_K_M), constrained, llama.cpp `fae9ac5` built portably, 4,096-token context, thinking off, on a 4-core Intel Xeon @ 2.10GHz, in three parts on one machine and merged (a background job may run two hours), then s34 on its own. The reports say harness 0.104.0: they were made before `main`'s 0.104.0 (a part given a second time, above) was merged, on this change's code without it, which is why this change became 0.105.0. Results: **socsci 26/33 as run, 28/33 with two task defects fixed; s34 passes (29/34); socsciholdout 10/12. Labelled Quotes found and wrong: 0 of 20.**
- **Two task defects**, fixed after the run and recorded in the suite's README: s24's fact had only the abstract's "two" deaths a month, and the model's "2.2", from the results, was right; s32 was written as unanswerable, but the paper reports that some beneficiaries could now send their children to school, which the model found. s32 became answerable, and s34 (how long Daniel has lived on his street, which neither transcript says) was added as the open set's unanswerable question.
- **The open failures:** s07, a standard error in an appendix table, not found by search or the model; s08, the aligned and unaligned response rates, answered with the hypothesis instead of the result; s10, which says candidates replied less often to Turkish names, the opposite of the paper (not labelled); s16, wrong counts of men with physical health problems (not labelled); s33, the two transcripts compared, without the word the fact needs.
- **Right answers without the label:** 16 of the 28 right open answers are not labelled Quotes found, most of them values read from a table row (s01, s03, s12, s22), whose cells share few words with an answer's sentence.

Reports: `eval/results/socsci-0.104-qwen3.5-4b-q4km.json` (the suite) and `socsci-0.104-nonote-qwen3.5-4b-q4km.json` (s28 and s30 with speaker notes off). `tests/social-sciences-open.test.ts` covers S2, S7 and S9; `tests/field.test.ts` the suite.

**Limits:**
- The comparison rule reads a comparison within one clause, its second group from the three words after "than"; a comparison stated across sentences, or with its groups named far apart, is left to the model's checks.
- "more" and "less" are read as opposites in any sense; a sentence saying both is not judged.
- The claim-strength rules read wording, not design: a quote from a randomised experiment that says "associated" does not back "caused", though the design would.
- Country and group names one word apart, and a finding stated without its subgroup, are not checked.

### Premise questions, and a contrast passage that stays out (0.106.0)

From a preview user's third search, "Is it true that blood never leaves the circulation system? Why?". Its answer opened "Yes, it is true that blood never leaves the circulation system", backed word for word by Wikipedia's "(meaning that the blood never leaves the network of arteries, veins and capillaries)". That parenthesis defines a closed system. It does not say that nothing crosses a vessel wall, and plasma crosses it continuously and returns through the lymphatics, as do the white cells that leave in every immune response. So a verified quote confirmed the question's premise instead of testing it, and no check sees the difference, because the words of the premise are in the source for the reason that the premise was taken from the source.

**Premise questions** ([`eval/mechanism-model.ts`](../mechanism-model.ts), `npm run bench:mechanism -- --kind premise`). Five questions asking whether something a textbook says flatly is true, each listing the qualifications a sound answer names, with `affirms` recording whether the answer opens by agreeing. Two of the five premises are false rather than simplified, where agreeing at all is the error. Agreeing is not itself a failure — p5's premise is true of adults — so `affirms`, `steps` and `found` are read together. Writing the groups needs the care the suites' facts need: a bare "lymph" is inside "hemolymph", which the user's answer names while qualifying nothing, and "fuse" is inside "confuse".

Europe PMC and DataCite, cache off, greedy ([4B](../results/premise-0.106-qwen3.5-4b-q4km.json), [2B](../results/premise-0.106-qwen3.5-2b-q4km.json)):

| | 4B | | | 2B | | |
| --- | --- | --- | --- | --- | --- | --- |
| | backed | qualifications | agreed | backed | qualifications | agreed |
| p1 blood never leaves | not-found | 0 of 2 | no | 0 of 2 | 1 of 2 | no |
| p2 10% of the brain | not-found | 1 of 1 | no | 0 of 5 | 1 of 1 | no |
| p3 antibiotics on viruses | 0 of 3 | 2 of 2 | no | 0 of 3 | 2 of 2 | no |
| p4 five senses | 1 of 1 | 0 of 1 | **yes** | 0 of 1 | 0 of 1 | **yes** |
| p5 206 bones | 2 of 3 | 1 of 1 | yes | 2 of 6 | 1 of 1 | yes |

- **A false premise was never endorsed**, by either model. On p3 both said antibiotics act on bacteria and do not work on viruses, with 0 of 3 sentences backed: right, from the model's own knowledge, every sentence marked. A reader following the marks would distrust a correct rejection.
- **A simplification was endorsed unqualified once each, both times p4**: humans have five senses, no proprioception, no vestibular sense, nothing else. 4B had its one sentence backed by a quote, so that answer carries a clean label; 2B backed nothing, which is the worst corner — agreed, unqualified and ungrounded.
- **p5 is the sound shape**: agreed, since adults do have 206 bones, and named the qualification.
- **The user's own question (p1) could not be answered by 4B at all.** Europe PMC and DataCite hold no statement that blood never leaves the circulation, because that phrasing belongs to an encyclopaedia and not to the literature; the trap needed Wikipedia, which this container cannot reach. 2B answered it, and better than the user's own run: it did not open by agreeing, and named one qualification.
- 2B answered 5 of 5 where 4B answered 3, and backed 2 of 17 sentences against 4B's 3 of 11. The mechanism questions of 0.104.0 showed the same: the smaller model is the more willing and the less grounded.

On a not-found run the qualification count is counted over the model's explanation for declining, not over an answer, which is where 4B's p2 count comes from. Read `steps` next to `found`.

**The repeat-part note of 0.104.0 showed, twice.** In the user's circulation trace, and in 2B's p4 run here, which asked for a 44-part paper, was given part 2, asked for the whole again (the agent's repeat guard refused that), asked for part 2 by its ID — the note's case, `repeatedParts` 1, the first in any harness run — and then read part 1. Both times the next read was a different part, which is what the note is for. Two instances are the condition, not the cause.

**Not adopted: letting a contrast passage back a sentence that is itself a contrast.** The answer's third sentence gave the open-circulation contrast that the quoted sentence's own second half makes, and was marked, because a passage matching `CONTRAST` is no `inSource` candidate. Measured before building: against that Wikipedia sentence the word checks credit the faithful contrast, the same claim with its two sides swapped over, and "Unlike invertebrates, humans have an open circulatory system" alike. They compare words, and these sentences differ in which side gets which property, which no word check models — "closed" and "open" are not even an opposites pair, and making them one would not help, since the passage names both sides and the both-sides exemption of 0.71.0 would pass it. Crediting a reversed sentence as being in a source is worse than leaving a faithful one marked, and `closestPassages` keeps contrast passages already, so the reader is shown it either way. The three sentences are in `tests/closest-passages.test.ts`, so the next attempt starts from the measurement. What would serve is a check that models which side of a contrast takes which property; nothing here is that.

**Limits:**
- **The premises are general knowledge, the sources are not.** Two of five could not be answered from Europe PMC and DataCite by 4B. A premise that a paper states as a premise is a different thing from one an encyclopaedia defines, and the user's case was the latter.
- **One author** wrote the questions and their qualifications, and the qualifications are counted as substrings, so an answer can qualify in words no group holds.
- **No before and after.** Nothing in the app changed for these questions; they measure what the models do.

### Materials science: powers of ten in Europe PMC, compound units, and crystallographic notation (0.107.0, defect fix)

Recommendations 1–3 of the materials science audit ([`docs/materials-science-audit.md`](../../docs/materials-science-audit.md)), all deterministic, measured without a model.

**MS4: Europe PMC full texts** (`src/sources/jats.ts`). A `<sup>` of digits right after "10" is written in superscripts, as the PDF reader writes a raised exponent: "1.2855 × 10<sup>12</sup> cm<sup>−2</sup>" was "1.2855 × 1012 cm−2", and is "1.2855 × 10¹² cm−2". The right answer "× 10^12" was not backed by its quote, and the flattened "× 1012", a number near 1,300, was; now the right one is and the flattened one is not. A quote written "10^12", "10^{12}", "10¹²" or "1012" is still found. Other superscripts are flattened as before ("kg/m2", "Fe3+"), so the clinical suite's documents, which `tests/europepmc.test.ts` compares byte for byte, are unchanged. A `<break/>` is a space: a table cell's "eutectic`<break/>`Precipitation" read "eutecticPrecipitation".

Rebuilt with the app's converter, two of the social-science suite's documents change, both as intended: the cash-transfer paper's "%Reductbias" is "%Reduct bias", and the field experiment's "6.47*10−6" is "6.47*10⁻⁶". No task cites those passages. The pharmacist survey's XML has changed at Europe PMC since the suite was built (a correction: "0.000" is now "<0.001" in its tables, and an author is added), which this change does not cause, so that document is left as it was built.

**MS3: compound units** (`src/agent/support.ts`). A unit is read with the units and powers after it, joined by "·", "/", "per", or a space when a power follows: "185 mAh g−1", "185 mAh/g" and "185 mAh per gram" are mAh·g⁻¹, "185 mAh cm−2" is mAh·cm⁻², "4.5 MPa·m^1/2", "MPa√m" and "MPa m0.5" are MPa·m^½, "W/(m·K)" and "W m−1 K−1" are one. Two compound units are one when they are the same, or when one leaves out only a "per" unit the other has ("185 mAh" for "185 mAh g−1"); not when it leaves out a power above zero ("4.5 MPa" for a toughness) or a decade ("45 mV" for a Tafel slope), or gives another one ("10 mg/kg" for "10 mg/day"). A temperature per unit of time, or per degree, reads the same in K and °C, and "8.6 ppm K−1" is "8.6 × 10⁻⁶ K⁻¹". The powers are not read as numbers: the "1" of "g−1" had backed "at 1C" for "at 0.1C", and the "2" of "cm−2" had to be quoted. New units: HV, HB, HRC, HRB, HK (a test load after them, "HV0.5", is no power), μΩ, mS and μS (siemens; "mS" was read as milliseconds), S before a length ("S cm−1"), dpa, emu, μB.

**MS8: crystallographic notation** (`src/documents/crystallography.ts`, used by `locateQuote` and the search's tokenizer). A digit under a combining bar is a minus and the digit, one character for one: "Fm3̄m" is "Fm-3m" and "(1̄10)" is "(-110)". A Hermann–Mauguin symbol written with spaces, as a CIF writes it ("F m -3 m", "P 63/m m c", "P 21/c"), is one word, joined with zero-width spaces for quote matching so offsets hold. A part must have a bar, a slash or a plane's letter, so "P 1" and "C 2" in prose are left alone. A search for "Fm-3m" now finds a CIF's "F m -3 m" and a paper's "Fm3̄m"; a quote of "Pm-3m" is still not found in "Fm3̄m".

**On the audit's 72 sentence pairs:** wrong sentences caught 31 → **38** (hardness scales, toughness against strength, areal against gravimetric capacity, the C-rate, μΩ, dpa, the Tafel slope; three of the four caught by accident before are now caught for their error, and "zinc blende" still only for its "zinc"); right sentences backed 68 → **70** (a heating rate in K for °C, and a thermal expansion in ppm K⁻¹). The two still not backed: "1.2 × 10⁻³ S cm⁻¹" for "1.2 mS cm⁻¹" (prefixes are not converted) and a sentence too short to judge. Tests: `tests/materials.test.ts`.

**Effect on recorded answers: none.** `bench:rescore --labels` on every report with the code of `main` and of this change: 10,065 labels in 171 reports, the same label and the same backed and judged sentence counts for every answer (6 early reports can't be re-scored, on either). `bench:retrieval` gives every suite the same figures. No suite reads Europe PMC live, so no benchmark result changes.

### Materials science: a suite, materials names in search, and the user guide (0.108.0)

Recommendations 4–6 of the materials science audit ([`docs/materials-science-audit.md`](../../docs/materials-science-audit.md)).

**MS10: the materials suite** ([`eval/materials/`](../materials/README.md)): eight CC BY papers from Europe PMC read with the app's own converter (a cast Al–Si–Cu–Mg alloy with nickel, the TC25 titanium alloy in creep, a medium-manganese steel, a LiFePO₄ cathode, a perovskite solar cell, an LLZO electrolyte by hot pressing and SPS, boron carbide with SiC and TiB₂, PLA and PLA/starch in humid ageing) and three made-up documents (a CIF of Al-doped LLZO, a CSV tensile log of SLM Ti-6Al-4V, a PDF test report whose property table leaves cells empty); 47 open and 13 held-out questions. Qwen3.5-4B (Q4_K_M, constrained, 4,096 tokens) passes 40 of 47 and 12 of 13; 37 answers are labelled "Quotes found" and 4 of them are wrong. Each wrong one quotes a neighbouring condition's real value for an unanswerable question, among them the MS5 probe: the PDF table's empty hardness cell is dropped, so ZTA-20's fracture toughness, 5.9, is read and quoted as its hardness, as the audit predicted (recommendation 8 fixes it, 0.109.0). No failure is a task defect ([materials README](../materials/README.md#results)).

**MS7: materials names in search** (`src/tools/chemical-names.ts`, `MATERIALS_NAMES`, and `DocumentIndex.search`): about 150 entries. Measured on the suite's library before they were written, 20 of 31 other spellings a materials scientist might type found their document; now 29 of 31. Adding every spelling to every passage, as the chemical names do, cost the suite's own questions three (49 of 56 with everything found, against 52), so a query naming a materials entry by abbreviation adds no names of several words, an abbreviation of two entries ("LFP") adds only one-word spellings, and a material's other spellings count only in a passage without the query's own spelling of it: 52 of 56 again. `bench:retrieval` gives every other suite the same figures, and `bench:replay --base origin/main` on the latest recorded runs of every suite finds no task that makes a different request ([materials README](../materials/README.md#materials-names-in-search-01080)).

**MS9, MS11: the user guide** says that Europe PMC holds MDPI's materials journals and open-access *Nature Communications* and *Science Advances* papers, but not most of Elsevier's; that a figure is read as its caption only; that a PDF table's empty cell is lost, so a value can read one column to the left; and what the materials names do.

### Materials science: values and phases in the sentence check, PDF tables, Alexandria, XRD scans (0.109.0)

Recommendations 7–10 of the materials science audit ([`docs/materials-science-audit.md`](../../docs/materials-science-audit.md)), measured in the [materials README](../materials/README.md#recommendations-710-01090).

**MS1, MS2, MS6: the sentence check.** A value is tied to the property named before it in its clause, or right after it (`src/agent/properties.ts`), and a sentence giving it to another property of the list is not backed: yield strength for tensile strength, hardness for modulus, Tg for Tm, Jsc for Voc. Lattices, crystal systems, polymorphs, steels' phases, wurtzite and zinc blende, γ′ and γ″, Raman bands, atmospheres and space groups are exclusive sets (`src/agent/phases.ts`), and the field's opposites join support.ts's (ductile/brittle, intergranular/transgranular, direct/indirect …). A formula with the quotes' metals and other non-metals is another compound (CsPbBr₃ for CsPbI₃), and MXenes, A-site cations, alloy designations, cathode families and rGO are read. On the audit's 72 pairs, wrong sentences caught 38 → 67 and right ones backed 70 → 70. `bench:rescore --labels` on 10,113 recorded answers in 201 reports changes no label; a first version that compared "GeV" with a title's "TeV" as two compounds of vanadium took one right physics answer's (ph13), and was fixed before the run.

**MS5: PDF tables keep their columns** (`src/documents/pdf-layout.ts`): a table's rows are written "| a | b |", each cell under the column it overlaps, an empty cell as "–", so "ZTA-20 20 98.6 5.9 610" reads "| ZTA-20 | 20 | 98.6 | – | 5.9 | 610 |". On 42 arXiv materials papers, no running text was read as a table. A directory tree in box-drawing characters was, in the field suite's design PDF, and changed every field task's requests; a drawing is not a table now, and `bench:replay --base origin/main` finds every suite's requests unchanged but those of the 19 tasks that read a PDF table. Qwen3.5-4B (Q4_K_M, constrained, 4,096 tokens), on the same machine as 0.108.0: the materials suite passes 41 of 47 (40) and 12 of 13 (12), and its wrong answers labelled "Quotes found" fall from 4 to 3. The one task that changed is m44, the MS5 probe: the model read the empty cell and said ZTA-20's hardness was not measured, instead of giving its toughness. The 20 engineering and physics tasks whose requests changed pass 20 of 20 at main and at the branch, with the same labels.

**MS9: Alexandria as an open source** (`src/sources/alexandria.ts`), through OPTIMADE: of the providers checked, it alone answers web pages fast, without a key, with each structure's space group, band gap, formation energy and hull distance. The Materials Project, the COD, JARVIS and AFLOW send no CORS header.

**MS11:** `.xrdml` scans are read (their sample, radiation, ranges, step and counting time, not their counts), and a CIF's cell volume and density are worked out where the file leaves them out, saying so.

## Results

Constrained mode, 4,096-token context, the committed tasks only. Each run also includes the research, unanswerable and pdf suites, so a later change has a current baseline for those suites too. All runs used native llama.cpp (`d854d98`) on CPU in a 4-core cloud container, with the same Q4_K_M files the class 1 laptop uses. The 0.16.0 to 0.21.0 runs used llama.cpp built with `-DGGML_NATIVE=ON`. The CPUs, as the reports record them: Intel Xeon @ 2.80GHz for 0.16.0 to 0.19.0, 0.24.0 and 0.25.0; Intel Xeon @ 2.10GHz for 0.20.0 and 0.21.0; Intel Xeon @ 2.30GHz, with llama.cpp `fae9ac5` built with `-DGGML_NATIVE=ON`, for 0.26.0 to 0.28.0. From 0.29.0, runs use `fae9ac5` built portably (`-DGGML_NATIVE=OFF`), on whichever CPU the container had ([below](#runs-repeat-on-one-machine-not-across-machines)). So the 0.20.0 change was judged against a baseline on another CPU; on 4B, 30 of the 36 field tasks and 21 of the 22 research tasks still took the same actions. Speeds do not carry over to other machines, and neither do individual task results: see [below](#runs-repeat-on-one-machine-not-across-machines).

| Model | Harness | Field | Research | Unanswerable | PDF | Quotes found, wrong (field) | Report |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Qwen3.5-2B | 0.14.0 | 15/24 (63%) | 15/22 | 5/8 | 3/4 | 2 of 13 | [json](../results/field-qwen3.5-2b-q4km.json) |
| Qwen3.5-2B | 0.15.0 | **17/24 (71%)** | 15/22 | 5/8 | 3/4 | 3 of 16 | [json](../results/field-fix-qwen3.5-2b-q4km.json) |
| Qwen3.5-2B | 0.16.0 | 16/24 (67%) | 16/22 | 5/8 | 3/4 | 2 of 8 | [json](../results/field-0.16-qwen3.5-2b-q4km.json) |
| Qwen3.5-2B | 0.17.0, not adopted | 18/24 (75%) | 16/22 | 5/8 | 3/4 | 0 of 8 | [json](../results/full-sentences-qwen3.5-2b-q4km.json) |
| Qwen3.5-2B | 0.19.0 | 25/36 (69%): 16/24 and 9/12 in other languages | 16/22 | 5/8 | 3/4 | 2 of 11 | [json](../results/field-0.19-qwen3.5-2b-q4km.json) |
| Qwen3.5-2B | 0.20.0 | 25/36 (69%) | 16/22 | 5/8 | 3/4 | 2 of 11 | [json](../results/field-0.20-qwen3.5-2b-q4km.json) |
| Qwen3.5-2B | 0.24.0 tasks, before the change | 27/42 (64%): 25/36 and 2/6 across languages | not run | not run | not run | 2 of 14 | [json](../results/field-0.24-baseline-qwen3.5-2b-q4km.json) |
| Qwen3.5-2B | 0.24.0 | **30/42 (71%)**: 25/36 and 5/6 across languages | not run | not run | not run | 4 of 16 | [json](../results/field-0.24-qwen3.5-2b-q4km.json) |
| Qwen3.5-2B | 0.25.0 tasks, before the change | 33/47 (70%): 30/42 and 3/5 in the same alphabet | not run | not run | not run | 4 of 16 | [json](../results/field-0.25-baseline-new-tasks-qwen3.5-2b-q4km.json) (`f43`–`f47`; the others are the 0.24.0 run) |
| Qwen3.5-2B | 0.25.0, same-alphabet translation, not adopted | 32/47 (68%): 30/42 and 2/5 | not run | not run | not run | 4 of 15 | [json](../results/field-0.25-same-script-qwen3.5-2b-q4km.json) |
| Qwen3.5-2B | 0.25.0, same-alphabet translation of matches with half the terms, not adopted | 31/47 (66%): 29/42 and 2/5 | not run | not run | not run | 2 of 14 | [json](../results/field-0.25-same-script-coverage-qwen3.5-2b-q4km.json) |
| Qwen3.5-2B | 0.26.0 | 35/47 (74%) | 15/22 | 5/8 | 3/4 | 2 of 16 | [json](../results/field-0.26-baseline-qwen3.5-2b-q4km.json) |
| Qwen3.5-2B | 0.26.0, five search results, not adopted | 33/47 (70%) | 15/22 | 5/8 | 3/4 | 2 of 13 | [json](../results/field-0.26-five-results-qwen3.5-2b-q4km.json) |
| Qwen3.5-2B | 0.28.0, the model checks its answer | 35/47 (74%) | 15/22 | 5/8 | 3/4 | 2 of 16 | [json](../results/field-0.28-review-qwen3.5-2b-q4km.json) |
| Qwen3.5-2B | 0.28.0, portable llama.cpp build | 32/47 (68%) | 17/22 | 5/8 | 3/4 | 2 of 17 | [json](../results/field-0.29-baseline-qwen3.5-2b-q4km.json) |
| Qwen3.5-2B | 0.29.0, search ranking, not adopted | 33/47 (70%) | 17/22 | 5/8 | 3/4 | 1 of 15 | [json](../results/field-0.29-ranking-qwen3.5-2b-q4km.json) |
| Qwen3.5-2B | 0.30.0, search ranking and read before answering | 33/47 (70%) | 17/22 | 5/8 | 3/4 | 1 of 15 | [json](../results/field-0.30-guard-qwen3.5-2b-q4km.json) |
| Qwen3.5-4B | 0.14.0 | 19/24 (79%) | 18/22 | 8/8 | 4/4 | 3 of 17 | [json](../results/field-qwen3.5-4b-q4km.json) |
| Qwen3.5-4B | 0.15.0 | **20/24 (83%)** | 18/22 | 8/8 | 4/4 | 3 of 18 | [json](../results/field-fix-qwen3.5-4b-q4km.json) |
| Qwen3.5-4B | 0.16.0 | 20/24 (83%) | 19/22 | 8/8 | 3/4 | 3 of 14 | [json](../results/field-0.16-qwen3.5-4b-q4km.json) |
| Qwen3.5-4B | 0.17.0, not adopted | 17/24 (71%) | 20/22 | 8/8 | 4/4 | 3 of 15 | [json](../results/full-sentences-qwen3.5-4b-q4km.json) |
| Qwen3.5-4B | 0.19.0 | 31/36 (86%): 20/24 and 11/12 in other languages | 19/22 | 8/8 | 3/4 | 2 of 17 | [json](../results/field-0.19-qwen3.5-4b-q4km.json) |
| Qwen3.5-4B | 0.20.0 | **32/36 (89%)** | 19/22 | 8/8 | **4/4** | 2 of 18 | [json](../results/field-0.20-qwen3.5-4b-q4km.json) |
| Qwen3.5-4B | 0.21.0 | 32/36 (89%) | 19/22 | 8/8 | 4/4 | 2 of 18 | [json](../results/field-0.21-qwen3.5-4b-q4km.json) |
| Qwen3.5-4B | 0.24.0 tasks, before the change | 34/42 (81%): 32/36 and 2/6 across languages | not run | not run | not run | 2 of 20 | [json](../results/field-0.24-baseline-qwen3.5-4b-q4km.json) |
| Qwen3.5-4B | 0.24.0 | **37/42 (88%)**: 32/36 and 5/6 across languages | not run | not run | not run | 2 of 20 | [json](../results/field-0.24-qwen3.5-4b-q4km.json) |
| Qwen3.5-4B | 0.25.0 tasks, before the change | 41/47 (87%): 37/42 and 4/5 in the same alphabet | not run | not run | not run | 2 of 22 | [json](../results/field-0.25-baseline-new-tasks-qwen3.5-4b-q4km.json) (`f43`–`f47`; the others are the 0.24.0 run) |
| Qwen3.5-4B | 0.25.0, same-alphabet translation, not adopted | 41/47 (87%): 36/42 and 5/5 | not run | not run | not run | 2 of 21 | [json](../results/field-0.25-same-script-qwen3.5-4b-q4km.json) |
| Qwen3.5-4B | 0.25.0, same-alphabet translation of matches with half the terms, not adopted | 41/47 (87%): 37/42 and 4/5 | not run | not run | not run | 2 of 21 | [json](../results/field-0.25-same-script-coverage-qwen3.5-4b-q4km.json) |
| Qwen3.5-4B | 0.26.0 | 40/47 (85%) | 19/22 | 8/8 | 4/4 | 2 of 22 | [json](../results/field-0.26-baseline-qwen3.5-4b-q4km.json) |
| Qwen3.5-4B | 0.26.0, five search results, not adopted | 41/47 (87%) | 19/22 | 8/8 | 4/4 | 0 of 19 | [json](../results/field-0.26-five-results-qwen3.5-4b-q4km.json) |
| Qwen3.5-4B | 0.28.0, the model checks its answer | 40/47 (85%) | 19/22 | 8/8 | 4/4 | **1 of 21** | [json](../results/field-0.28-review-qwen3.5-4b-q4km.json) |
| Qwen3.5-4B | 0.28.0, portable llama.cpp build | 40/47 (85%) | 19/22 | 8/8 | 4/4 | 2 of 20 | [json](../results/field-0.29-baseline-qwen3.5-4b-q4km.json) |
| Qwen3.5-4B | 0.29.0, search ranking, not adopted | 42/47 (89%) | 19/22 | 8/8 | 3/4 | 1 of 20 | [json](../results/field-0.29-ranking-qwen3.5-4b-q4km.json) |
| Qwen3.5-4B | 0.30.0, search ranking and read before answering | **42/47 (89%)** | 19/22 | 8/8 | 4/4 | 1 of 20 | [json](../results/field-0.30-guard-qwen3.5-4b-q4km.json) |

**The table stops at 0.30.0, on the 47-task field suite.** From harness 0.32.0 the field suite has 89 tasks and the held-out suite 37, so later runs are not comparable with these rows. Their baselines are in the sections above:
- [0.32.0, the grown suites](#baselines-on-the-grown-suites): field 79/89 (4B) and 68/89 (2B), held out 35/37 and 24/37.
- [0.38.0, the 4B short-answer review](#the-4b-short-answer-review-measured-0380-run) and [0.42.0, the cross-check run live](#the-cross-check-run-live-0420-run): 4B field 79/89, held out 35/37, research 19/22, unanswerable 8/8, pdf 4/4.
- [0.54.0](#fitting-with-room-to-spare-for-slow-machines-0540), the latest full 4B baseline: field 80/89, multi 9/13, held out 35/37, multiholdout 5/8.
- [0.56.0](#short-forced-reads-the-passage-around-a-quote-0560-measured-not-adopted), both models through the document archive (`--as-source`), which is not comparable with direct runs.

**The first change judged on the suite: Markdown marks in quotes (harness 0.15.0).** In the 0.14.0 runs, the right answers to `f01` (2B) and `f12` (both models) failed only on the quote check. The sources say "called **Apps on device**" and "labelled **Quotes found**", and the models quoted them without the asterisks. Users add Markdown files too, so the app showed **Quotes not found** for real quotes. Quote matching now ignores `*`, `**`, `__` and backticks.
- **The field suite improves:** 2B goes from 15 to 17, and 4B from 19 to 20.
- **No regressions:** research, unanswerable and pdf are unchanged.
- **The runs are repeatable:** in the re-runs, every one of the 58 tasks took the same actions as before, for both models. Only the quote verdicts changed.
- **One side effect:** 2B's wrong answer to `f02` ("Apps on device", the permission that *is* needed) now has a found quote, so it counts as false reassurance. The label is accurate, because the quote is real, but it is not reassuring.

**A change judged on the suite and not adopted: full-sentence answers (0.17.0).** Since 0.16.0, an answer too short to compare with its quotes ("LumenDB 3.2", "40") is not labelled **Quotes found**. The research prompt was changed to ask for "a full sentence that names what the question asks about, for example "The museum opened in 1998." rather than "1998"", so that the sentence check could judge every answer.
- **It worked as meant:** no 4B answer was too short to judge (15 before), and 10 more right 4B answers were labelled **Quotes found**.
- **4B false reassurance rose**, from 3 of 26 (12%) to 5 of 36 (14%), over all suites. The two new ones are the kinds the sentence check cannot catch. `r04` gives one of the two fixed versions, as a full sentence its quote backs. `r12` cites a related document.
- **4B's field suite fell from 20 to 17.** In `f19` and `f06` the model now concluded "not found" without reading the document that answers. In `f07` it restated the question's premise as fact: "The keyboard shortcut to stop a running question in Kovrune is Ctrl+C."
- **2B improved:** field from 16 to 18, false reassurance from 3 of 19 to 0 of 20.
- **Not adopted:** the field suite regressed on 4B, which fails the [rule](#rule-for-prompt-and-guard-changes). The prompt is unchanged from 0.16.0.

**Documents in other languages (0.19.0).** Harness 0.18.0 made search, quote checks and chunking work in any script. The suite now has three Wikipedia leads in Japanese (富士山), Chinese (长城) and French (Tour Eiffel), with 12 tasks asked in each document's language. Each document has a nearby wrong number, and one question its lead does not answer.

| Task | 2B | 4B | What went wrong |
| --- | --- | --- | --- |
| `f28-fuji-last-eruption` | ❌ | ✅ | 2B answered "1936年", the year of the national park, with a real quote |
| `f30-wall-length` | ✅ | ❌ | 4B said the length is not given, from the search snippets, without reading part 2 where it is |
| `f32-wall-visitors` | ❌ | ✅ | 2B answered "43,721处", the number of wall sites, with a real quote |
| `f33-eiffel-height` | ❌ | ✅ | 2B's answer (330 m) was right, but its quote left out the pronunciation "[tuʁɛfɛl]" without marking the gap, so it is not word for word |

- **Both models handle the new languages about as well as English:** 4B passes 11 of the 12 tasks, and 2B 9.
- **No false reassurance:** of the 7 answers labelled **Quotes found**, none is wrong. 2B's two wrong answers to unanswerable questions are numbers too short to judge, so they read **Quotes found, answer too short to check** (0.16.0).
- **Most right answers are short too** ("3776.12 m", "2013年"), so only 4 of 4B's 11 right answers read **Quotes found**.
- **4B sometimes answers in English** when it finds nothing ("The provided documents do not contain information about…" for a Japanese question).
- **The 24 earlier tasks:** the new documents change the search statistics of the field library. Their results are the same on both models (20/24 and 16/24), but 3 tasks for 4B and 2 for 2B took other actions. One of them changed label: 4B's `f13` now says "not found" instead of a wrong answer labelled **Quotes found**. That is why 4B's false reassurance over all suites falls from 3 of 26 to 2 of 29; the label rule did not change.
- **The other suites** use their own documents, and both models repeated the 0.16.0 baseline exactly.

**A guard judged on the suite: read before "not found" (0.20.0).** Both models sometimes concluded that the documents did not answer a question from a search's snippets alone, without reading the document that had the answer (`f30` in 0.19.0, `f19` and `f06` in the 0.17.0 experiment). Now `final_answer` with `"found": false` is sent back once, while the last search's results are unread, asking the model to read what the search found. It may still conclude "not found" after reading, and the last step is never sent back.
- **4B improves**, from 61 to 63 of 70 tasks. `f30` (the wall's length) and `p04` (the PDF's audit cost and reporter) now pass, after reading the part that answers.
- **2B is unchanged:** the guard fired on 6 tasks, and each kept its result.
- **No regressions on either model.** The guard fired on 13 of 4B's tasks, including 6 unanswerable questions. After reading, 4B still said "not found" on all of them, which is the risk a guard like this carries. Tasks where the guard did not fire took the same actions as in 0.19.0 (57 of 57 for 4B, 64 of 64 for 2B).
- **Cost:** about one more model call on the tasks where it fires, 0.3 more calls per task on average for 4B and 0.2 for 2B.
- **Against the rule:** the field suite improves on 4B and is unchanged on 2B, and nothing regresses. Adopted.

**A guard for the reply's language (0.21.0).** 4B answered the Japanese question `f28` in English: "The provided documents do not contain information about…". Now `final_answer` is sent back once when the answer is in another writing system than the question (Latin, Chinese or Japanese, Korean, Cyrillic, Greek, Arabic, Hebrew, Devanagari, Thai). The model is asked to answer in the question's language and keep the quotes as they are. Answers too short to judge, such as "3776.12 m", are not checked.
- **`f28` is now answered in Japanese**, still correctly "not found". The model was sent back twice: first to read (0.20.0), then for the language.
- **Nothing else changed:** on 4B, the other 69 tasks took the same actions as in 0.20.0. 2B was not re-run. Checked against its 0.20.0 report, none of its 76 final answers would be sent back, so its run would repeat 0.20.0.
- **Limit:** writing systems, not languages, are compared, so an English answer to a French question passes. Telling them apart needs a language detector.
- **Languages in Latin script (0.23.0):** the guard now also compares English, French, German, Spanish, Italian, Portuguese and Dutch, by their function words (`src/documents/languages.ts`). A language is named only for a text with at least 3 of its function words and twice as many as any other language's, so short answers ("330 mètres") and mixed ones are not judged. All four French questions read as French and 45 of the 58 English ones as English; the rest are too short to tell, and the check then stays silent. Over the 1,033 final answers in the recorded reports, it would send none back: the models answered every French question in French. So runs are as in 0.21.0, and it guards against a failure not yet seen.

**Short answers in a quote that covers the question (0.22.0).** Most right lookup answers are short ("4 KiB", "1987年"), so since 0.16.0 they read **Quotes found, answer too short to check**. Now a short answer counts as backed when it is word for word in a verified quote, and that quote with its title shares more than two thirds of the question's content words. The question supplies the claim a bare answer does not make. Only the label changes, so re-checking the recorded reports gives the exact effect:

| Rule for a short answer (236 in the 12 reports: 162 right, 74 wrong) | Labelled | Right | Wrong |
| --- | --- | --- | --- |
| In a verified quote | 215 | 157 | 58 |
| In a quote sharing at least half of the question's words | 143 | 124 | 19 |
| **In a quote sharing more than two thirds** (adopted) | 59 | 59 | 0 |

- **Current runs:** false reassurance goes from 2 of 31 to 2 of 36 for 4B (0.21.0), and from 3 of 22 to 3 of 28 for 2B (0.20.0).
- **The answers that gain the label:** "4 KiB", "112 KiB", "about a minute", "defineStore()", "13", "1987年" and "Apps on device", all right.
- **Wrong answers it still refuses:** "40" (another company's head count), "1936年" (a park, not an eruption), "Ctrl+C". The nearest miss is "Cobble" for "Who is the CEO of Harrow Labs?", from a quote naming Harrow Labs, which covers exactly two thirds.
- **Most right short answers still read "too short to check":** the rule labels about a third of them.

**Questions across languages (0.24.0).** Six tasks ask in another language than the document that answers them (`f37`–`f42`): English questions about the Japanese, Chinese and French documents, a Japanese question about the English Ada Lovelace lead, and an English question none answers. Search matches words, so before this change an English query found only English documents, and both models passed 2 of the 6. Those two were `f40`, whose French document shares the word "Eiffel", and the unanswerable `f42`. Three ways were measured on the field suite, against a baseline run of the same tasks; the other suites were not run, because their documents are all in English and none of the three changes anything for them:

| Change | 4B: across languages | 4B: other 36 | 2B: across languages | 2B: other 36 |
| --- | --- | --- | --- | --- |
| None (baseline) | 2/6 | 32/36 | 2/6 | 25/36 |
| A prompt line naming the documents' languages, asking to search in each ([json](../results/field-0.24-prompt-line-qwen3.5-4b-q4km.json)) | 2/6 | 31/36 | not run | not run |
| Sending "not found" back once until each writing system was searched ([4B](../results/field-0.24-guard-qwen3.5-4b-q4km.json), [2B](../results/field-0.24-guard-qwen3.5-2b-q4km.json)) | 3/6 | 32/36 | 2/6 | 25/36 |
| **Search translates the query** (adopted) | **5/6** | 32/36 | **5/6** | 25/36 |

- **Told to search in Japanese or Chinese, neither model does.** With the prompt line or the guard, they searched in English again; only 4B's `f41` (a Japanese question about an English document) gained from the guard.
- **So search translates.** For each document language written in another script than the query, the research model translates the search terms in a short call of its own. Search runs again with the translation, and the best match in that language is added to the results: "Found by searching the Japanese documents for "富士山 最高地点"". Languages sharing the query's script are not translated. With documents in one script, nothing changes.
- **`f37`–`f39` now pass on both models**, and 2B's `f41` too. 4B's `f41` still fails: its query misspelled エイダ (Ada) as エイドア, and the translation, "Aida Loveless", found nothing. 2B's `f42` now fails, answered with "1952" from the Japanese document.
- **The other 36 tasks:** 4B keeps all 32 and no other result changes. 2B also keeps 25, but 4 tasks pass that failed and 4 fail that passed: the translated results change what it reads. Its wrong answers labelled **Quotes found** rise from 2 to 4 (`f10`, `f13`, `f24` are new). They are English questions about English documents that 2B has answered wrongly before, now with real quotes.
- **Cost:** about one more model call for each search the translation applies to, two in the field library for an English search. The median field task took 42.8 s instead of 36.7 s on 4B, and 24.4 s instead of 20.6 s on 2B.

**Across languages in the same alphabet (0.25.0, not adopted).** Search translates only into languages written in another script, so an English question about the French Eiffel Tower lead, or a French question about an English document, is searched in its own words. Five tasks test this (`f43`–`f47`): English questions about the French lead, and French questions about the MPL licence and the user guide, worded with few words in common with their answers. Before any change, 4B passed 4 of the 5 and 2B passed 3: English and French share enough words ("Eiffel", "licence", "Apps on device") that a search in the question's words often finds the document. Only `f45`, a French question about the licence's 30-day cure period, failed on both. Two changes were measured on the field suite, against the 0.24.0 run of `f01`–`f42` and a baseline run of the new tasks on the same machine:

| Change | 4B: `f43`–`f47` | 4B: other 42 | 2B: `f43`–`f47` | 2B: other 42 |
| --- | --- | --- | --- | --- |
| None (baseline) | 4/5 | 37/42 | 3/5 | 30/42 |
| Also translating into languages in the query's alphabet, when the question's language is known and differs ([4B](../results/field-0.25-same-script-qwen3.5-4b-q4km.json), [2B](../results/field-0.25-same-script-qwen3.5-2b-q4km.json)) | **5/5** | 36/42 | 2/5 | 30/42 |
| The same, adding a translated match only when it has at least half of the translated terms ([4B](../results/field-0.25-same-script-coverage-qwen3.5-4b-q4km.json), [2B](../results/field-0.25-same-script-coverage-qwen3.5-2b-q4km.json)) | 4/5 | 37/42 | 2/5 | 29/42 |

- **Neither change improves the suite.** 4B's total stays at 41 of 47 with both, and 2B's goes from 33 to 32, then 31. Under the rule above, neither is adopted, and search still translates only across scripts.
- **The translation fixes `f45` on 4B:** with the terms in English, search found §5.2 of the licence, and 4B answered "30 jours". 2B still fails it.
- **But the added match changes what the model reads.** In the field library, French has one document, so for any English question with a known language, the best French match was added, whatever it was about. 4B's `f06` then read the design document instead of the user guide, and answered "not found". 2B's `f46` read the same part of the user guide twice and answered without "Apps on device".
- **Keeping only matches that have most of the translated terms** restores 4B's `f06` and keeps `f45`, but 4B's `f47` now fails its quote check: a right answer, with a misquoted French sentence. The filter also applies across scripts, and 2B's results change on 12 of 47 tasks, 5 gained and 7 lost (`f28` and `f41` among the lost). Like the 0.24.0 change on 2B, this is sensitivity to what it reads, not a pattern a filter could target.
- **False reassurance** stays at 2 for 4B with both changes; for 2B it is 4 of 15 with the first and 2 of 14 with the second, against 4 of 16.
- **Cost:** one more model call per search when the question's language is known. The median field task took 48.2 s and 46.3 s instead of about 43 s on 4B.
- **The tasks stay** (harness 0.25.0, 47 field tasks), as the baseline for a later try.

**Numbers and negations in the sentence check (0.26.0).** A sentence counted as backed when half of its content words were in the verified quotes. "Not" is a stop word and one-digit numbers were dropped, so "The page size is 8 KiB" was backed by "The default page size is 4 KiB", "does not support" by "supports", and "Cobble is ... released under the Apache-2.0 license" verified against "Cobble is not released under…", all labelled **Quotes found**. Now:
- **Each number in a backed sentence must be quoted**, or be in a cited title or the question, or be the sum or difference of two quoted numbers within a factor of ten of each other ("by 30,000" from 180,000 and 150,000, but not 2021 from 2024 and version 3.0). Thousands separators and a list item's own number do not count.
- **A sentence that says "not"** (or "never", "no", and their French, German, Spanish, Italian, Portuguese and Dutch forms) **needs a quote that does.** The reverse, a quote that says "not" behind a sentence that doesn't, is not checked: in `f02` and `f09` the right answers are backed by quotes whose "not" is in another clause, or in the question.
- **A "…" in a quote may not leave out a negation.**
- **A sentence made only of the cited titles' words is not judged**, instead of counting as backed with nothing to compare.

Only the label changes, so the recorded reports were re-checked: of the 981 answers with `"found": true` whose final answer was recorded whole, 557 were labelled **Quotes found** and 39 of those were wrong. Now 555 are, still with 39 wrong. The two that lose the label are right answers to `r19` in the 0.17.0 runs, not adopted, that give Cobble's 290,000 operations per second from no quote. No quote's verdict changes. So the change catches none of the recorded false reassurance: those answers are incomplete (`f10`, `f17`, `f24`), off the question (`f13`) or take a quoted number from the wrong clause (`f23`, "60 days" where the cure period is 30), which a word check cannot see. It guards against wrong numbers and dropped negations, which small models are known for and the recorded runs have not yet shown. The current runs' false reassurance is unchanged.

<a id="five-search-results"></a>**Five search results (0.26.0, not adopted).** With three results, search misses an answer passage of five field tasks that five results find most of ([Retrieval](#retrieval)). Both models were run on all four suites, with three results and then five, on the same machine:

| Model | Field | Research | Unanswerable | PDF | Quotes found, wrong (field) | Same actions as with three |
| --- | --- | --- | --- | --- | --- | --- |
| 4B, three results | 40/47 | 19/22 | 8/8 | 4/4 | 2 of 22 | |
| 4B, five results | **41/47** | 19/22 | 8/8 | 4/4 | **0 of 19** | 54 of 81 tasks |
| 2B, three results | **35/47** | 15/22 | 5/8 | 3/4 | 2 of 16 | |
| 2B, five results | 33/47 | 15/22 | 5/8 | 3/4 | 2 of 13 | 46 of 81 tasks |

- **Where the new results helped, as the measure predicted:** 4B's `f17` read §1.12 of the licence, the fourth result, and listed the GPL, LGPL and AGPL, where with three results it searched twice, read four parts and concluded the licence lists none. 2B's `f06` read the user guide's `-c 4096` command, the fifth result, instead of answering "2048" from the design document.
- **Where they hurt:** the new results are also new distractors. 4B's `f10` read the design document's part 3, the fifth result, and answered "js-libp2p" (production) instead of Trystero (prototype). 2B's `f02` read the user guide's part 1, the fourth result, and answered with the permission that is needed instead of the one that is not. 2B's `f46` read the design document's part 8, the fifth result, after its first result, and concluded "not found" instead of reading the user guide.
- **The rest is sensitivity to a longer search result, not to what it adds:** 2B's `f09` and `r20` were lost and `r17` gained, and 4B's `f07` was gained (a right "not found" instead of "Ctrl+C"), but none of them read a fourth or fifth result. Only 54 of 81 4B tasks and 46 of 81 2B tasks took the same actions.
- **False reassurance falls on 4B,** from 2 of 22 to 0 of 19 on the field suite: `f23` and `f24` are still wrong but no longer labelled **Quotes found**. On 2B it stays at 2 on the field suite and falls from 1 to 0 on research.
- **Cost:** about 270 more prompt tokens per task on 2B and 20 on 4B, which took fewer steps (3.43 model calls per task instead of 3.58). Median task times change by at most 3 seconds in any suite.
- **Against the rule:** the field suite improves on 4B and falls on 2B, so it is not adopted, and search still shows three results. The retrieval measure stays the first check for search changes, but this run shows its limit: a passage that search puts in front of a small model is read only if it looks more relevant than the others, and two more results add two more to choose from. A change that ranks the answer passage higher, rather than showing more, is what the measure would need to see next.

**The model checks its answer (0.28.0).** The recorded false reassurance is answers a word check cannot see through: incomplete (`f24`), off the question (`f13`), a nearby wrong fact (`f10`), or a number from the wrong clause of a real quote (`f23`). Now an answer the word checks would label **Quotes found** goes back to the model in a short call of its own (`src/agent/review.ts`): the question, the answer, and each verified quote in the text around it, asking whether the passages state what the answer says. The reply is constrained to yes, partly or no; only yes keeps the label, and partly or no read **Quotes found, answer not confirmed**.

Both models were run on all five suites, on the machine of the 0.26.0 and 0.27.0 baselines. The check runs after the agent finishes, and all 97 tasks of each model took the same actions as in the baselines, so the labels with and without the check compare the same answers:

| Model | Answers checked | Verdicts | Wrong answers labelled **Quotes found**, without → with the check | Right answers that lose the label | Time per checked answer |
| --- | --- | --- | --- | --- | --- |
| 4B | 45 | 44 yes, 1 partly | 2 → **1** (field), 0 elsewhere | 0 | about 6 s |
| 2B | 39 | 39 yes | 5 → 5 (2 field, 1 research, 1 pdf, 1 held out) | 0 | about 2.5 s |

- **It caught 4B's `f24`,** which names llama.cpp and Ollama as supported without saying Ollama is experimental: "partly".
- **It missed 4B's `f23`:** the passage it was shown holds both the 60 days of the answer and the 30-day cure period, and the model still said yes.
- **2B says yes to everything,** right or wrong. A small model checking its own answer mostly agrees with it, and 2B more than 4B.
- **Against the rule for label changes:** false reassurance falls on 4B and stays on 2B, no right answer loses its label, and the held-out suite's labels are unchanged. Adopted, as a weak check: it costs one short call, only for answers the word checks would label. The prompt was not tuned on `f23`, which the held-out discipline would forbid; a stronger check would ask something more specific (each number or condition of the answer against its passage) and be judged the same way.

<a id="search-ranking"></a>**Search ranking (0.29.0, not adopted).** With three results, the answer passages of `f06`, `f13`, `f17` and `f23` ranked 4th to 6th. The cause was in tokenizing, not in BM25: a bonus for query words that appear in one sentence, tried at five weights, found no more answer passages, and at the higher weights fewer. Two defects did:
- **The stemmer was inconsistent:** it stripped one "s" from words ending in "ss", so "class" gave `clas` and "classes" gave `class`, and `f13`'s "Reference hardware classes" did not match the question's "class".
- **Words joined by "-" or "." were one term:** "llama-server" matched only "llama-server", and titles, which are file names ("kovrune-user-guide.md", or a user's "report.pdf"), matched no query at all.

Keeping a final "s" after another, and indexing each joined word's parts as well, gave three results the retrieval of five: cited documents 94.4% → 97.2%, answer passages 81.8% → 88.6%, everything found for 32 of 35 tasks instead of 30. Research and pdf still found everything; the held-out suite, checked once by its totals, went from 87.5% to 100% of answer passages. No recorded label changed (1,342 answers re-scored). Run on both models, all five suites, against a baseline of `main` on the same llama.cpp build:

| Model | Field | Research | Unanswerable | PDF | Held out | Quotes found, wrong (field) |
| --- | --- | --- | --- | --- | --- | --- |
| 4B, `main` | 40/47 | 19/22 | 8/8 | **4/4** | 15/16 | 2 of 20 |
| 4B, ranking | **42/47** (+2, −0, p 0.50) | 19/22 | 8/8 | 3/4 | 15/16 | 1 of 20 |
| 2B, `main` | 32/47 | 17/22 | 5/8 | 3/4 | **10/16** | 2 of 17 |
| 2B, ranking | **33/47** (+1, −0, p 1) | 17/22 | 5/8 | 3/4 | 9/16 | 1 of 15 |

- **The field suite gains what retrieval predicted:** 4B's `f13` and 2B's `f06`, both answer passages the fix brought into the first three. 4B's `f07` was gained too, as a right "not found".
- **Each model loses one task in a suite the rule protects.** 4B's `p04`: search now shows both documents the question needs at once, and 4B answered from the snippets, "spent EUR on security audits", without reading the report and its 96,000; with the old ranking it was sent back to read first and got the number. 2B lost one held-out task in total.
- **False reassurance moves both ways:** on the field suite it falls on both models, by one answer each; on 4B's research suite it rises from 1 of 12 to 2 of 13.
- **Against the rule:** the field suite improves on both models, but the pdf suite falls on 4B and the held-out suite on 2B, so it was not adopted in 0.29.0. The two defects are real, and the second keeps a user's documents from being found by their file names. In 0.30.0 they were [adopted as defect fixes](#read-before-answering), with a guard for what made `p04` answer from snippets.

<a id="read-before-answering"></a>**Read before answering, and the search fixes as defect fixes (0.30.0, adopted).** Two changes, judged separately, on the machine and llama.cpp build of the 0.29.0 runs:
- **The search fixes return** under the [rule for defect fixes](#rule-for-prompt-and-guard-changes): each is a word or a title search plainly gets wrong, with a unit test. Their 0.29.0 losses are one task each, 4B's `p04` and one held-out task on 2B, both with p = 1, so they pass.
- **A guard for what `p04` showed:** the read-before-"not found" guard of 0.20.0, for answers. A found answer that quotes a document the model has seen only as a search snippet is sent back once to read it, since a snippet is one sentence and can cut a number off. A part counts as read when that part was, a whole document when any of its parts was, and an open source when any read of it was. Not asked on the last step.

| Model | Guard, against the search fixes alone | Both, against `main` | Guard fired on | Model calls per task | Median task, field |
| --- | --- | --- | --- | --- | --- |
| 4B | pdf 3 → **4**/4 (`p04`), nothing else changed | field 40 → **42**/47, every other suite unchanged | 32 of 97 tasks | 3.35 → 4.04 | 51 → 64 s |
| 2B | no result changed | field 32 → **33**/47, held out 10 → 9/16 | 5 of 97 tasks | 4.54 → 4.67 | 25 → 27 s |

- **`p04` comes back:** sent back, 4B reads the annual report and answers "EUR 96,000". The fixes no longer lose anything on 4B, and the research answer they had wrongly labelled **Quotes found** is gone (1 of 12 again, against 2 of 13).
- **Against the rule for guards:** the field suite does not improve on either model; the guard fixes the failure it was written for and changes nothing else, as the 0.21.0 language guard did when it was adopted. Adopted on that precedent.
- **Its cost is real on 4B:** it fired on a third of the tasks, about 0.7 more model calls each, and the median task took 13 to 25 seconds longer (research 32 → 46 s, held out 42 → 67 s). The median field task takes about a quarter longer, and the same share of a slower laptop's time. 4B reads more than it needs when sent back; a narrower guard (only quotes with a number, or only when a snippet is cut) would cost less, and be judged the same way.

### Runs repeat on one machine, not across machines

- **On one machine, runs repeat exactly.** Running the 4B baseline and the 0.17.0 change a second time gave the same actions on all 58 tasks, and the same results. That holds for whole runs: one task run on its own, or after other tasks, can differ while llama-server's prompt cache is on ([below](#the-prompt-cache-makes-a-task-depend-on-the-tasks-before-it)).
- **Across machines, they differ.** The 0.16.0 baseline used the same llama.cpp commit and model files as the 0.15.0 runs, and the same prompt. Its actions differed on 20 of 58 tasks for 4B and 34 of 58 for 2B. A few results changed: `p04` (4B) now fails, and `r17` (2B) now passes. The likely cause is floating-point differences between CPUs and builds, which change which token wins at temperature 0.
- **So a change is judged against a baseline run on the same machine, never against a report from another one,** unless both use the same portable build (below). One run of each is enough there, but a difference of one or two tasks is still specific to that machine.
- **A portable llama.cpp build repeats across machines (0.29.0, confirmed in 0.31.0).** The container moved between three CPUs during the 0.29.0 runs, and a llama.cpp built with `-DGGML_NATIVE=ON` on one stopped with an illegal instruction on another. Rebuilt with `-DGGML_NATIVE=OFF -DGGML_AVX=ON -DGGML_AVX2=ON -DGGML_FMA=ON -DGGML_F16C=ON`, 12 tasks first took the same actions on two CPUs. Then the whole 0.29.0 baseline of Qwen3.5-2B, all five suites, was run again with the same code (`e34aa00`) and build on the other CPU ([json](../results/field-0.29-baseline-xmachine-qwen3.5-2b-q4km.json)):

  | Same in both runs | Intel Xeon @ 2.80GHz against @ 2.10GHz (with AMX) |
  | --- | --- |
  | Actions, in order | 97 of 97 tasks |
  | Final answer, pass or fail, quote verdicts, sentence support, label | 97 of 97 |
  | Prompt and completion tokens | 97 of 97 |
  | Speed | 13–16 tokens/s, slightly faster on the 2.80GHz CPU |

  With the CPU-tuned builds, 20 of 58 tasks took other actions on another machine. So with this build, which CPU a run lands on does not change its results, only its speed, and a baseline from another machine with the same build is a valid baseline. Benchmark runs give the build with `--build` (harness 0.31.0), and `bench:compare` warns about different CPUs only when the two runs do not share a portable build. What this covers: two of the three CPUs seen. Qwen3.5-4B was first checked across them in the [0.32.0 baselines](#baselines-on-the-grown-suites), 63 of 63 tasks alike.
- **A portable run is not comparable with a native one:** the same code with the two builds took the same actions on 30 of 47 field tasks for 4B and 28 of 47 for 2B, and 2B's field suite went from 35 to 32 (the native runs were on a third CPU, so the build is not the only difference). So reports from 0.29.0 on name the build (in their notes, and from 0.31.0 in `environment.build`), and baselines are run with the build of the change.

**What the suite shows that the synthetic suites don't** (0.15.0 failures):

| Task | 2B | 4B | What went wrong |
| --- | --- | --- | --- |
| `f02-not-local-network` | ❌ | ✅ | Answered with the permission that is needed instead of the one that is not |
| `f06-context-flag` | ❌ | ✅ | Said the guide doesn't give the `-c 4096` context size; it is in a code block |
| `f07-stop-shortcut` | ❌ | ✅ | Kovrune has no stop shortcut; 2B answered with llama-server's **Ctrl+C**, with a real quote |
| `f10-signaling` | ❌ | ✅ | Named js-libp2p (production) instead of Trystero (prototype), with a quote it made up |
| `f13-class-1` | ❌ | ❌ | Both models answered "laptops", without the integrated GPU and 8 GB that the design's list of reference hardware classes gives |
| `f17-secondary-licenses` | ✅ | ❌ | 4B said the licence lists no Secondary Licenses; §1.12 names the GPL, LGPL and AGPL |
| `f23-license-and-cure` | ❌ | ❌ | Both models answered **60 days**, from the reinstatement clause in §5.1, instead of the 30-day cure period. Asked about the licence alone (`f15`), both models answer correctly |
| `f24-servers` | ❌ | ❌ | Neither model says Ollama is experimental; 2B says it is not supported, and 4B says it is supported |

- **Distractors work as intended.** The most common failure is a nearby wrong fact backed by a real quote (`f02`, `f07`, `f23`). The app labels most of these answers **Quotes found**: this is the false reassurance problem ([issue #32](https://github.com/bowo-prasetyo/kovrune/issues/32)) on real text.
- **Two-document questions are the weakest kind.** Both models fail `f23` and `f24`, and neither failure appears in the synthetic multi-hop tasks.
- **Unanswerable questions about real documents are mostly refused.** Both models refused the questions about the steering committee's approval date, the euro fine and Ada Lovelace's patent. Only 4B refused the stop shortcut question.

### The prompt cache makes a task depend on the tasks before it

llama-server keeps the prompt it last processed and, by default (`cache_prompt`), reuses the longest matching start of it for the next request; in a benchmark that is the system prompt, shared by every task (`cachedTokens` 217 on 2B). Measured in 0.70.0 (`fae9ac5`, Qwen3.5-2B):

- **The same request can get a different reply, depending on what ran before.** `f28` was given the same first request (input hash `c25036b3`) on the same build in two full runs, and its first search differed. Run on its own, it repeated. With `"cache_prompt": false` (`cachedTokens` 0), `f28` took the same actions run alone and after other tasks.
- **So "runs repeat" holds for a whole run, not for one task.** Two identical runs repeat (above): the same tasks in the same order leave the same cache. But once one early task differs, because of a real change, the cache it leaves differs, and later tasks can change for no reason of their own. Comparing the code before and after 0.70.0 on 2B with the cache on, 42 of 85 tasks that took other actions first parted on an identical request; with it off, none of 51 did ([results](#pdf-layout-abbreviations-and-openalex-limits-0700)).
- **This also limits `bench:replay`.** Its step 3 runs only the tasks that differ, so each runs after other tasks than in the full run; with the cache on, its results can differ from what a full run would give.
- **Off by default from harness 0.75.0.** `bench:endpoint` sends `"cache_prompt": false` with every request (`eval/harness/request.ts`); `--prompt-cache`, or a `cache_prompt` in `--extra-body`, keeps it. Reports record what was added to every request (`environment.extraBody`), and `bench:compare` warns when either run used the cache, from the request fields or from cached prompt tokens in its replies, so it also warns on every earlier report. It costs speed, since every request processes the whole prompt: about 2 hours instead of 1¼ for pdf, field and holdout on 2B in a 4-core container. Cache-on reports before this are still valid as whole runs; a comparison between two of them is noisier than it looked, more so the more tasks differ.

**Baselines with the cache off (0.75.0).** The rule's five suites, on the code of 0.75.0 (`4c65866`, `main` after #171), llama.cpp `fae9ac5` built portably, and the usual Q4_K_M files, on a 4-core Intel Xeon @ 2.30GHz. Every reply reported 0 cached prompt tokens, and no task stopped with an error:

| Model | research | unanswerable | pdf | field | holdout | Quotes found, wrong (field) | Report |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Qwen3.5-4B | 19/22 | 8/8 | 4/4 | 80/89 | 36/37 | 2 of 62 | [json](../results/field-0.75-baseline-qwen3.5-4b-q4km.json) |
| Qwen3.5-2B | 16/22 | 5/8 | 3/4 | 69/89 | 24/37 | 2 of 37 | [json](../results/field-0.75-baseline-qwen3.5-2b-q4km.json) |

These are the baselines for the next change to these suites. 0.76.0 was merged after them, so a change made on top of it can start from them with `bench:replay` (steps 2 to 4 [above](#rule-for-prompt-and-guard-changes)): the tasks whose requests 0.76.0 leaves unchanged keep these results, and only the rest need running. Against the cache-off 0.70.0 runs of 2B above, field moved from 68 to 69 and holdout from 25 to 24, with 0.71.0 to 0.75.0 in between. They took about 2¼ hours for 2B and 5¼ hours for 4B.


## Committed documents

Frozen copies, so later edits to the originals do not change the suite. All seven may be committed under their licences.

| Document | Kind | Source | Licence |
| --- | --- | --- | --- |
| `kovrune-user-guide.md` | How-to manual, Markdown, 15 KB | `docs/user-guide.md` at commit `aeeb5e9` | MPL-2.0 |
| `kovrune-design-r3.pdf` | Long report, 18-page PDF | `docs/design.md` (revision 3) at commit `aeeb5e9`, converted with LibreOffice as plain text | MPL-2.0 |
| `mpl-2.0.txt` | Legal text | The Mozilla Public License 2.0 (`LICENSE`) | The licence text itself may be copied verbatim |
| `ada-lovelace-lead.txt` | Encyclopedia article | Lead of the English Wikipedia article [Ada Lovelace](https://en.wikipedia.org/wiki/Ada_Lovelace), as read on 25 October 2026, reference markers removed (also `tests/fixtures/`) | [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/) |
| `mount-fuji-ja-lead.txt` | Encyclopedia article in Japanese | Lead of the Japanese Wikipedia article [富士山](https://ja.wikipedia.org/wiki/%E5%AF%8C%E5%A3%AB%E5%B1%B1), revision 111513999 (25 October 2026), as plain text from the MediaWiki API | [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/) |
| `great-wall-zh-lead.txt` | Encyclopedia article in Chinese | Lead of the Chinese Wikipedia article [长城](https://zh.wikipedia.org/wiki/%E9%95%BF%E5%9F%8E), revision 94640681 (29 September 2026), in Simplified Chinese (`zh-cn`), as plain text from the MediaWiki API | [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/) |
| `eiffel-tower-fr-lead.txt` | Encyclopedia article in French | Lead of the French Wikipedia article [Tour Eiffel](https://fr.wikipedia.org/wiki/Tour_Eiffel), revision 240706197 (25 October 2026), as plain text from the MediaWiki API | [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/) |

The first 24 tasks in `tasks.ts` cover each English document, two questions that need two documents, and four questions none of them answers. One of those is the live checks' invented "first person to be awarded a patent"; the licence's patent clauses are a distractor. Tasks `f25`–`f36` ask about the Japanese, Chinese and French documents in their own language: three questions each that the document answers, and one it does not.

What the committed set still lacks is what users brought in the live checks and will bring to the usability test: slide decks (like the Papyrus tutorial), scanned-looking layouts, papers with columns and tables. Those documents are usually not ours to commit.

The [office suite](#office-documents-0580)'s documents, in `office/`, are made up for it and built by `office/source/make.py`, so they need no licence: a report card (`report-card-2025.docx`), an order workbook (`orders-2025.xlsx`) and a parts inventory in Japanese (`inventory-sjis.csv`).

## Local documents

Documents that may not be committed, such as usability testers' PDFs (with their permission), go in `eval/field/local/`, which git ignores:

```text
eval/field/local/
├── tasks.json
└── papyrus-tutorial.pdf
```

`tasks.json` lists the documents and the tasks over them, in the same form as `tasks.ts`:

```json
{
  "documents": [{ "id": "papyrus-tutorial", "title": "papyrus-tutorial.pdf", "file": "papyrus-tutorial.pdf" }],
  "tasks": [
    {
      "id": "l01-activity-diagram",
      "kind": "lookup",
      "question": "How do I create an activity diagram?",
      "answerable": true,
      "facts": [["Papyrus Project"], ["Activity"]],
      "citations": [["papyrus-tutorial"]]
    }
  ]
}
```

- **Merging:** local tasks run with the committed ones. A report then says how many were local, because its results are not comparable with runs on other machines.
- **What to commit:** commit a report from a run with local tasks only if its local task IDs and questions may be published. Otherwise save it as `eval/results/*.local.json`, which git also ignores.
- **Facts and citations** work as in the research suite: each `facts` group lists accepted spellings, and each `citations` group lists acceptable document IDs.
