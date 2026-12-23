// Paper experiment E3: false reassurance with the verification layers added one at a time (layers.ts), on the
// saved E1 and E2 answers of the main runs, without a model. "All three" is the app's label: for E1 it comes
// from the same re-scoring as bench:baseline, and for QASPER the script checks it against the summary.
//
//   npm run paper:ablation                      # markdown table
//   npm run paper:ablation -- --json > e3.json

import { parseArgs } from "node:util";
import { ResearchLibrary } from "../../src/agent/research.ts";
import { ensureSplit, paperDocument } from "../qasper/data.ts";
import { loadRescoreSuites, rescoreResult } from "../rescore-core.ts";
import { actionDocIds, countLabels, emptyCounts, LAYERS, layerLabels, type LayerCounts, type SavedFinal } from "./layers.ts";
import { loadPaperRuns } from "./runs.ts";

const { values } = parseArgs({ options: { results: { type: "string", default: "eval/results/paper-v1" }, json: { type: "boolean" } } });
const runs = await loadPaperRuns(values.results!, ensureSplit);
const suites = await loadRescoreSuites();
const rows: Array<{ set: string; model: string; counts: LayerCounts }> = [];

for (const [model, { report }] of runs.e1) {
  const open = emptyCounts();
  const held = emptyCounts();
  for (const result of report.results) {
    const now = rescoreResult(report, result, suites);
    if (!now || now === "cut") continue;
    const suite = suites[result.suite]!;
    const task = suite.tasks.find((t) => t.id === result.taskId)!;
    const labels = layerLabels(JSON.parse(result.final!) as SavedFinal, suite.library, task.question, actionDocIds(result.actions), now.labelled);
    countLabels(result.suite.endsWith("holdout") ? held : open, labels, now.passed);
  }
  rows.push({ set: "E1 open", model, counts: open }, { set: "E1 held-out", model, counts: held });
}

for (const [model, { report }] of runs.e2) {
  const data = await ensureSplit(report.qasper.split);
  const counts = emptyCounts();
  for (const result of report.results) {
    if (!result.kovrune.scored) continue;
    // The final answer with its document IDs, from the recorded reply that gave it.
    const final = result.replies
      .map((reply) => {
        try {
          return JSON.parse(reply.output) as { tool?: string; args?: SavedFinal };
        } catch {
          return undefined;
        }
      })
      .filter((call) => call?.tool === "final_answer")
      .pop()?.args;
    if (!final) {
      countLabels(counts, { none: false, quotes: false, words: false, all: result.labelled }, result.kovrune.passed);
      continue;
    }
    const { document } = paperDocument(result.paperId, data[result.paperId]!);
    const labels = layerLabels(final, new ResearchLibrary([document]), result.question, actionDocIds(result.actions), result.labelled);
    const recorded = result.status === "verified" && result.quotes.every((q) => q.verified);
    if (labels.quotes !== recorded) throw new Error(`${result.questionId}: the quote check differs from the recorded run.`);
    countLabels(counts, labels, result.kovrune.passed);
  }
  const fr = report.summary.falseReassurance;
  if (counts.all.labelled !== fr.labelled || counts.all.wrong !== fr.wrong) throw new Error(`${model}: "all three" differs from the QASPER summary.`);
  rows.push({ set: "QASPER", model, counts });
}

if (values.json) console.log(JSON.stringify(rows, null, 2));
else {
  const cell = ({ labelled, wrong }: { labelled: number; wrong: number }) => (labelled ? `${wrong} of ${labelled} (${((100 * wrong) / labelled).toFixed(1)}%)` : "none labelled");
  console.log("False reassurance (wrong of labelled) with the verification layers added one at a time\n");
  console.log("| Set | Model | No checks | Layer 1: quote match | Layers 1+2: + sentence support | All three: + model check |");
  console.log("| --- | --- | --- | --- | --- | --- |");
  for (const { set, model, counts } of rows) console.log(`| ${set} | ${model} | ${LAYERS.map((l) => cell(counts[l])).join(" | ")} |`);
}
