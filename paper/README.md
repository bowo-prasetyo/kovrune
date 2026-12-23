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

Needs a TeX distribution with `booktabs`, `pgfplots`, `tikz` and `inconsolata` (on Debian or Ubuntu: `texlive-latex-extra`, `texlive-fonts-extra`, `latexmk`). The build files and `main.pdf` are not committed.

## Where the numbers come from

Every number is from the frozen runs in `eval/results/paper-v1/` (commit bf0ea8b, harness 0.114.0, QASPER scoring 2) and is rebuilt without a model by the scripts in `eval/paper/` (see its README):

| In the paper | Command |
| --- | --- |
| Table 1, Section 5.1 (McNemar tests, coverage) | `npm run paper:merge -- --out DIR --gold`, then `npm run bench:baseline -- --results DIR` and the official QASPER evaluator |
| Table 3, Figure 2 (E3) | `npm run paper:ablation` (coverage = labelled − wrong, over the right answers in Table 1) |
| Section 6, the entailment model (E4) | `npm run paper:entailment-rows`, `eval/paper/entailment.py`, `npm run paper:entailment` |
| Section 6, Appendix B (Table 6) | `npm run paper:fixes -- rows.json --judge eval/results/paper-v1/fixes/judge-qwen3.5-2b-q4km.json --judge eval/results/paper-v1/fixes/judge-qwen3.5-4b-q4km.json`, with rows from `paper:entailment-rows`; the two verdict files were recorded by `paper:judge` |
| Table 4, and Table 1's "after hand check" rows | `eval/results/paper-v1/errors/qasper-wrong-backed.tsv`: count the `kind` column per model; the hand-check rate is (wrong − S) / labelled |
| Appendix A | `npm run paper:suite-table -- --out paper/tables/e1-suites.tex` (generated; do not edit by hand) |
| Section 5.4, retrieval with decoys | `npm run bench:retrieval -- --distractors 100` (and 300, 1000), at the frozen commit |

## Still to do before upload

Marked in the PDF in red (`\tbd`) or orange (`\verify`):

- **Published QASPER figures (Table 2):** LED-base's answer F1 (33.63) matches the QASPER dataset card on Hugging Face. That card gives its evidence F1 as 39.37 and names no split, where the draft has 29.85; check both, and the human row (60.92, 71.62), against the results table of Dasigi et al. (2021). Add recent systems of comparable size.
- **References:** checked on 23 December 2026 from what this machine could reach (the ACL Anthology, Crossref and arXiv itself could not be reached):
  - *Confirmed* from arXiv's DataCite records: title, authors and arXiv number of every arXiv-backed entry. Venues confirmed by the authors' own arXiv notes: QASPER (NAACL 2021), ALCE (EMNLP 2023), RARR (ACL 2023), Liu et al. (Findings of EMNLP 2023), FActScore (EMNLP 2023), TRUE (NAACL 2022), SummaC (TACL), SelfCheckGPT (EMNLP 2023), Huang et al. (ICLR 2024).
  - *Confirmed* from Wikipedia's citations: McNemar (1947), Wilson (1927), Robertson and Zaragoza (2009), with pages and DOIs. From Hugging Face: the entailment model card (created 2022, revision b3546ea), the preprint its card asks users to cite, and Qwen's own citation for Qwen3.5.
  - *Still to check* on the publisher's page: Rashkin et al. in Computational Linguistics 49(4), 2023; RAGTruth at ACL 2024; DeBERTaV3 at ICLR 2023; SummaC's TACL volume (10) and year (2022). Add pages and DOIs for the ACL Anthology entries.
- **Licences of the in-house documents,** before the question sets are released.
- **Figure 1** is a first TikZ layout; check it at print size.
