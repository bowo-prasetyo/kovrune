// Paper experiment E4, step 1: every answer of the main runs labelled "Backed by quotes", with its question,
// quotes and whether it is right, for entailment.py. No model.
//
//   npm run paper:entailment-rows -- --out rows.json
//   eval/paper/entailment.py rows.json scored.json    (see eval/paper/README.md for the model)
//   npm run paper:entailment -- scored.json

import { writeFile } from "node:fs/promises";
import { parseArgs } from "node:util";
import { withoutPartLabels } from "../../src/agent/research.ts";
import { ensureSplit } from "../qasper/data.ts";
import { loadRescoreSuites, rescoreResult } from "../rescore-core.ts";
import type { SavedFinal } from "./layers.ts";
import { loadPaperRuns } from "./runs.ts";

export interface EntailmentRow {
  set: "open" | "held" | "qasper";
  model: string;
  question: string;
  answer: string;
  quotes: string[];
  passed: boolean;
}

const { values } = parseArgs({ options: { results: { type: "string", default: "eval/results/paper-v1" }, out: { type: "string" } } });
if (!values.out) {
  console.error("Usage: entailment-rows.ts --out rows.json [--results eval/results/paper-v1]");
  process.exit(1);
}
const runs = await loadPaperRuns(values.results!, ensureSplit);
const suites = await loadRescoreSuites();
const rows: EntailmentRow[] = [];
for (const [model, { report }] of runs.e1) {
  for (const result of report.results) {
    const now = rescoreResult(report, result, suites);
    if (!now || now === "cut" || !now.labelled) continue;
    const final = JSON.parse(result.final!) as SavedFinal;
    const task = suites[result.suite]!.tasks.find((t) => t.id === result.taskId)!;
    rows.push({
      set: result.suite.endsWith("holdout") ? "held" : "open",
      model,
      question: task.question,
      answer: withoutPartLabels(final.answer),
      quotes: (final.evidence ?? []).map((e) => e.quote),
      passed: now.passed,
    });
  }
}
for (const [model, { report }] of runs.e2) {
  for (const result of report.results) {
    if (!result.labelled || !result.kovrune.scored) continue;
    rows.push({ set: "qasper", model, question: result.question, answer: result.answer ?? "", quotes: result.quotes.map((q) => q.quote), passed: result.kovrune.passed });
  }
}
await writeFile(values.out, JSON.stringify(rows));
console.log(`${rows.length} labelled answers written to ${values.out}.`);
