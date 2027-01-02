# Report Mode: Long Answers Built from Checked Ones

| | |
| --- | --- |
| Status | Agreed (decisions R1–R6 below). Slices 1–5 are built, and the option is shown to everyone **as experimental** until it meets the [adoption bar](#adoption-bar) (R6). The introduction and conclusion are measured and off by default (R4). See [Progress](#progress) |
| Depends on | M1's research agent and its checks ([`m1-plan.md`](m1-plan.md)) |
| Prompted by | A preview user's request for "a nice report in 400 words or more", which ended with no answer ([field README](../eval/field/README.md#the-raised-token-limit-kept-after-a-cut-off-0490)) |

## Goal

> A user asks for a report on a topic and gets a long answer that is still checkable: every section quotes its sources, each quote is verified, and each section carries its own label.

Research usually ends in a report, often a long one. Today Kovrune gives one short answer per question: the model's final reply is capped at 512 tokens (1,024 after a cut-off), and the checks are built for a few sentences against a few passages.

## Why not just allow longer answers

- **The checks would stop meaning anything.** Every sentence must share most of its words with a verified quote. The review, the cross-check and the completeness check each judge a short answer against a few passages. A 400-word answer has more sentences than its quotes can back, so it would mostly read as "partly backed" or go unchecked.
- **The models do worse the more passages an answer needs.** On questions that need two passages, Qwen3.5-4B passes 14 of 21 and Qwen3.5-2B 4 of 21. On the field suite, which is mostly one-passage questions, they pass 89% and 78% ([multi-passage suites](../eval/field/README.md#questions-that-need-more-than-one-passage-0460)).
- **The limits are physical.** A 4,096-token context holds about four read documents. On a class 1 laptop, one long reply takes minutes, and if it is cut off, the whole answer is lost.

## The flow

1. **Ask.** A **Write a report** option next to **Ask**. The question box takes the topic, for example "blockchain technology", or a request like the preview user's.
2. **Plan.** The model turns the request into 3–6 focused questions, one per section, each answerable from a few passages:
   - for blockchain: what a blockchain is; how blocks are linked; how consensus is reached; what it is used for; its known limitations.

   The plan is shown before anything runs. The user can edit, reorder, add or remove questions (2–8), and sees an estimated time from the model test's speed: about 3–7 minutes per section on class 1 with Qwen3.5-4B.
3. **Research each section.** Each question runs through the research agent as it is today, one after another:
   - with its own call budget, the user's chosen sources, the quote check and the label;
   - with progress shown per section, and **Stop** keeping the sections already done.

   A section that ends without an answer, or with one that is not confirmed, says so and does not stop the others.
4. **Assemble.** The report is the sections in plan order, each with its heading (the question), answer, label, evidence and **Show in the source**. Above them is a one-line summary of the labels, for example "4 of 5 sections: Quotes found".
5. **Introduction and conclusion (optional).** These are written by the model from the section answers only, without new searching or reading, in one short call.
   - Each sentence is checked like an answer sentence, against the verified quotes of the sections it draws on.
   - Sentences no quote backs are marked ⚠, as in an answer today.
   - They never change a section's label.
6. **Save and export.** The report is saved under **Past answers** like an answer. **Export as Markdown** writes the sections, labels, quotes, pages and steps, with a references list. **Export papers as BibTeX** covers every section.

## Planning

- **One short constrained call.** The model is shown the request and the sources ticked, not the documents, and replies with JSON `{"title": "...", "sections": [{"question": "..."}]}`, with 2–8 sections. It is asked for questions that one or two passages can answer, in the request's language, without overlap.
- **A plan that cannot be read falls back** to the request as a single section, which is today's behaviour.
- **The request itself is not researched.** Only the sections are, so a section never asks for 400 words.

## Running the sections

- **Fresh conversations.** Each section starts a new conversation, so context fitting, guards and limits apply as they do now, and one section's reads do not crowd out the next. Documents read in one section are to be cached, so a second section reading the same document costs no extraction or network request. The model still reads it again in its own context.
- **Sources.** The user's documents and the ticked open sources are searched in every section, as for a question.
- **Time.** The estimate is shown before the run, and a report on a slow setup asks for confirmation. On the preview user's 0.6 tokens/s, five sections would take hours.
- **Models.** Qwen3.5-4B is recommended. With Qwen3.5-2B the plan screen says that answers combining several sources are weaker, as the user guide already does for questions.

## What stays the same

- **Each section is a question as today:** same agent, prompts, checks, labels and benchmark behaviour. Nothing in the question path changes.
- **The promise holds per section.** The report is long, but every claim in it is either backed by a verified quote, with a label saying how far, or marked.
- **Nothing new leaves the device:** the same requests to the same sources.

## Measuring it

A **report suite** over the field documents (`eval/field/`): 8–10 report requests, a third held out. Each comes with the sections a good report should cover, written as facts, like the multi-passage questions, before any model is run. The harness runs the planner and the sections and scores:
- **Coverage:** the share of expected sections whose facts appear in some section of the report.
- **Section accuracy:** the share of sections that pass their facts, where they match an expected section.
- **False reassurance per section:** sections labelled Quotes found that are wrong, against the design's 10% target.
- **The introduction and conclusion:** how many of their sentences the quotes back.
- **Time:** calls and minutes per report.

The plan step can also be judged alone, cheaply, on the expected sections: does the plan cover them?

**Runs that repeat (harness 0.130.0).** Report coverage swings on which sections the planner chooses, so a comparison counts only if the same code gives the same reports. Up to 0.129.0, `bench:report` left llama-server's prompt cache on, where `bench:endpoint` has turned it off since 0.75.0. In the 0.128.0 and 0.129.0 runs, about half the section prompt tokens came from the cache, despite `--cache-ram 0`, which only turns off the server's extra in-memory copy. And an unchanged planning prompt gave a different plan once an earlier report had changed ([below](#the-overview-spread-across-documents-harness-01290)). So:
- `bench:report` sends `"cache_prompt": false` with every request and records what it added (`environment.extraBody`). `--prompt-cache` keeps the cache on.
- `bench:reportbar` and `bench:reportsame` warn about a run that used the cache, which they can tell from its cached tokens. Such a run is compared only with one that did too, so every report run up to 0.129.0 is flagged.
- `npm run bench:reportsame -- <run> <run>` says, report by report, whether two runs wrote the same plan and the same sections.

**Repeat check, declared before the run (2 January 2027).** On 0.130.0, with the 0.128.0 set-up (llama.cpp `fae9ac5` built portably, the same Q4_K_M files, 4,096 tokens, `--cache-ram 0`), on Qwen3.5-4B and 2B, with `--overview` (the path with the most calls: translation, plan, sections, introduction and conclusion). llama-server is restarted before each run:
1. both suites, in full;
2. both suites again;
3. Ada Lovelace (`rp05-ada`) alone, then the roadmap (`rp06-roadmap`) alone, each the fifth or sixth report in a full run.

Runs repeat when, on both models, run 2 writes every plan and section of run 1 the same, and each report of run 3 is the same as in run 1. Until they do, no new baseline is run. If they do, the blind and overview baselines are run next on 0.130.0, for the next planner change.

**Adopted when**, on Qwen3.5-4B, coverage and section accuracy reach agreed targets and false reassurance per section stays under 10%. The targets are to be set by the owner after a first baseline run. 2B is reported, not gated.

## Adoption bar

*Agreed by the project owner on 28 November 2026 (decision R6), as proposed. Declared before the next report-suite run, so no run is chosen to fit it.*

The first baseline (0.51.0) came and went without targets, and the option was shown to everyone without meeting any. Until it meets the bar below, **Write a report** is labelled **experimental** in the app, and the plan screen says how far reports fell short in tests (`REPORT_EXPERIMENTAL_NOTE` in `src/app/research/report.ts`).

The label comes off when one `bench:report` run on the then-current harness, at the app's 4,096-token context, on Qwen3.5-4B as the app plans, meets all four:

| # | Measure | Bar | 0.51.0 baseline |
| --- | --- | --- | --- |
| B1 | **Report coverage** on `reports`: expected sections whose facts some section gives | at least **60%** (14 of 23 on today's suite) | 9 of 23 (39%) |
| B2 | **Held-out coverage**, `reportsholdout`, read as a total | **not below** a baseline run on the same harness, and at least 6 of 9 | 6 of 9 |
| B3 | **False reassurance per section**: matched sections labelled Backed by quotes without their facts | **under 10%** of the sections so labelled, on both suites together | 0 of 2 |
| B4 | **Sections that end "not found" or without an answer** on `reports` | at most **one in five** written sections | 7 of 18 |

- **B1 is the point of a report**: a report that leaves out most of what it should is not one, however honest its labels. 60% is a bar a reader would call useful, not a finished feature.
- **B3 keeps the promise**: a section's label must mean what an answer's does. With few sections labelled today, it is easy to pass by labelling nothing, so it is read with B1, never alone.
- **B4 is the reader's experience** of a plan made without the documents: sections that ask about what isn't there.
- **Qwen3.5-2B is reported, not gated**, as before.
- **If the suite grows** (it has 9 requests, five of the six open ones over Kovrune's own documents), the bar is the same shares on the larger suite, and the held-out baseline is run again on it first.
- **Before any planner change is judged against it**, the suite is run once on the current harness: the last run was 0.55.0.

### Measured against the bar (0.114.0, 29 November 2026)

The re-run on the current harness, judged with `npm run bench:reportbar` ([results](../eval/field/README.md#the-report-suite-on-01140-judged-against-the-adoption-bar-29-november-2026)):

| Qwen3.5-4B | B1 coverage | B2 held-out | B3 labelled without facts | B4 "not found" or unanswered |
| --- | --- | --- | --- | --- |
| Bar | ≥ 60% | ≥ 6 of 9 | < 10% | ≤ 1 in 5 |
| 0.114.0 | 9 of 23 (39%) ❌ | 6 of 9 ✅ | 1 of 3 ❌ (by the suite's keyword match; right when read) | 8 of 18 (44%) ❌ |

**Not met: report mode stays experimental.** Coverage is the same as at 0.51.0, because the plan, written before the documents are read, still asks about what they don't hold. This run is the baseline a planner change is judged against, including B2's "not below a baseline on the same harness". Qwen3.5-2B, reported, not gated: 3 of 23, 6 of 9, none labelled, 7 of 22.

### The source overview, measured again (harness 0.128.0)

The source overview (`plansFromSources`, [below](#progress)) is the planner change measured first against the bar. The harness has moved from 0.114.0 to 0.128.0 since the baseline, and 0.127.0 and 0.128.0 change labels, so the blind baseline is run again on the same harness first, as B2 asks.

**Adoption condition, declared before the run (2 January 2027).** On harness 0.128.0, llama.cpp `fae9ac5` built portably, the same Q4_K_M files, 4,096 tokens and `--cache-ram 0`, `bench:report` runs both suites on Qwen3.5-4B and 2B twice: as the app plans (blind, the baseline) and with `--overview`. The overview is kept for a model when, against that model's blind run:

1. report coverage on `reports` rises;
2. the `reportsholdout` coverage total does not fall;
3. no more matched sections are labelled Quotes found without their facts, on both suites together, than in the blind run.

Keeping it means switching `plansFromSources` on for that model, in a change with its own harness bump. Separately, `bench:reportbar` judges each run against the bar. The experimental label comes off only if the 4B overview run meets B1–B4, with the overview kept for 4B. Both blind runs are also compared with the 0.114.0 runs, to show what the versions between them changed.

**Result: the overview passes the condition on both models, and the bar is still not met** ([results](../eval/field/README.md#the-source-overview-against-the-adoption-bar-01280-2-january-2027)).

| 0.128.0 | B1 coverage | B2 held-out | B3 labelled without facts | B4 "not found" or unanswered |
| --- | --- | --- | --- | --- |
| 4B, blind | 8 of 23 (35%) ❌ | 6 of 9 ✅ | 1 of 3 ❌ | 9 of 18 (50%) ❌ |
| **4B, overview** | **9 of 23 (39%)** ❌ | **6 of 9** ✅ | **0 of 5** ✅ | **2 of 22 (9%)** ✅ |
| 2B, blind | 3 of 23 (13%) | 6 of 9 | none labelled | 3 of 22 (14%) |
| 2B, overview | 6 of 23 (26%) | 6 of 9 | 0 of 2 | 3 of 18 (17%) |

- **The condition is met on both models:** coverage rises (4B 8 → 9, 2B 3 → 6), the held-out totals hold at 6, and no more sections are labelled without their facts (4B 1 → 0, 2B 0 → 0).
- **4B's gain is one section,** the size of the drift between the two blind runs: their open plans are identical, yet coverage went from 9 to 8 as answers changed. What the overview does clearly is end far fewer sections "not found" (B4 passes), which no version since 0.51.0 had done.
- **B1 still fails:** 9 of 23 against 14. The plan now asks about 9 expected sections instead of 4, and the sections answer 9. The privacy overview again quoted only the design document, and the plan asked about peers and agents.

Keeping it means switching `plansFromSources` on, a model-facing change with its own harness bump, which waits for the project owner.

### The overview spread across documents (harness 0.129.0)

Step 2, from the privacy report above, tried on this branch at `7e128af` and then reverted. `overviewSources` searched 12 passages for the request instead of 6. It showed 6, with no document giving more than 3 while another document has passages among the 12, and topped up from the held-back passages when no other document has any left. Documents took turns at the overview's 2,400 characters (`spreadAcrossDocuments`, `takingTurns`). The prompt, the translated passages and the rest of the planner were unchanged. On the open reports this added the user guide's privacy section ("clearing the site's data…") to the privacy overview, and the design document's passages to the local-server, reading-answers and MPL overviews. The Ada Lovelace and roadmap overviews were unchanged, with one matching document each. Search hits remain planning leads: each section is still researched, quote-checked and labelled as a question.

**Adoption condition, declared before the run (2 January 2027).** With the set-up of the 0.128.0 runs, `bench:report --overview` runs both suites on Qwen3.5-4B and 2B on 0.129.0. The blind path is unchanged, so the 0.128.0 blind runs stay the baseline. The spread replaces the 0.128.0 overview when:

1. report coverage on `reports` rises over the 0.128.0 overview run on at least one model, and falls on neither;
2. the `reportsholdout` total falls on neither model;
3. matched sections labelled Quotes found without their facts rise on neither model, over both suites.

The bar is judged again with `bench:reportbar`. Whether `plansFromSources` is switched on stays the project owner's decision.

**Result: not adopted** ([results](../eval/field/README.md#the-overview-spread-across-documents-0129-2-january-2027)). Against the 0.128.0 overview:

| | B1 coverage | B2 held-out | B3 labelled without facts | B4 "not found" or unanswered |
| --- | --- | --- | --- | --- |
| 4B, 0.128.0 overview | 9 of 23 | 6 of 9 | 0 of 5 | 2 of 22 |
| 4B, spread | **6 of 23** | **5 of 9** | **1 of 5** | 1 of 22 |
| 2B, 0.128.0 overview | 6 of 23 | 6 of 9 | 0 of 2 | 3 of 18 |
| 2B, spread | 7 of 23 | 7 of 9 | **1 of 2** | 1 of 19 |

All three parts fail on 4B, and part 3 fails on 2B too. The privacy overview did show the user guide's sentence, but 4B still planned from the design document: a section on "explicit sharing permissions" was labelled Quotes found while describing a roadmap feature as what Kovrune does, the 0.52.0 failure again. The spread is reverted, and `main` stays at harness 0.128.0.

**The run also showed that plans don't repeat across runs.** The Ada Lovelace and roadmap overviews were identical in both versions, so the planner got the same prompt. Yet 4B's Ada plan and 2B's roadmap plan differ from 0.128.0. `bench:report` leaves llama-server's prompt cache on, where `bench:endpoint` has turned it off since 0.75.0, so a plan can depend on the reports run before it. A one- or two-section difference between two report runs is within that variation, so six open reports can't settle a planner change of this size.

## Slices

Each slice is its own pull request, reviewed and tested on the class 1 laptop.

1. **Plan.** The planning call, the plan screen with editing and the time estimate, and the fallback. Unit tests with scripted models.
2. **Sections and assembly.** Running the sections one after another, progress, stop, partial reports, the label summary, saving.
3. **Export.** The Markdown report with references, and BibTeX across sections.
4. **Report suite and harness.** The suite, a baseline on both models, and the plan-only measurement.
5. **Introduction and conclusion.** The synthesis call and its sentence check, measured on the report suite before it is shown by default.

## Decisions

| # | Question | Decided |
| --- | --- | --- |
| R1 | Is a report part of the primary job in the design (§1.4)? | Yes: "…answer a question **or write a short report**…, with quotes I can check". |
| R2 | How does a user start a report? | An explicit **Write a report** option. A request detected from its wording ("report", "400 words") only suggests it. |
| R3 | Sections by default, and the most allowed | 4 by default, 2–8 allowed |
| R4 | Introduction and conclusion | Off until slice 5's measurement, then on by default if their sentences are mostly backed |
| R5 | Slow setups | Above 30 minutes estimated, ask for confirmation, and suggest fewer sections or Qwen3.5-2B for a first draft |
| R6 | When is report mode no longer experimental? | When it meets the [adoption bar](#adoption-bar) on Qwen3.5-4B; until then the option and plan screen say it is experimental. The plan screen's per-section source check is no longer shown. |

All six were agreed by the project owner as proposed. R1 is in the design's primary job (§1.4).

## Progress

- **Slice 1, the plan: built.**
  - `planReport` (`src/agent/report.ts`) makes one constrained call, with the request and the sources ticked, and reads a title and 2–8 questions. Empty and repeated questions are dropped, and a plan that cannot be read falls back to the request as one section.
  - The plan screen (`ReportPlanView`) edits, reorders, adds and removes sections, and shows the time estimate from the model test. Above 30 minutes it says that the report will ask for confirmation.
  - In question mode, a question that asks for a report ("report", "overview", "400 words") gets a hint offering **Write a report**.
  - The option was shown only with `?report` in the address until reports could be exported (slice 3).
  - Tried live on both models with the preview user's blockchain request, and on "how Kovrune checks the quotes in its answers". Both gave a title and 2–4 focused questions in 17–37 seconds on CPU. Some questions ask two things at once ("its definition and technical architecture"), which the multi-passage suites showed is harder. The plan screen lets the user split them, and slice 4 measures how often it happens before the prompt is changed.
- **Slice 2, writing the report: built.**
  - **Write the report** researches each section's question in turn, with `runResearch` as a question is: the same agent, checks and labels. The library is built once for all sections.
  - Above 30 minutes estimated, it asks for confirmation first (R5).
  - The trace shows each section's heading and its steps. **Stop** ends the section in progress, and the report keeps the sections already written.
  - A section that ends without an answer says so, and the next one starts. A model or server error stops the report and says that the sections written before it are saved.
  - **Saving:** a report is saved under **Past answers** as an answer with a `report` field: its title, request, plan and sections, each a saved answer. It is saved again after every section, so a reload keeps the sections written. A report the page closed on says how many sections were not written. Backups validate a report's sections as answers.
  - **The view:** the report shows the title, a label summary ("2 of 3 sections: Quotes found. 1: Quotes found, answer not confirmed."), then each section's question, label, answer and evidence.
  - A report is not yet exported (slice 3), so its export buttons are hidden, and it cannot be continued after an error, only written again.
  - **Checked end to end** in Chromium against Qwen3.5-2B on the model server, with the user guide as the only document:
    - planned "Setting Up a Local Model Server for Kovrune" in four sections, cut to two on the plan screen;
    - wrote both in 4.1 minutes, the trace showing each section's heading and steps;
    - the report was still under **Past answers** after a reload.

    The run showed that labels with counts ("2 of 13 sentences backed by a quote") were summed up one by one, so they are now counted by kind ("2 of 2 sections: Some sentences not backed by a quote."). 2B's answers to these broad questions were long and mostly unbacked, which is what the label says, and what slice 4's report suite will measure.
- **Slice 3, export: built.**
  - **Export as Markdown** (`reportToMarkdown` in `answers.ts`) writes:
    - the title, the date and model, the request and the label summary;
    - each section's question, label, answer with ⚠ marks, and quotes, each pointing to a numbered reference ("✓ [1], p. 4: > …");
    - the questions not written, when the report was stopped;
    - one list of references for the whole report, numbered in the order they are first quoted, with a document's parts counted as one source and open sources linked with their retrieval date;
    - the steps, by section.
  - **Export papers as BibTeX** collects the OpenAlex papers of every section, each once. Files are named after the report's title. (arXiv, DataCite and Europe PMC works, from the sources added later, are exported too.)
  - With export in place, the `?report` gate is removed: **Write a report** is shown to everyone. The user guide has a section on it ([Write a report](user-guide.md#write-a-report)).
- **Slice 4, the report suite: built and run** ([field README](../eval/field/README.md#the-report-suite-0510)).
  - Nine report requests over the field documents (`eval/field/reports.ts`), three held out, each with the sections a good report covers: keywords and facts.
  - `npm run bench:report` writes each report as the app does and scores plan coverage, report coverage, matched sections that give their facts, false reassurance, unmatched sections, joined questions and time.
  - **First run at 4,096 tokens.** On the six `reports`, Qwen3.5-4B's reports give the facts of 9 of the 23 expected sections, and Qwen3.5-2B's of 3. The cause is mostly the plan: written without seeing the sources, it asks what such a report usually covers ("tokenomics", "encryption methods"), and those sections end as "not found". 4B also often plans two sections instead of four.
  - Few sections are labelled Quotes found (2 of 30 on 4B, none wrong), because long section answers are rarely backed sentence by sentence.
  - **Next:** show the planner what the sources hold before it plans, judged on this suite. Then the introduction and conclusion (slice 5) can be measured on it too.

- **The source overview: the planner sees what the documents hold (harness 0.52.0): measured, not adopted.**
  - Before planning, `planReport` can search the user's documents for the request as the research agent would, without the words that only ask for a report ("write", "report", "400 words"), and with the terms translated into each document language written in another script. From each passage found (6, plus 2 per such language) it keeps the 3 sentences that best match, at most 2,400 characters in all, grouped by document.
  - The planner is shown them and asked to base the sections on what the sources hold, not on what a report on the subject usually covers. The plan screen then names the documents it was shown. Open sources are not searched before planning.
  - **Adoption condition, declared before the run.** At 4,096 tokens, on the report suite, the overview is kept when:
    1. report coverage on `reports` rises on at least one of Qwen3.5-4B and 2B, and falls on neither;
    2. the `reportsholdout` coverage total falls on neither model;
    3. no more matched sections are labelled Quotes found without their facts than in the baseline.
  - **Result** ([field README](../eval/field/README.md#the-source-overview-the-planner-sees-what-the-documents-hold-0520-measured-not-adopted)). A first version showed Chinese and Japanese passages that shared only a few characters with a translation, and was fixed. With the fix:
    - plan coverage rises on both models;
    - 2B's report coverage rises from 3 to 7 of 23, and its held-out total from 6 to 7;
    - 4B's stays at 9 and 6, but two of its sections are labelled Quotes found without their facts, against none before. They describe roadmap features from the design document as what Kovrune does.

    Part 3 fails, so `plansFromSources` is off for both models and the planner still sees the request alone. Switching it on for 2B alone, as the completeness check is, is the project owner's decision.
- **Slice 5, the introduction and conclusion (harness 0.53.0).**
  - **Writing them.** After the last section, `writeSynthesis` (`src/agent/synthesis.ts`) makes one short constrained call. It shows the model the report's title, the request, and each answered section's question and answer, cut to 1,200 characters. It asks for an introduction and a conclusion of two or three sentences each, using only what the sections say. There is no searching or reading. Sections that ended "not found" or without an answer are left out, and with fewer than two answered sections nothing is written.
  - **Checking them.** Each sentence is checked like an answer sentence (`sentenceSupport`), against the verified quotes of all the sections, and the ones no quote backs are marked ⚠. They never change a section's label or the report's label summary. A reply that cannot be read leaves the report without them.
  - **In the app.** The plan screen has a checkbox: **Write an introduction and conclusion from the sections**. Its default is `writesSynthesis(model ID)`, off for every model until the measurement below. The report shows the introduction before the sections and the conclusion after them, with how many of their sentences are backed. They are saved with the report, kept by backups, and exported to Markdown around the sections.
  - **Measured by `bench:report`**, which writes them after the sections of every report and counts the judged sentences the quotes back.
  - **Decision R4's condition, declared before the run.** At 4,096 tokens, on the report suite as the app plans it, the introduction and conclusion are on by default for a model when:
    1. more than half of their judged sentences are backed on `reports`;
    2. more than half are backed on `reportsholdout`, as a total;
    3. they are written, from a readable reply, for all but at most one of the reports with two or more answered sections.

    Otherwise they stay available, unticked, on the plan screen.
  - **Result: off by default for both models** ([field README](../eval/field/README.md#the-introduction-and-conclusion-0530-measured-off-by-default)). Every reply was readable. Backed sentences:
    - 4B: 7 of 17 on `reports`, 0 of 6 held out. Ada Lovelace, where the sections answered the plan, is 5 of 5.
    - 2B: 0 of 14 and 0 of 6.

    The introductions restate the plan rather than the findings, the conclusions pack several claims into a sentence, and 2B adds claims no section made, which the check marks. The option stays on the plan screen, unticked.
  - **Checked end to end** in Chromium against Qwen3.5-2B. With the Ada Lovelace lead as the document and the option ticked, the trace shows the step, and the report shows the introduction before the sections and the conclusion after them, with "2 of their 2 sentences are backed". It is exported to Markdown, and still there after a reload.
