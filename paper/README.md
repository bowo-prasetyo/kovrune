# Paper draft

*Checked Quotes Are Not Checked Answers: Measuring False Reassurance in Small Local Research Agents.*
A first LaTeX draft, in the ACL style (`acl.sty`, `acl_natbib.bst` from [acl-org/acl-style-files](https://github.com/acl-org/acl-style-files), unmodified), set as a preprint for arXiv.

```bash
cd paper && latexmk -pdf main.tex
```

For the anonymous review version (ACL Rolling Review: line numbers, "Anonymous ACL submission", the system called AnonRA, and no citation of the repository):

```bash
cd paper && latexmk -pdf -jobname=main-review -usepretex='\def\reviewmode{1}' main.tex
```

Its main text ends on page 6 of the 8 allowed for a long paper; Limitations and Ethics follow the conclusion and do not count. Before submitting: the review PDF still cites file paths and `npm run` commands of the repository (Appendix C, a few captions), which a reviewer could search for. Give them an anonymized copy of the code as supplementary material (for example through anonymous.4open.science, with "Kovrune" and the author's name replaced), and fill in ARR's Responsible NLP checklist, which is a form, not part of the paper.

Needs a TeX distribution with `booktabs`, `pgfplots`, `tikz` and `inconsolata` (on Debian or Ubuntu: `texlive-latex-extra`, `texlive-fonts-extra`, `latexmk`). The build files and the PDFs are not committed: to read the draft on main without building it, open the latest run of the **Paper** workflow under the repository's Actions tab and download the `paper-pdfs` artifact (both versions) from its summary page. The workflow (`.github/workflows/paper.yml`) builds them on each push to main that changes `paper/`, and on pull requests that change it.

## Where the numbers come from

Every number is from the frozen runs in `eval/results/paper-v1/` (commit bf0ea8b, harness 0.114.0, QASPER scoring 2) and is rebuilt without a model by the scripts in `eval/paper/` (see its README):

| In the paper | Command |
| --- | --- |
| Table 1, Section 5.1 (McNemar tests, coverage) | `npm run paper:merge -- --out DIR --gold`, then `npm run bench:baseline -- --results DIR` and the official QASPER evaluator |
| Table 1's clustered intervals and the clustered differences in the Results section | `npm run paper:clustered` (cluster bootstrap, 10,000 resamples, seed 1; `eval/paper/bootstrap.ts`) |
| Appendix A, E1 by language (`paper/tables/e1-languages.tex`) | `npm run paper:languages -- --out paper/tables/e1-languages.tex` |
| Appendix, QASPER under the annotators' majority | `npm run paper:majority` |
| Appendix, backed answers by layer 2 path (`paper/tables/backing-paths.tex`) | `npm run paper:paths -- --out paper/tables/backing-paths.tex` |
| Table 3, Figure 2 (E3) | `npm run paper:ablation` (coverage = labelled − wrong, over the right answers in Table 1) |
| Section 6, the entailment model (E4) | `npm run paper:entailment`, from the recorded scores in `eval/results/paper-v1/fixes/entailment-scores.json`; to score again, `npm run paper:entailment-rows`, `eval/paper/entailment.py`, then `npm run paper:entailment -- scored.json` |
| Section 6, Appendix B (Table 6) | `npm run paper:fixes -- rows.json --judge eval/results/paper-v1/fixes/judge-qwen3.5-2b-q4km.json --judge eval/results/paper-v1/fixes/judge-qwen3.5-4b-q4km.json`, with rows from `paper:entailment-rows`; the two verdict files were recorded by `paper:judge` |
| Human check of the AI judge (appendix table) | `npm run paper:agreement -- --adjudicated eval/results/paper-v1/errors/blind-sample-adjudicated.tsv`, from `blind-sample-human.tsv` and the agreed labels in `blind-sample-adjudicated.tsv` |
| Table 4, and Table 1's "AI-judged" row | `eval/results/paper-v1/errors/qasper-backed-handcheck.tsv`: count the `hand` column per model (wrong = not R); the labels are an AI assistant's, not a person's (see the file's header); `auto` gives the automatic score's verdict |
| Appendix A | `npm run paper:suite-table -- --out paper/tables/e1-suites.tex` (generated; do not edit by hand) |
| Section 5.4, retrieval with decoys | `npm run bench:retrieval -- --distractors 100` (and 300, 1000), at the frozen commit |

## Still to do before upload

Marked in the PDF in red (`\tbd`) or orange (`\verify`):

- **References:** checked on 23 December 2026 from what this machine could reach (the ACL Anthology, Crossref and arXiv itself could not be reached):
  - *Confirmed* from arXiv's DataCite records: title, authors and arXiv number of every arXiv-backed entry. Venues confirmed by the authors' own arXiv notes: QASPER (NAACL 2021), ALCE (EMNLP 2023), RARR (ACL 2023), Liu et al. (Findings of EMNLP 2023), FActScore (EMNLP 2023), TRUE (NAACL 2022), SummaC (TACL), SelfCheckGPT (EMNLP 2023), Huang et al. (ICLR 2024).
  - *Confirmed* from Wikipedia's citations: McNemar (1947), Wilson (1927), Robertson and Zaragoza (2009), with pages and DOIs. From Hugging Face: the entailment model card (created 2022, revision b3546ea), the preprint its card asks users to cite, and Qwen's own citation for Qwen3.5.
  - *Confirmed* from the ACL Anthology's bibliography (21 December 2026): venue, volume, pages, publisher, DOI, title and author list of ALCE, Rashkin et al. (Computational Linguistics 49(4), 2023), RARR, Liu et al., RAGTruth (ACL 2024), FActScore, TRUE, SummaC (TACL 10, 2022) and SelfCheckGPT. DeBERTaV3 at ICLR 2023 from the authors' repository (microsoft/DeBERTa), with its OpenReview link.
- **Figure 1** is a first TikZ layout; check it at print size.
