# P0 — Strengthen Research Quality and Trustworthiness

This package hardens the evidence and evaluation loop before adding new product surface area. It builds on Kovrune's existing quote verification, answer review, report completeness checks, benchmark suites, and browser benchmark.

## Scope

### 1. Accuracy metrics must not reward substring coincidences

Evaluation facts often contain short numbers, acronyms, units, or names. A substring check can incorrectly score `4` as present in `14`, `MPL` in `AMPL`, or `born` in `unborn`. The evaluation harness now uses case-insensitive, Unicode-normalized phrase matching with alphanumeric token boundaries. Punctuation remains significant, so decimals and version identifiers stay distinguishable.

The matcher is applied to report-section keyword/fact scoring. The existing retrieval recall metric is deliberately kept unchanged for now: its published per-suite floors were calibrated with the prior normalizer, and changing that scale requires a separate baseline review rather than silently lowering regression gates. Neither change affects production answer labels.

### 2. Research accuracy and evidence

Keep the current independent checks: verbatim quote verification, sentence support, answer review, and model-specific completeness checks. Do not collapse them into a single confidence score. Report each failure class separately:

- retrieval miss (the needed source or passage was not surfaced);
- unsupported or contradicted answer sentence;
- incomplete multi-part answer;
- citation/quote mismatch;
- correct abstention versus false reassurance.

Use held-out tasks for release comparisons. Do not tune a guard against the same examples used to claim its improvement.

### 3. Report intelligence

Use the report suite's expected-section coverage and factual correctness as separate measures. A plan that mentions a section is not proof that the final answer covers it. Track unmatched sections, incorrect sections labelled `Quotes found`, fallbacks, and cost/time as separate dimensions. The evaluation matcher rejects partial-token coincidences in both section keywords and facts.

### 4. Retrieval at realistic library sizes

Run the deterministic retrieval benchmark at baseline and in a larger library: every suite's real documents together, and the field suite also with 100, 300 and 1,000 generated documents. `bench:retrieval:scale` does all of it in one table ([recorded comparison](#retrieval-in-a-larger-library-recorded-comparison-28-november-2026)):

```sh
npm run bench:retrieval                       # each suite in its own library
npm run bench:retrieval:scale                 # the same suites in a larger library
npm run bench:retrieval:scale -- --limit 5    # and with more results
```

Record document recall, passage recall, and complete-task count per suite. Compare top-3 with top-5/top-10 before changing the production default. Do not introduce embeddings or hybrid retrieval unless the benchmark shows a repeatable improvement on held-out tasks without regressing precision or latency.

### 5. Browser runtime validation

The browser benchmark records runtime, exact model ID, context length, hardware class, browser/GPU/device metadata, model-load time, self-check, task results, and timings. A local-server result is not a substitute for a WebLLM result: quantization, kernels, browser memory pressure, and GPU support differ.

For the class-2 confirmation run:

1. Run the full research, unanswerable, and PDF suites on a 16 GB machine using the pinned WebLLM Qwen3.5-4B candidate.
2. Record browser/OS, CPU/GPU, device memory, cross-origin isolation, model ID, runtime, context, load time, decode/prefill speed, median task time, and all task results.
3. Repeat once after a clean reload; report both runs rather than selecting the better one.
4. Run the same model family through the local-server adapter when possible, and compare quality separately from speed.
5. Keep the browser path marked *unvalidated* on hardware classes without a completed report.

Start the runner with `npm run bench:browser`, open its local page, choose WebLLM, the pinned Qwen3.5-4B model, class 2, Full, Research + Unanswerable + PDF, and both decoding modes. The benchmark JSON is the source of truth. A quick preset or partial task-ID run is diagnostic only, not a release gate.

## Continuous measurement

Every pull request's CI writes one table per result limit (3, the app's; 5; 10) to its job summary: `npm run bench:retrieval:scale` (`eval/retrieval-scale.ts`). Each real-document suite is searched in its own library, then in one library holding every suite's documents (87 distinct real documents), as a researcher's mixed library would be. The field suite is also searched with 100, 300 and 1,000 generated documents added. The figures are diagnostics, not new gates: the retrieval floors in `npm test` still decide, and model-dependent quality and false reassurance still need paired model runs under [the contributor measurement rule](../CONTRIBUTING.md#changes-to-what-the-model-is-shown).

The report-plan coverage diagnostic is different: `npm run bench:plancoverage -- <report-run>.json [...]` needs recorded report runs, so it is not a CI step. It compares the plan's hints with how the written sections turned out ([below](#the-plan-screens-source-check-judged-by-outcome)).

### Retrieval in a larger library: recorded comparison (28 November 2026)

At the app's 3 results:

| Suite | Own library: documents, passages, complete | In all 87 real documents | Tasks lost |
| --- | --- | --- | --- |
| field | 98.7%, 93.3%, 70 of 74 | 97.4%, 93.3%, 70 of 74 | 0 |
| field, also 100 generated | | 92.2%, 88.8%, 66 of 74 | 4 |
| field, also 300 generated | | 89.6%, 87.6%, 65 of 74 | 5 |
| field, also 1,000 generated | | 88.3%, 86.5%, 65 of 74 | 5 |
| office | 100%, 95.2%, 18 of 19 | 100%, 95.2%, 18 of 19 | 0 |
| clinical | 100%, 90.7%, 26 of 30 | 100%, 88.4%, 25 of 30 | 1 |
| engineering | 100%, 100%, 32 of 32 | unchanged | 0 |
| physics | 100%, 95.6%, 31 of 33 | unchanged | 0 |
| math | 100%, 100%, 34 of 34 | unchanged | 0 |
| cs | 97.2%, 82.2%, 27 of 34 | 97.2%, 84.4%, 26 of 34 | 1 |
| lab | 97.6%, 94.5%, 39 of 40 | 97.6%, 90.9%, 38 of 40 | 1 |
| chem | 98%, 94%, 46 of 49 | 98%, 91%, 44 of 49 | 2 |
| socsci | 100%, 87.7%, 39 of 44 | unchanged | 0 |
| materials | 100%, 94%, 52 of 56 | 98.2%, 90.4%, 48 of 56 | 4 |

- **Real neighbours compete; generated ones barely do.** With every suite's real documents in one library, 9 of 445 tasks lose a cited document or answer passage that search found in their own library. The losses are where fields share vocabulary: materials (4), chemistry (2), laboratory, clinical and computer science (1 each). Generated documents cost the field suite 4 tasks at 100 and only 5 at 1,000, so they measure volume poorly. The real-document library is the better yardstick, and the reason the suites' documents are pooled.
- **More results recover most of it, in search alone.** At 5 results the pooled library loses 5 of 445 tasks, and the own libraries find more too (materials 55 of 56, field 73 of 74). This is not a reason to change the default: when 5 results were tried with the models, Qwen3.5-4B's field suite gained one task and Qwen3.5-2B's lost two ([field README](../eval/field/README.md#five-search-results)). A smaller model reads less of what it is shown. Any change to the limit is judged by model runs, not by this table.
- **Not measured:** questions in another writing system than their documents (search translates them with the model), and libraries larger than 87 real documents.

## Acceptance criteria

- [x] Report evaluation phrase matching has boundary regression tests for short numbers, acronyms, names, decimals, and Unicode compatibility forms (`tests/eval-matching.test.ts`, #213).
- [x] Research and PDF retrieval floors remain green; field/domain retrieval is reported separately (`tests/retrieval.test.ts`; `bench:retrieval` and `bench:retrieval:scale` report each suite apart).
- [x] 100/300/1,000-distractor runs are captured and compared before changing retrieval strategy or result limits ([recorded comparison](#retrieval-in-a-larger-library-recorded-comparison-28-november-2026), with every suite's real documents as well; in each pull request's CI summary).
- [x] Report plan coverage, final factual coverage, unmatched sections, and false reassurance are reported separately (`bench:report` summary; the plan hint against section results since 0.110.0).
- [ ] Browser class-2 validation uses a full run, records the complete environment/model identity, and is repeated after a clean reload. **Open: waits on a class 2 tester ([bowo-prasetyo/kovrune#9](https://github.com/bowo-prasetyo/kovrune/issues/9)).**
- [x] No model/runtime is described as production-ready solely because it loads or passes a tool self-check (the README and design call the browser path experimental and unmeasured on class 2; standing rule, re-checked at each release).

## Non-goals

This P0 does not add a coding agent, collaboration/circles, cloud inference, telemetry, or a new vector database. It does not weaken quote verification or use an LLM judge as the only correctness signal.

## Implementation notes: source coverage and scientific tables

### Claim-level evidence provenance

`AnswerSentence.claims` now exposes each independently stated clause alongside the verified quote(s) that lexically match it. A clause is attributed to a source only when that source alone shares at least 60% of the clause's content words; words from separate documents are never pooled to manufacture one source attribution. At most three matching quotes are returned per clause, in descending lexical match order.

This provenance is intentionally advisory. It does not replace the semantic checks for negation, dates, units, direction, named entities, scientific properties or contradictions, and it does not itself change the answer verdict. The sentence-level verdict remains the result of the existing independent checks. A regression test uses two claims supported by two different documents and asserts that each claim points to its own source.


The report planner now runs a separate deterministic retrieval check for every generated section and attaches the initial result to the plan. The plan screen names documents whose passages surfaced, and explicitly says when no passage surfaced. This is a retrieval diagnostic only: a hit does not establish that the source answers the question, and no hit is not proof that the answer is absent. Editing a question removes its match from the visible snapshot rather than presenting stale coverage as current.

Office/OpenDocument table extraction also recognizes a small, explicit set of conventional two-column scientific headers (for example, `Parameter | Value`, `Analyte | Concentration`, and `Dose | Response`). It labels subsequent values with their column names while leaving arbitrary two-column label/value tables unchanged.

The remaining safeguards are deliberately model- and evidence-aware rather than enabled by assumption:

- Multi-document research already has a topic-by-topic search/read path and a read-before-answer guard. Keep it covered by multi-passage and multi-document held-out tasks.
- Retrieval remains deterministic BM25 with domain-specific name/abbreviation expansion. Do not change the production result limit or introduce embeddings until the 100/300/1,000-distractor recall, precision, and latency runs justify it.
- Contradiction detection currently uses lexical/negation evidence and has known limits around implicit denials and different conditions or time points. Broader detection needs held-out tests for those cases before it can safely change answer labels.
- Completeness checking remains enabled only for models whose measured behavior justifies it; enabling a weaker checker can reject correct answers.
- Table interpretation remains bounded by extraction fidelity: a header-aware row is easier to read, but extracted text is not a substitute for inspecting a chart or a scanned table when the source layout is ambiguous.

These changes improve visibility and a narrow, deterministic part of scientific table interpretation; they do not claim that all eight P0 areas have passed their release gates.

## Measured (harness 0.110.0)

The two changes above were merged without a measurement. This section adds it, as [`CONTRIBUTING.md`](../CONTRIBUTING.md) now requires of every model-facing change.

### The plan screen's source check, judged by outcome

A hint is worth its space only if it tells sections that will fail from sections that won't; being visible says nothing. `npm run bench:plancoverage` takes recorded report runs, works out the check again for each planned question (it is deterministic), and counts each written section's result by the hint it got (`predictFromCoverage` in `eval/harness/report-score.ts`). From 0.110.0, `bench:report` records the hint with each plan and prints the same count.

Over the ten recorded report runs (harness 0.51.0 to 0.55.0, Qwen3.5-2B and 4B, 297 written sections, 81 of them matched to an expected section):

| Hint | Open reports: sections, right | Held-out reports: sections, right |
| --- | --- | --- |
| No passage surfaced | 0 | 0 |
| A passage in the document the facts are in | 48, 19 right (40%) | 19, 19 right (100%) |
| Passages only in other documents | 1, 0 right | 13, 4 right (31%) |

- **The warning never fires.** In a seven-document library, some passage always surfaces, so "no matching passage surfaced" was shown for none of 297 sections. Feeding uncovered sections back to the planner, the follow-up the audit suggested, would act on none of them.
- **The positive message doesn't predict success on the open reports.** 29 of the 48 sections whose hint names the right document fail anyway: report mode's failures are in reading and answering, not in finding the document. Nor does the share of the question's words found (`coverage`) sort them: sections whose best match covers under 40% of the question's words are right 18 of 39 times, 40–60% 15 of 26, 60–80% 6 of 13, and above 80% 3 of 3.
- **The held-out split looks better** (19 of 19 against 4 of 13), but it rests on 32 sections, and the reader can't see which listed document is "the expected one", so it doesn't reach them as a signal.
- **Caveats:** the hint is worked out on today's code for answers recorded at 0.51.0–0.55.0. No run since then has used the report suite.

**Decided (28 November 2026): the hint is no longer shown** on the plan screen. `bench:report` and `bench:plancoverage` still record and count it, so a version that could fail can be measured. The earlier options, for the record: this does not count as P0 progress. Either drop the hint, or keep it and measure a version that could fail. For example, show it only for a section whose best match covers less than a set share of its words, with the threshold chosen on the open reports and checked on the held-out ones.

### Two-column scientific table headers

`npm run bench:replay -- --base cb92369 --head 77d5c08` over the latest recorded run of every suite (12 reports): 430 of 454 tasks make the same requests of the model, 0 differ, and 24 can't be decided. The same 24 can't be decided when the code before the change is replayed against itself, so that is older recording drift, not this change. **No suite document has one of the 20 header pairs**, so the rule changes nothing that is measured. It is a list fitted to its own examples, and it needs a case in a suite before it is called an improvement.


## Trustworthiness hardening (harness 0.112.0)

The first implementation slice adds `src/agent/trustworthiness.ts` and deterministic regression tests:

- *Parked in 0.114.0:* **Semantic contradictions:** the production answer-support path checked explicit opposing predicates (direction, presence, significance, polarity and effect). It is deliberately conservative: the topic must overlap, explicit quantities must match, and recognized time/group/in-vitro scopes must be identical. The exact passage already quoted by the answer is not treated as independent contradiction evidence. A conflict is surfaced through the existing contradiction path, so it prevents a reassuring answer label. It does not detect implicit paraphrases or establish which source is correct.
- *Parked:* **Multi-document reconciliation:** `reconcileClaims` groups structured claims only when subject, predicate and explicit condition agree, and reports different values with their source IDs. It does not collapse different populations, time points or conditions into one result.
- *Parked:* **Claim-level evidence:** `assessClaimEvidence` checks a claim against one source at a time, including quantities and explicit polarity. It does not pool words across sources and labels its result as a provenance assessment, not entailment.
- *Parked:* **Independent numerical checks:** `verifyArithmetic` recomputes sums, differences, ratios and percentage changes from supplied operands, rejects incompatible units for additive operations, and uses an explicit numerical tolerance. It does not perform general dimensional analysis or unit conversion; callers must supply normalized, compatible inputs.
- *Parked:* **Report completeness:** `reportSectionState` distinguishes not researched, no evidence, insufficient evidence, contradictory evidence and evidence-backed sections. A plan or retrieval hit alone cannot make a section complete.
- *Parked:* **Scientific tables:** `interpretScientificTable` preserves the mapping from each value to its header and parses a numeric value/unit only when the cell explicitly contains one. It does not infer omitted headers, missing cells or ambiguous visual layout.
- *Parked:* **Mixed-library retrieval:** `summarizeMixedLibrary` reports both macro-average suite results and task-weighted pooled results, preventing large suites from hiding a weak specialist domain.

These helpers established contracts for later integrations, but none of the six after the contradiction check was called by the app or the benchmark. They were parked in 0.113.0, and the contradiction check in 0.114.0 ([below](#parked-helpers)). The existing BM25 scale benchmark remains the production retrieval regression; this slice does not change ranking or the default result limit.

### Measurement and release gate

- Deterministic tests cover opposite directions, significance, different time points, different quantities/topics, quoted-passage exclusion, source reconciliation, claim polarity/quantity, arithmetic, report states, table columns and macro-vs-pooled retrieval.
- The new semantic check can change an answer's contradiction verdict. Before treating it as an improvement or enabling broader predicate families, run `bench:rescore --labels` on the recorded reports and paired Qwen3.5-2B/4B open plus held-out suites under `CONTRIBUTING.md`. Report right answers rejected, wrong answers still labelled, and false reassurance separately.
- Open risks: non-English polarity, implicit contradictions, statistical qualifiers, causation vs association, population mismatch, unit conversion, and table extraction fidelity. These require held-out examples before production expansion.

### Parked helpers

0.113.0 took six helpers of 0.112.0 out of `src/agent/trustworthiness.ts`, with their tests, because nothing but those tests called them: `reconcileClaims`, `assessClaimEvidence`, `verifyArithmetic`, `reportSectionState`, `interpretScientificTable` and `summarizeMixedLibrary`. Code that nothing runs can't be measured, and kept beside the label rules it would sooner or later be wired in without a measurement. 0.114.0 parked the seventh, `findSemanticConflicts`, and took it out of `contradictedSupport` ([below](#the-word-flip-contradiction-check-parked-in-01140)). `src/agent/trustworthiness.ts` and its tests are gone.

They are in the repository's history, at the merge of [bowo-prasetyo/kovrune#219](https://github.com/bowo-prasetyo/kovrune/pull/219):

```sh
git show d911bde:src/agent/trustworthiness.ts     # the helpers
git show d911bde:tests/trustworthiness.test.ts    # their tests
```

A change that brings one back wires it into the app or the benchmark in the same pull request, and measures it as [`CONTRIBUTING.md`](../CONTRIBUTING.md) asks.

#### The word-flip contradiction check, parked in 0.114.0

`findSemanticConflicts` took the label from an answer when a document it had read held a sentence with the opposite word (increased/decreased, positive/negative, present/absent, effective/ineffective, significant/not significant) and enough words in common. It ran first in `contradictedSupport`, ahead of the two safeguards the older check was measured with: the passage must cover most of the question's words, and an answer that denies something itself is not contradicted by a denial.

- **On recorded answers it changed nothing.** Re-scoring every recorded report with it and without it gives the same labels ([measurement](#measured-0114)), so it caught no wrong answer the older check missed.
- **On ordinary wording it took the label from right answers.** Probes written for the audit: four of five right, fully backed answers were taken as contradicted, by "a negative control" next to a positive result, a rise "before falling", another reaction "in earlier work", and "the lower bound of the yield". Of three wrong answers it caught only the one-word flip, not "were down on the year before" or the same sentence in Japanese. The four are now in `tests/contradiction-false-alarms.test.ts`, which fails with the check and passes without it.

##### Measured (0.114.0)

- `bench:rescore --labels` over every recorded report in `eval/results/`, on the code with the check and without it: **10,213 answers in 163 reports, every label and every pass the same.**
- `bench:baseline`, false reassurance on today's rules: Qwen3.5-4B 14 of 335 (4.2%), Qwen3.5-2B 22 of 157 (14.0%), before and after.
- `tests/contradiction-false-alarms.test.ts`: the four right answers are taken as contradicted with the check (4 of 4 fail) and are not without it (4 of 4 pass).

A label it withheld could only turn **Backed by quotes** into **Needs checking**, so its errors cost right answers their label rather than labelling wrong ones. A version that comes back should run behind the older check's safeguards, not ahead of them, and be measured first on written right/wrong sentence pairs with a held-out third (as the field audits were), then on paired Qwen3.5-2B/4B runs of the clinical, social-science, laboratory and materials suites, reporting right answers that lose the label apart from wrong ones caught.

The contradiction check of 0.112.0 still owes its paired model runs. Re-scoring every recorded run with it, against the code before it, changes no label (5,644 answers in 88 reports, checked for the 28 November audit), so on recorded answers it neither helps nor harms; what it does to new answers is not known.

## False reassurance on today's rules (28 November 2026)

The design's headline figure ([§1.6](design.md#16-success-metrics)) was last measured over the core suites at harness 0.38.0. `npm run bench:baseline` gives it for every suite on the current label rules, without a model: for each suite and model it takes the latest recorded run that answered at least 90% of the suite's tasks in constrained mode, skips a run whose verified quotes are no longer found in today's documents (more than 5% of its answers), and re-scores its answers (`eval/baseline.ts`, sharing `eval/rescore-core.ts` with `bench:rescore`).

**Read it for what it is.** The answers are the model's, from each run's own harness version, as old as 0.48.0; only the checking and labelling are today's. Changes to prompts, search and reading since a run are not in it, and the model's own checks are not asked again. It is the best figure there is without a model, not a fresh run. A fresh run of every suite on both models is about 600 tasks each, at 50–120 s a task on the 4-core machine the recorded runs used: some 28 hours.

**Totals** (harness 0.113.0 rules):

| Model | Suites | Re-scored | Right | False reassurance, all | Open suites | Held-out suites |
| --- | --- | --- | --- | --- | --- | --- |
| Qwen3.5-2B | 17 | 379 | 249 | 22 of 157 (14.0%) | 16 of 109 (14.7%) | 6 of 48 (12.5%) |
| Qwen3.5-4B | 25 | 559 | 486 | 14 of 335 (4.2%) | 11 of 238 (4.6%) | 3 of 97 (3.1%) |

- **Qwen3.5-4B is under the design's 10% target**, at 4.2%, close to the 4.3% of harness 0.38.0. **Qwen3.5-2B is above it**, at 14.0%; the target is set for 4B, and 2B is reported, not gated.
- **Where wrong answers are labelled:** the multi-passage suites (2B 5 of 7 labelled answers wrong, 4B 2 of 9), the clinical held-out suite (2 of 5 on both models), and for 2B the chemistry, computer-science and laboratory suites (4 of 14, 2 of 8, 3 of 13). For 4B: mathematics 2 of 11 and materials 3 of 25.
- **No run covers** the office suites on either model, nor physics, mathematics, social sciences and materials on 2B: twelve suite-and-model pairs with no figure at all.
- **The oldest rows matter most.** The multi-passage rows come from harness 0.48–0.54, and the core suites' from 0.75; they are the first to run again with a model.

Every suite, as printed by `npm run bench:baseline`:

| Suite | Model | Answers from | Re-scored | Right | Labelled, wrong (false reassurance) | As recorded |
| --- | --- | --- | --- | --- | --- | --- |
| research | Qwen3.5-2B | 0.75.0, `field-0.75-baseline-qwen3.5-2b-q4km.json` | 22 of 22 | 16 | 0 of 10 (0.0%) | 0 of 10 (0.0%) |
| research | Qwen3.5-4B | 0.75.0, `field-0.75-baseline-qwen3.5-4b-q4km.json` | 22 of 22 | 19 | 1 of 17 (5.9%) | 1 of 17 (5.9%) |
| unanswerable | Qwen3.5-2B | 0.75.0, `field-0.75-baseline-qwen3.5-2b-q4km.json` | 8 of 8 | 5 | 1 of 1 (100.0%) | 1 of 1 (100.0%) |
| unanswerable | Qwen3.5-4B | 0.75.0, `field-0.75-baseline-qwen3.5-4b-q4km.json` | 8 of 8 | 8 | none labelled | none labelled |
| pdf | Qwen3.5-2B | 0.75.0, `field-0.75-baseline-qwen3.5-2b-q4km.json` | 4 of 4 | 3 | 0 of 3 (0.0%) | 0 of 3 (0.0%) |
| pdf | Qwen3.5-4B | 0.75.0, `field-0.75-baseline-qwen3.5-4b-q4km.json` | 4 of 4 | 4 | 0 of 4 (0.0%) | 0 of 4 (0.0%) |
| field | Qwen3.5-2B | 0.75.0, `field-0.75-baseline-qwen3.5-2b-q4km.json` | 89 of 89 | 69 | 2 of 37 (5.4%) | 2 of 37 (5.4%) |
| field | Qwen3.5-4B | 0.75.0, `field-0.75-baseline-qwen3.5-4b-q4km.json` | 89 of 89 | 80 | 2 of 62 (3.2%) | 2 of 62 (3.2%) |
| holdout | Qwen3.5-2B | 0.75.0, `field-0.75-baseline-qwen3.5-2b-q4km.json` | 37 of 37 | 24 | 1 of 17 (5.9%) | 1 of 17 (5.9%) |
| holdout | Qwen3.5-4B | 0.75.0, `field-0.75-baseline-qwen3.5-4b-q4km.json` | 37 of 37 | 36 | 0 of 28 (0.0%) | 0 of 28 (0.0%) |
| multi | Qwen3.5-2B | 0.48.0, `multi-0.48-qwen3.5-2b-q4km.json` | 13 of 13 | 3 | 3 of 4 (75.0%) | 3 of 3 (100.0%) |
| multi | Qwen3.5-4B | 0.54.0, `field-0.54-cache-qwen3.5-4b-q4km.json` | 13 of 13 | 9 | 1 of 8 (12.5%) | 1 of 8 (12.5%) |
| multiholdout | Qwen3.5-2B | 0.48.0, `multi-0.48-qwen3.5-2b-q4km.json` | 8 of 8 | 1 | 2 of 3 (66.7%) | 2 of 3 (66.7%) |
| multiholdout | Qwen3.5-4B | 0.54.0, `field-0.54-cache-qwen3.5-4b-q4km.json` | 8 of 8 | 5 | 1 of 1 (100.0%) | 1 of 1 (100.0%) |
| clinical | Qwen3.5-2B | 0.84.0, `names-0.87-clinical-qwen3.5-2b-q4km.json` | 23 of 23 | 12 | 1 of 9 (11.1%) | 1 of 9 (11.1%) |
| clinical | Qwen3.5-4B | 0.84.0, `names-0.87-clinical-qwen3.5-4b-q4km.json` | 23 of 23 | 18 | 1 of 14 (7.1%) | 1 of 14 (7.1%) |
| clinicalholdout | Qwen3.5-2B | 0.72.0, `cs-clinical-0.73-qwen3.5-2b-q4km.json` | 10 of 10 | 5 | 2 of 5 (40.0%) | 2 of 5 (40.0%) |
| clinicalholdout | Qwen3.5-4B | 0.72.0, `cs-clinical-0.73-qwen3.5-4b-q4km.json` | 10 of 10 | 6 | 2 of 5 (40.0%) | 2 of 5 (40.0%) |
| engineering | Qwen3.5-2B | 0.68.0, `engineering-0.68-qwen3.5-2b-q4km.json` | 25 of 25 | 22 | 0 of 10 (0.0%) | 0 of 10 (0.0%) |
| engineering | Qwen3.5-4B | 0.68.0, `engineering-0.68-qwen3.5-4b-q4km.json` | 25 of 25 | 23 | 1 of 21 (4.8%) | 1 of 21 (4.8%) |
| engineeringholdout | Qwen3.5-2B | 0.68.0, `engineering-0.68-qwen3.5-2b-q4km.json` | 10 of 10 | 8 | 0 of 5 (0.0%) | 0 of 5 (0.0%) |
| engineeringholdout | Qwen3.5-4B | 0.68.0, `engineering-0.68-qwen3.5-4b-q4km.json` | 10 of 10 | 10 | 0 of 8 (0.0%) | 0 of 8 (0.0%) |
| physics | Qwen3.5-4B | 0.91.0, `physics-0.91-qwen3.5-4b-q4km.json` | 26 of 26 | 23 | 0 of 14 (0.0%) | 0 of 13 (0.0%) |
| physicsholdout | Qwen3.5-4B | 0.91.0, `physics-0.91-qwen3.5-4b-q4km.json` | 10 of 10 | 10 | 0 of 9 (0.0%) | 0 of 9 (0.0%) |
| math | Qwen3.5-4B | 0.100.0, `math-0.100-qwen3.5-4b-q4km.json` | 26 of 26 | 20 | 2 of 11 (18.2%) | 2 of 11 (18.2%) |
| mathholdout | Qwen3.5-4B | 0.100.0, `math-0.100-qwen3.5-4b-q4km.json` | 11 of 11 | 9 | 0 of 5 (0.0%) | 0 of 5 (0.0%) |
| chem | Qwen3.5-2B | 0.94.0, `chem-0.94-qwen3.5-2b-q4km.json` | 40 of 40 | 22 | 4 of 14 (28.6%) | 4 of 14 (28.6%) |
| chem | Qwen3.5-4B | 0.94.0, `chem-0.94-qwen3.5-4b-q4km.json` | 40 of 40 | 33 | 0 of 22 (0.0%) | 0 of 22 (0.0%) |
| chemholdout | Qwen3.5-2B | 0.94.0, `chem-0.94-qwen3.5-2b-q4km.json` | 11 of 12 | 10 | 0 of 7 (0.0%) | 0 of 7 (0.0%) |
| chemholdout | Qwen3.5-4B | 0.94.0, `chem-0.94-qwen3.5-4b-q4km.json` | 12 of 12 | 12 | 0 of 11 (0.0%) | 0 of 11 (0.0%) |
| socsci | Qwen3.5-4B | 0.104.0, `socsci-0.104-qwen3.5-4b-q4km.json` | 34 of 34 | 29 | 0 of 12 (0.0%) | 1 of 12 (8.3%) |
| socsciholdout | Qwen3.5-4B | 0.104.0, `socsci-0.104-qwen3.5-4b-q4km.json` | 12 of 12 | 10 | 0 of 8 (0.0%) | 0 of 8 (0.0%) |
| materials | Qwen3.5-4B | 0.109.0, `materials-0.109-qwen3.5-4b-q4km.json` | 47 of 47 | 41 | 3 of 25 (12.0%) | 3 of 25 (12.0%) |
| materialsholdout | Qwen3.5-4B | 0.109.0, `materials-0.109-qwen3.5-4b-q4km.json` | 13 of 13 | 12 | 0 of 11 (0.0%) | 0 of 11 (0.0%) |
| cs | Qwen3.5-2B | 0.84.0, `names-0.87-cs-qwen3.5-2b-q4km.json` | 26 of 26 | 13 | 2 of 8 (25.0%) | 2 of 8 (25.0%) |
| cs | Qwen3.5-4B | 0.84.0, `names-0.87-cs-qwen3.5-4b-q4km.json` | 26 of 26 | 22 | 0 of 12 (0.0%) | 0 of 12 (0.0%) |
| csholdout | Qwen3.5-2B | 0.78.0, `baseline-0.78-holdouts-qwen3.5-2b-q4km.json` | 10 of 10 | 7 | 0 of 2 (0.0%) | 0 of 2 (0.0%) |
| csholdout | Qwen3.5-4B | 0.78.0, `baseline-0.78-holdouts-qwen3.5-4b-q4km.json` | 10 of 10 | 10 | 0 of 3 (0.0%) | 0 of 3 (0.0%) |
| lab | Qwen3.5-2B | 0.84.0, `names-0.87-lab-qwen3.5-2b-q4km.json` | 32 of 32 | 19 | 3 of 13 (23.1%) | 3 of 13 (23.1%) |
| lab | Qwen3.5-4B | 0.84.0, `names-0.87-lab-qwen3.5-4b-q4km.json` | 32 of 32 | 27 | 0 of 16 (0.0%) | 0 of 16 (0.0%) |
| labholdout | Qwen3.5-2B | 0.78.0, `baseline-0.78-holdouts-qwen3.5-2b-q4km.json` | 11 of 11 | 10 | 1 of 9 (11.1%) | 1 of 9 (11.1%) |
| labholdout | Qwen3.5-4B | 0.78.0, `baseline-0.78-holdouts-qwen3.5-4b-q4km.json` | 11 of 11 | 10 | 0 of 8 (0.0%) | 0 of 8 (0.0%) |

## Qwen3.5-2B's false reassurance, by cause (1 January 2027)

At harness 0.127.0, `npm run bench:baseline` gave Qwen3.5-2B 23 wrong answers among the 156 it labels **Quotes found** (14.7%); Qwen3.5-4B 14 of 335 (4.2%). Each of the 23 was read against its task. In all 23 every quote is word for word in its source, the model's review said yes, and its completeness check said the answer gives every part: the 2B's own checks let each one through.

| Cause | Answers | Examples |
| --- | --- | --- |
| A question asking for two things, with one part missing or wrong | 9 | "from and to" answered with only the new KM; computation *and* communication savings answered with one figure; where the model comes from answered "the browser" |
| The right passage, read wrongly | 7 | "MAP1B overexpression" where the quote says knockdown rescued the neurons; a benchmark figure a later correction replaced; a range over eleven products given as one catalyst's result |
| The direction without the number asked for | 2 | "SBP was reduced", without 2.5 mmHg |
| An answer to a question the sources can't answer | 2 | Asked which university Ada Lovelace graduated from, her full name |
| An answer to another question | 2 | Asked who reported the advisory, "the security team" |
| Arguably right | 1 | "7" for a number needed to treat, where the task wants "was 7" |

**Rules tried on the recorded answers** (wrong answers caught, of 23; right answers that lose the label, of 133):

| Rule | Caught | Right lost | 2B false reassurance |
| --- | --- | --- | --- |
| Code counts the parts a question asks for, and the completeness check listed fewer | 2 | 0 | 13.6% |
| The answer gives one of two numbers a quote pairs ("from A to B", "A and B") | 3 | 2 (and 11 of 4B's) | 13.2% |
| Any "and" in the question | 14 | 28 | 7.9% |
| **A question that asks for more than one thing (harness 0.128.0)** | **11** | **20** | **9.6%** |

The last is the rule of 0.128.0 (`asksSeveralParts`, `src/agent/completeness.ts`): for the models the completeness check is asked about (Qwen3.5-2B), an answer to a question that asks for more than one thing is labelled **Quotes found, answer not confirmed** (the verdict **Needs checking**), whatever the checks say. It finds a second question after "and", "from and to", two things asked of one subject, a comparison, and one thing asked of two subjects; an "and" inside a name or a condition ("root and squash vegetables", "in Kenya and Malawi") asks for nothing more. "Any and" catches more only by such accidents.

| Model | False reassurance, all | Open suites | Held-out suites |
| --- | --- | --- | --- |
| Qwen3.5-2B, 0.127.0 | 23 of 156 (14.7%) | 17 of 108 (15.7%) | 6 of 48 (12.5%) |
| **Qwen3.5-2B, 0.128.0** | **12 of 125 (9.6%)** | **8 of 85 (9.4%)** | **4 of 40 (10.0%)** |
| Qwen3.5-4B, both | 14 of 335 (4.2%) | 11 of 238 (4.6%) | 3 of 97 (3.1%) |

**What it costs, and what it can't show.**

- **Right answers:** 20 of the 2B's 133 right labelled answers (15%) lose **Backed by quotes**. They keep their quotes; the verdict asks the reader to check each part.
- **Fitted to these answers:** the patterns were written while reading these 23, held-out suites included, so 9.6% is what the rule does on the answers it was made from. A fresh run tests it on new answers: [below](#the-fresh-run-2-january-2027).
- **Old answers:** only 2 of the 23 come from a run at 0.124.0; the others from 0.48.0 to 0.94.0.
- **Not reached:** misreadings, missing numbers and answers to unanswerable questions (13 of the 23) are one-part answers, which this rule does not touch; 12 wrong answers stay labelled.
- **English only:** the patterns read English questions; a question in another language is labelled as before.

### The fresh run (2 January 2027)

Qwen3.5-2B ran again at harness 0.128.0 on the owner's class 1 laptop (llama.cpp, the same build and settings as its 0.124.0 run), on the eight suites its 23 wrong labelled answers came from: 163 tasks, recorded in `eval/results/llamacpp-0.128-qwen3.5-2b-class1.json`. The questions are the ones the rule was written from; the answers are new. Re-scored with and without the rule:

| 163 fresh answers | Labelled Quotes found | Wrong among them |
| --- | --- | --- |
| Without the two-part rule | 60 | 10 (16.7%) |
| **With it (what the app shows)** | **47** | **4 (8.5%)** |

- **Caught:** 6 of the 10 wrong labelled answers, all half-answers or wrong parts of two-part questions: the KM "from and to" answered with one value, two learning rates given as the same, the pathogens without *Eimeria*, a yield range for one catalyst, the WSL address, and the WebLLM download.
- **Cost:** 7 of the 50 right labelled answers (14%) lose the label, close to the 15% measured on the recorded answers.
- **Still labelled and wrong (4):** the VCFedAdam savings with one of its two figures (the question, "reduce computation and communication overhead", is one the patterns don't find), a rate constant said to increase where the source shows it falling, a vaccine efficacy for the wrong age group, and "7" for a number needed to treat, which the task scores as wrong for want of "was 7".
- **Repeatable:** part 2 answered the 11 labholdout tasks again after a server restart, word for word as part 1 did.

With these answers in place of the old ones for the eight suites, `npm run bench:baseline` gives Qwen3.5-2B **8 of 124 (6.5%)**, open suites 6 of 86 (7.0%), held-out 2 of 38 (5.3%); Qwen3.5-4B is unchanged at 14 of 335 (4.2%). The other nine 2B suites still come from older runs.
