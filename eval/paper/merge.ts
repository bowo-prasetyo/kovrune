// Merges the paper's main-run units (runs.ts) into one file per model and experiment, for the official QASPER
// evaluator and for bench:baseline, which reads one run per suite:
//   e1-all-<model>.json                   every E1 answer of the model (581 in paper-v1)
//   e2-qasper-<split>-<model>.json        the QASPER answers in sample order, summary rebuilt
//   e2-qasper-<split>-<model>-pred.jsonl  its predictions, for eval/qasper/data/qasper_evaluator.py
//   e2-qasper-<split>-gold.json           with --gold: the sampled questions' annotations (not committed: CC BY 4.0
//                                         data is downloaded, not redistributed here)
//
//   npm run paper:merge -- --out merged [--gold]
//   npm run bench:baseline -- --results merged
//   python3 -I eval/qasper/data/qasper_evaluator.py --predictions merged/e2-qasper-test-<model>-pred.jsonl --gold merged/e2-qasper-test-gold.json

import { mkdir, writeFile } from "node:fs/promises";
import { parseArgs } from "node:util";
import { ensureSplit, goldSubset, sampleQuestions } from "../qasper/data.ts";
import { loadPaperRuns } from "./runs.ts";

const { values } = parseArgs({ options: { results: { type: "string", default: "eval/results/paper-v1" }, out: { type: "string" }, gold: { type: "boolean" } } });
if (!values.out) {
  console.error("Usage: merge.ts --out DIR [--results eval/results/paper-v1] [--gold]");
  process.exit(1);
}
const out = values.out;
await mkdir(out, { recursive: true });
const runs = await loadPaperRuns(values.results!, ensureSplit);
const json = (x: unknown) => `${JSON.stringify(x, null, 2)}\n`;

for (const [model, { report, files }] of runs.e1) {
  await writeFile(`${out}/e1-all-${model}.json`, json(report));
  console.log(`E1 ${model}: ${report.results.length} answers from ${files.length} units.`);
}
const golds = new Set<string>();
for (const [model, { report, files, predictions }] of runs.e2) {
  const { split, seed, count } = report.qasper;
  await writeFile(`${out}/e2-qasper-${split}-${model}.json`, json(report));
  await writeFile(`${out}/e2-qasper-${split}-${model}-pred.jsonl`, `${predictions.join("\n")}\n`);
  const { answerF1, evidenceF1, falseReassurance: fr } = report.summary;
  console.log(`E2 ${model}: ${report.results.length} questions from ${files.length} units; answer F1 ${answerF1}, evidence F1 ${evidenceF1}, false reassurance ${fr.wrong} of ${fr.labelled}.`);
  const goldKey = `${split}/${seed}/${count}`;
  if (values.gold && !golds.has(goldKey)) {
    golds.add(goldKey);
    const data = await ensureSplit(split);
    await writeFile(`${out}/e2-qasper-${split}-gold.json`, JSON.stringify(goldSubset(data, sampleQuestions(data, { count, seed }))));
  }
}
