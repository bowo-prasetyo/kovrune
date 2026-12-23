# Licences of the evaluation data

Kovrune's code is under the [Mozilla Public License 2.0](../LICENSE). MPL is a software licence and does not cover the documents others wrote. This file says what licence each part of the evaluation data is under: the question sets, their documents and the recorded runs. Each suite's README gives the same per document, with its source.

## In short

| What | Where | Licence |
| --- | --- | --- |
| Questions, expected facts and the documents written for the suites | `eval/*/tasks.ts`, `eval/tasks/`, the made-up documents listed below | CC BY 4.0, in addition to MPL-2.0 |
| Recorded runs and the paper's hand labels | `eval/results/` | CC BY 4.0, in addition to MPL-2.0, except the quoted text (see below) |
| Open-access journal articles | `eval/{chem,clinical,cs,lab,materials,socsci}/docs/` | Each article's own licence: CC BY |
| Wikipedia extracts | `eval/field/docs/*-lead.txt`, `tests/fixtures/ada-lovelace-lead.txt` | CC BY-SA 4.0 |
| Kovrune's own documentation | `eval/field/docs/kovrune-user-guide.md`, `kovrune-design-r3.pdf` | MPL-2.0 |
| The MPL text | `eval/field/docs/mpl-2.0.txt` | The licence text may be copied verbatim |
| QASPER | not committed; `eval/qasper/data.ts` downloads it | CC BY 4.0 (Dasigi et al., 2021) |

## Our own material: CC BY 4.0

The questions, the facts a right answer must state, the documents written for the suites, and the recorded runs are © 2026 Bowo Prasetyo. Besides MPL-2.0, they are offered under the [Creative Commons Attribution 4.0 International License](https://creativecommons.org/licenses/by/4.0/), so that they can be reused as a benchmark, with credit, by people who do not take the code. You may use either licence. To credit them, cite the paper in `paper/` or this repository.

The documents written for the suites, with made-up products, results, people and places:

- **engineering:** all seven documents in `eval/engineering/docs/`;
- **physics:** all six in `eval/physics/docs/`;
- **math:** all five in `eval/math/docs/`;
- **materials:** `llzo-al-cubic.cif`, `ti64-slm-tensile-log.csv` and `zta-test-report.pdf`;
- **socsci:** the two interview transcripts, `interview-t01-rosa.md` and `interview-t02-daniel.vtt`;
- **the synthetic suites:** the corpora and PDFs in `eval/tasks/` (research, unanswerable, pdf);
- **the test fixtures** that `tests/fixtures/README.md` says were written for the tests.

## Journal articles: their own licence

The 54 articles in the chemistry (8), clinical (10), computer science (10), laboratory (10), materials (8) and social-science (8) suites are open access under the [Creative Commons Attribution 4.0 International License](https://creativecommons.org/licenses/by/4.0/). Each file opens with the article's authors, journal, year, DOI and PubMed Central ID, and with its copyright and licence notice as published. Each suite's README lists them with links.

- **Licence:** each suite's build script refuses an article whose Europe PMC record does not give the CC BY 4.0 licence. Nine notices, from PLOS (7) and eLife (2), say only "the Creative Commons Attribution License"; their records give CC BY 4.0.
- **Changes made:** each article was downloaded as full-text XML from Europe PMC and converted to Markdown by the suite's build script (`eval/*/source/`). The article's own text is kept unchanged. Figures are kept as their captions only, supplementary material is left out, tables are written one row per line (merged cells become single cells), and citations are written in brackets. Each suite's README gives the details.
- **Credit:** reuse must credit the original authors and source, as their licence asks, not this repository.

## Wikipedia extracts: CC BY-SA 4.0

`ada-lovelace-lead.txt`, `mount-fuji-ja-lead.txt`, `great-wall-zh-lead.txt` and `eiffel-tower-fr-lead.txt` are the lead sections of the Wikipedia articles [Ada Lovelace](https://en.wikipedia.org/wiki/Ada_Lovelace), [富士山](https://ja.wikipedia.org/wiki/%E5%AF%8C%E5%A3%AB%E5%B1%B1), [长城](https://zh.wikipedia.org/wiki/%E9%95%BF%E5%9F%8E) and [Tour Eiffel](https://fr.wikipedia.org/wiki/Tour_Eiffel), by Wikipedia contributors (see each article's history). The revisions and dates are in `eval/field/README.md`.

- **Licence:** [Creative Commons Attribution-ShareAlike 4.0](https://creativecommons.org/licenses/by-sa/4.0/). They stay under it in this repository: neither MPL-2.0 nor CC BY 4.0 covers them, and anything adapted from them must be shared under CC BY-SA too.
- **Changes made:** only the lead section is kept, as plain text, with reference markers removed.

## Recorded runs: quoted text keeps its licence

The reports in `eval/results/` hold the models' answers, the passages they quoted, and, for QASPER, the dataset's questions. A quoted passage keeps the licence of the document it comes from: CC BY or CC BY-SA as above, or, for QASPER, CC BY 4.0 from Dasigi et al. (2021). The paper's hand labels (`eval/results/paper-v1/errors/`) hold question IDs and our own notes, and no QASPER text.

## Not legal advice

This file records the licences as the documents state them, checked on 23 December 2026. If you find a document here that should not be, please open an issue.
