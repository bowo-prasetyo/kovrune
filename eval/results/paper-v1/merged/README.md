# paper-v1 merged results

Merged from the per-unit reports in `eval/results/paper-v1/` (frozen code: bf0ea8b, harness 0.114.0, QASPER scoring 2).

- `e2-qasper-test-*.json`: the 300 QASPER v0.3 test questions (seed 1), concatenated from the unit reports in order and re-scored with `eval/qasper/rescore.ts` to rebuild the summary. `*-pred.jsonl` is the predictions file for the official QASPER evaluator; its answer and evidence F1 match the summary exactly. Gold files are not committed (build them with `bench:qasper --gold`).
- `e1-baseline.md`: `npm run bench:baseline -- --results <dir>` on one file per model that concatenates every `e1-*` unit report for that model (581 answers each, 27 suites).
