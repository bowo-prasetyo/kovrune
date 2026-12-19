# QASPER

A public benchmark for Kovrune. Every other suite was written by the person who tuned the guards, so its results can't be compared with anyone else's. [QASPER](https://allenai.org/data/qasper) (Dasigi et al., NAACL 2021) can: 5,049 questions written by NLP researchers about 1,585 full NLP papers. One or more annotators answered each question, and marked the paragraphs that support the answer. Its questions are close to Kovrune's use: a researcher's question about a paper they have.

```bash
npm run bench:qasper -- --base-url http://127.0.0.1:8080/v1 --model qwen3.5-4b-q4km \
  --extra-body '{"chat_template_kwargs":{"enable_thinking":false}}' \
  --split dev --count 50 --out qasper.json --predictions p.jsonl --gold g.json
```

The first run downloads the split, about 11 MB for train and dev and 4 MB for test, into `eval/qasper/data/`, which git ignores. The tarballs are pinned by SHA-256 (`eval/qasper/data.ts`), so every run reads the same release, version 0.3.

## How a question is run

- **One paper per library.** Each question's paper is the only document Kovrune has, as in QASPER's own setting. The paper is written as Markdown: the title, the abstract, each section under its name, and the captions of its tables and figures, whose contents QASPER doesn't give. The text is QASPER's, unchanged.
- **The app's code.** The question goes through `runResearch`, with constrained decoding and the app's limits, as a user's question would. Nothing in `src/` changes for it.
- **A fixed sample.** `--count` questions, drawn from the split by a seeded shuffle of all question IDs (`--seed`, default 1). The same count and seed give the same questions on any machine. `--questions` runs only some of them.
- **Recorded replies.** Every model reply is recorded, as `bench:endpoint` records them.

## Two scores

Each answer is scored both ways (`eval/qasper/metrics.ts`).

**QASPER's own**, ported from the official evaluator (`qasper_evaluator.py`, v0.3), for comparison with published results:
- **Answer F1:** the token F1 of the answer against each annotator's answer, the best one taken. No answer is submitted as "Unanswerable". An answer that opens with "yes" or "no" is submitted as that one word, because the evaluator compares the whole string with an annotator's single "Yes" or "No".
- **Evidence F1:** the paragraphs Kovrune's verified quotes fall in, against each annotator's evidence paragraphs, the best one taken. A quote in a caption counts as that table or figure, as QASPER marks it ("FLOAT SELECTED: …"); a quote in a section name counts as that name.

The run writes the official evaluator's input with `--predictions` and `--gold` (the split cut down to the questions run), so any figure can be checked with the authors' own script:

```bash
python3 eval/qasper/data/qasper_evaluator.py --predictions p.jsonl --gold g.json
```

The evaluator comes with the test tarball, so it is in `eval/qasper/data/` once the test split has been downloaded. On all 1,451 test questions, with made-up predictions of every kind, the port and the script agree to 15 decimal places on both scores.

**Kovrune's own**, as every other suite is scored, so QASPER can sit beside them and give a false reassurance figure. It passes if the answer matches any annotator, as QASPER takes the best annotator:
- **Unanswerable:** Kovrune found no answer.
- **Yes or no:** the answer opens with the annotator's word, and has a verified quote.
- **Extractive:** the answer holds every span the annotator marked, as whole words after the evaluator's normalisation, and has a verified quote.
- **Short free-form:** a free-form answer of up to four words ("NLG datasets", "BLEU") is checked like a span: the answer holds it as whole words, and has a verified quote.
- **Longer free-form only:** a longer free-form answer has no spelling to check, so a question whose annotators all wrote one is left out of this score. The report says how many were.

**False reassurance** is the share of answers labelled **Backed by quotes** (`labelledQuotesFound`) that fail Kovrune's own score. The report also gives the mean answer F1 of labelled and unlabelled answers, which says whether the label tells good answers from poor ones.

## Rules for using it

- **Develop on dev; report on test once.** Prompts and guards are never tuned on QASPER. The test split is run once, on a frozen harness version, for the figures that get reported.
- **Not a gate suite.** QASPER is run with its own command and reported apart, so M0 and the other suites' comparisons stay as they are.
- **The licence.** QASPER is [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). The paper text comes from S2ORC. Neither is committed here; a report quotes only the answers Kovrune gave.

## What it does not measure

- **Search across papers.** With one paper per library, search only picks passages within the paper. Retrieval in a larger library is measured by `bench:retrieval --distractors`.
- **Tables and figures.** Their contents aren't in QASPER's text, only their captions, so a question answered from a table can't be answered here, as for any text-only system on QASPER.
- **PDF reading.** The papers come as text, so a PDF's layout isn't tested.
