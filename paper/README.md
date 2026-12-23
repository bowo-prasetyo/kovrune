# Paper draft

*Checked Quotes Are Not Checked Answers: Measuring False Reassurance in Small Local Research Agents.*
A first LaTeX draft, in the ACL style (`acl.sty`, `acl_natbib.bst` from [acl-org/acl-style-files](https://github.com/acl-org/acl-style-files), unmodified), set as a preprint for arXiv.

```bash
cd paper && latexmk -pdf main.tex
```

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

- **Author block:** name, affiliation and contact.
- **Published QASPER figures (Table 2):** the LED-base and human scores are from memory and must be checked against Dasigi et al. (2021); add recent systems of comparable size.
- **Error taxonomy (Table 4):** the labels in `eval/results/paper-v1/errors/qasper-wrong-backed.tsv` were sorted by Claude, as one annotator. The author should check them, ideally with a second annotator, before the counts are final.
- **References:** every entry in `references.bib` must be checked against its publisher's page. Least certain: the arXiv numbers of Bohnet et al. (2212.08037), Kadavath et al. (2207.05221), Ruan et al. (WebLLM, 2412.15803) and Willard and Louf (2307.09702); the year of the Laurer model card; the Qwen3.5 citation, which should become the model report if there is one.
- **Licences of the in-house documents,** before the question sets are released.
- **Figure 1** is a first TikZ layout; check it at print size.
