// The paper's intervals and model comparisons with clustered resampling (bootstrap.ts): Table 1's 95% intervals
// and the paired 2B-against-4B comparisons, with Wilson intervals beside them. In-house questions are clustered
// by the document they cite first (unanswerable questions, which cite none, by their library), and, as a check,
// by library; QASPER questions by paper. The gap between QASPER and the in-house sets is given with the automatic score
// on both sides, and with QASPER's AI-judged labels. The AI-judged QASPER rates are read from
// eval/results/paper-v1/errors/qasper-backed-handcheck.tsv. No model.
//
//   npm run paper:clustered [-- --reps 10000 --seed 1]

import { readFile } from "node:fs/promises";
import { parseArgs } from "node:util";
import { mcnemar, wilson } from "../harness/stats.ts";
import { loadRescoreSuites, rescoreResult } from "../rescore-core.ts";
import { clusterPairedDifference, clusterRatioDifference, clusterRatioInterval, ratioClusters, type PairedCluster, type RatioCluster } from "./bootstrap.ts";
import { loadPaperRuns } from "./runs.ts";

const { values } = parseArgs({
  options: { results: { type: "string", default: "eval/results/paper-v1" }, reps: { type: "string", default: "10000" }, seed: { type: "string", default: "1" } },
});
const reps = Number(values.reps);
const seed = Number(values.seed);
const runs = await loadPaperRuns(values.results!);
const suites = await loadRescoreSuites();

// Suites that share a library are one cluster family: the library object is the key.
const libraryName = new Map<unknown, string>();
for (const [name, suite] of Object.entries(suites)) if (!libraryName.has(suite.library)) libraryName.set(suite.library, name.replace(/holdout$/, ""));

interface Item {
  question: string;
  doc: string;
  library: string;
  right: boolean;
  labelled: boolean;
}

const pct = (x: number) => (100 * x).toFixed(1);
const interval = ([lo, hi]: [number, number]) => `${pct(lo)}--${pct(hi)}`;
const ratioLine = (name: string, clusters: RatioCluster[]) => {
  const num = clusters.reduce((s, c) => s + c.num, 0);
  const den = clusters.reduce((s, c) => s + c.den, 0);
  const withData = clusters.filter((c) => c.den > 0).length;
  const withWrong = clusters.filter((c) => c.num > 0).length;
  const most = Math.max(...clusters.map((c) => c.num));
  console.log(`${name}: ${num}/${den} (${pct(num / den)}%)  Wilson ${interval(wilson(num, den))}  clustered ${interval(clusterRatioInterval(clusters, reps, seed))}  (${withData} clusters; the ${num} in ${withWrong}, at most ${most} in one)`);
};

const e1 = new Map<string, Item[]>();
for (const [model, { report }] of runs.e1) {
  const items: Item[] = [];
  for (const result of report.results) {
    const suite = suites[result.suite];
    const task = suite?.tasks.find((t) => t.id === result.taskId) as { citations?: string[] } | undefined;
    if (!suite || !task) throw new Error(`${result.suite}/${result.taskId} is not a known task.`);
    const library = libraryName.get(suite.library)!;
    const now = rescoreResult(report, result, suites);
    const scored = now && now !== "cut" ? now : undefined;
    items.push({
      question: `${result.suite}/${result.taskId}`,
      doc: task.citations?.[0] ? `${library}:${task.citations[0]}` : `${library}:(none)`,
      library,
      right: scored?.passed ?? false,
      labelled: scored?.labelled ?? false,
    });
  }
  e1.set(model, items);
}

const models = [...e1.keys()].sort();
console.log(`Clustered intervals: ${reps} resamples, seed ${seed}.\n`);
console.log("In-house sets (E1): false reassurance");
for (const model of models) {
  const items = e1.get(model)!;
  const byDoc = ratioClusters(items, (i) => i.doc, (i) => !i.right, (i) => i.labelled);
  const byLib = ratioClusters(items, (i) => i.library, (i) => !i.right, (i) => i.labelled);
  ratioLine(`  ${model}, by document`, byDoc);
  ratioLine(`  ${model}, by library`, byLib);
}

function paired(a: Map<string, { right: boolean; cluster: string }>, b: Map<string, { right: boolean; cluster: string }>): void {
  const clusters = new Map<string, PairedCluster>();
  let gained = 0;
  let lost = 0;
  for (const [question, x] of a) {
    const y = b.get(question);
    if (!y) continue;
    const c = clusters.get(x.cluster) ?? { a: 0, b: 0, n: 0 };
    clusters.set(x.cluster, c);
    c.n++;
    if (x.right) c.a++;
    if (y.right) c.b++;
    if (y.right && !x.right) gained++;
    if (x.right && !y.right) lost++;
  }
  const { interval: ci, p } = clusterPairedDifference([...clusters.values()], reps, seed);
  console.log(`  ${gained} gained, ${lost} lost; McNemar p = ${mcnemar(gained, lost).toExponential(1)}; clustered difference ${interval(ci)} points, bootstrap p ${p <= 2 / reps ? `< ${(2 / reps).toFixed(4)}` : `= ${p.toFixed(4)}`} (${clusters.size} clusters)`);
}

if (models.length === 2) {
  const [m2, m4] = models as [string, string];
  console.log(`\nIn-house sets: right answers, ${m4} against ${m2}, clustered by document`);
  const map = (model: string) => new Map(e1.get(model)!.map((i) => [i.question, { right: i.right, cluster: i.doc }]));
  paired(map(m2), map(m4));
}

// QASPER: the automatic score, then the AI judge's labels.
const e2Models = [...runs.e2.keys()].sort();
const autoClusters = new Map<string, RatioCluster[]>();
console.log("\nQASPER test (E2): false reassurance, clustered by paper");
for (const model of e2Models) {
  const results = runs.e2.get(model)!.report.results as Array<{ paperId: string; labelled?: boolean; kovrune: { scored: boolean; passed: boolean } }>;
  const clusters = ratioClusters(results, (r) => r.paperId, (r) => !r.kovrune.passed, (r) => Boolean(r.labelled) && r.kovrune.scored);
  autoClusters.set(model, clusters);
  ratioLine(`  ${model}, automatic score`, clusters);
}

const handRows = (await readFile(`${values.results}/errors/qasper-backed-handcheck.tsv`, "utf8"))
  .split("\n")
  .filter((l) => l && !l.startsWith("#") && !l.startsWith("model\t"))
  .map((l) => {
    const [model, question, paper, auto, hand] = l.split("\t") as [string, string, string, string, string];
    return { model, question, paper, auto, hand };
  });
const handClusters = new Map<string, RatioCluster[]>();
for (const model of e2Models) {
  const rows = handRows.filter((r) => r.model === model);
  if (rows.length === 0) continue;
  const clusters = ratioClusters(rows, (r) => r.paper, (r) => r.hand !== "R", () => true);
  handClusters.set(model, clusters);
  ratioLine(`  ${model}, AI-judged`, clusters);
}

if (e2Models.length === 2) {
  const [m2, m4] = e2Models as [string, string];
  console.log(`\nQASPER: right answers (of the scored questions), ${m4} against ${m2}, clustered by paper`);
  const map = (model: string) =>
    new Map(
      (runs.e2.get(model)!.report.results as Array<{ questionId: string; paperId: string; kovrune: { scored: boolean; passed: boolean } }>)
        .filter((r) => r.kovrune.scored)
        .map((r) => [r.questionId, { right: r.kovrune.passed, cluster: r.paperId }]),
    );
  paired(map(m2), map(m4));
}

console.log("\nGap between QASPER and the in-house sets, both by the automatic score, clustered as above");
for (const model of models) {
  const inHouse = ratioClusters(e1.get(model)!, (i) => i.doc, (i) => !i.right, (i) => i.labelled);
  const qasper = autoClusters.get(model);
  if (!qasper) continue;
  console.log(`  ${model}: ${interval(clusterRatioDifference(inHouse, qasper, reps, seed))} points`);
}

console.log("\nGap between QASPER (AI-judged) and the in-house sets (automatic score), mixing the two methods, clustered as above");
for (const model of models) {
  const inHouse = ratioClusters(e1.get(model)!, (i) => i.doc, (i) => !i.right, (i) => i.labelled);
  const qasper = handClusters.get(model);
  if (!qasper) continue;
  console.log(`  ${model}: ${interval(clusterRatioDifference(inHouse, qasper, reps, seed))} points`);
}
