// The human check of the AI judge's QASPER labels (paper Section 5): on the blind sample (blind-sample.ts), how often
// the human's labels (blind-sample-human.tsv) agree with the AI judge's (qasper-backed-handcheck.tsv), Cohen's kappa,
// false reassurance by each, and the rows where they disagree; then each against the automatic score on the rows it
// can score. With --adjudicated FILE (row first, the agreed label R or W last), also false reassurance by the agreed labels,
// after checking that every row both judges agreed on keeps that label. Each false-reassurance rate on the whole
// sample has a Wilson interval and a bootstrap interval resampling QASPER papers (blind-sample.tsv). No model.
//
//   npm run paper:agreement [-- --adjudicated eval/results/paper-v1/errors/blind-sample-adjudicated.tsv]

import { readFile } from "node:fs/promises";
import { parseArgs } from "node:util";
import { wilson } from "../harness/stats.ts";
import { clusterRatioInterval, ratioClusters } from "./bootstrap.ts";

const { values } = parseArgs({
  options: { results: { type: "string", default: "eval/results/paper-v1" }, adjudicated: { type: "string" } },
});
const dir = `${values.results}/errors`;
const table = async (file: string) =>
  (await readFile(file, "utf8"))
    .split("\n")
    .filter((line) => line && !line.startsWith("#"))
    .slice(1)
    .map((line) => line.split("\t"));

const ai = new Map<string, { auto: string; label: string }>();
for (const [model, question, , auto, label] of await table(`${dir}/qasper-backed-handcheck.tsv`)) ai.set(`${model}/${question}`, { auto: auto!, label: label! });
const rows = (await table(`${dir}/blind-sample-human.tsv`)).map(([row, model, question, human]) => {
  const judged = ai.get(`${model}/${question}`);
  if (!judged) throw new Error(`${model}/${question}: not in qasper-backed-handcheck.tsv`);
  return { row: Number(row), model: model!, question: question!, human: human === "R", ai: judged.label === "R", aiLabel: judged.label, auto: judged.auto };
});
const paperOf = new Map((await table(`${dir}/blind-sample.tsv`)).map(([row, , , paper]) => [Number(row), paper!]));
const adjudicated = new Map<number, boolean>();
if (values.adjudicated) for (const fields of await table(values.adjudicated)) adjudicated.set(Number(fields[0]), fields.at(-1) === "R");

for (const r of rows) {
  const agreed = adjudicated.get(r.row);
  if (adjudicated.size && agreed === undefined) throw new Error(`row ${r.row}: no agreed label`);
  if (agreed !== undefined && r.human === r.ai && agreed !== r.human) throw new Error(`row ${r.row}: both judges agreed, but the agreed label differs`);
}

type Pair = [boolean, boolean];
function agreement(pairs: Pair[]): string {
  const n = pairs.length;
  const agree = pairs.filter(([a, b]) => a === b).length;
  const pa = pairs.filter(([a]) => a).length / n;
  const pb = pairs.filter(([, b]) => b).length / n;
  const expected = pa * pb + (1 - pa) * (1 - pb);
  const kappa = (agree / n - expected) / (1 - expected);
  return `${agree} of ${n} agree (${((100 * agree) / n).toFixed(1)}%), kappa ${kappa.toFixed(2)}`;
}
const fr = (labels: boolean[]) => `${labels.filter((r) => !r).length}/${labels.length} (${((100 * labels.filter((r) => !r).length) / labels.length).toFixed(1)}%)`;

console.log(`Human against the AI judge, on the blind sample of ${rows.length} backed QASPER answers`);
for (const [name, group] of [["all", rows], ...[...new Set(rows.map((r) => r.model))].sort().map((m) => [m, rows.filter((r) => r.model === m)] as const)] as const) {
  console.log(`  ${name}: ${agreement(group.map((r) => [r.human, r.ai]))}; false reassurance: human ${fr(group.map((r) => r.human))}, AI ${fr(group.map((r) => r.ai))}${
    adjudicated.size ? `, adjudicated ${fr(group.map((r) => adjudicated.get(r.row) ?? r.human))}` : ""
  }`);
}
const split = (human: boolean, judge: boolean) => rows.filter((r) => r.human === human && r.ai === judge).length;
console.log(`  human right, AI right ${split(true, true)}; human wrong, AI wrong ${split(false, false)}; human right, AI wrong ${split(true, false)}; human wrong, AI right ${split(false, true)}`);
console.log("  disagreements (row, model, question, AI label, automatic score):");
for (const r of rows.filter((r) => r.human !== r.ai)) console.log(`    ${r.row}\t${r.model}\t${r.question}\t${r.aiLabel}\t${r.auto}`);

const pct = ([lo, hi]: [number, number]) => `${(100 * lo).toFixed(1)}-${(100 * hi).toFixed(1)}%`;
console.log(`\nFalse reassurance on all ${rows.length}, with 95% intervals (Wilson; bootstrap over ${new Set(paperOf.values()).size} QASPER papers, seed 1)`);
for (const [name, wrong] of [["human", (r: (typeof rows)[number]) => !r.human], ["AI judge", (r: (typeof rows)[number]) => !r.ai], ...(adjudicated.size ? [["adjudicated", (r: (typeof rows)[number]) => !adjudicated.get(r.row)] as const] : [])] as const) {
  const k = rows.filter(wrong).length;
  const clusters = ratioClusters(rows, (r) => paperOf.get(r.row) ?? String(r.row), wrong, () => true);
  console.log(`  ${name}: ${k}/${rows.length}; Wilson ${pct(wilson(k, rows.length))}; clustered ${pct(clusterRatioInterval(clusters))}`);
}

const scored = rows.filter((r) => r.auto !== "unscored");
console.log(`\nAgainst the automatic score, on the ${scored.length} sample rows it can score`);
console.log(`  human: ${agreement(scored.map((r) => [r.human, r.auto === "right"]))}`);
console.log(`  AI judge (which saw the automatic verdicts): ${agreement(scored.map((r) => [r.ai, r.auto === "right"]))}`);
