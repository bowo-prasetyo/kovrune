// Judges recorded report-suite runs against report mode's adoption bar (decision R6,
// docs/report-mode.md#adoption-bar), without a model:
//
//   npm run bench:reportbar -- eval/results/reports-0.114-qwen3.5-4b-q4km.json [more runs ...]
//
// B1  report coverage on `reports`: expected sections whose facts some section gives, at least 60%;
// B2  held-out coverage on `reportsholdout`, as a total: at least 6 of 9 (B2's other half, "not below a
//     baseline on the same harness", is judged by comparing two runs of one harness, which this prints);
// B3  matched sections labelled Quotes found ("Backed by quotes") without their facts: under 10% of those
//     labelled, on both suites together;
// B4  sections that end "not found" or without an answer, on `reports`: at most one in five.
// The bar gates Qwen3.5-4B; other models are judged the same way and reported, not gated.
// Each section is scored again from its recorded answer with today's matcher (eval/harness/report-score.ts).

import { readFile } from "node:fs/promises";
import { reportHoldoutTasks, reportTasks } from "./field/reports.ts";
import { reportUsedPromptCache, type RecordedReportRun } from "./harness/report-repeat.ts";
import { scoreReport, sumScores, type WrittenSection } from "./harness/report-score.ts";

const files = process.argv.slice(2).filter((a) => !a.startsWith("--"));
if (!files.length) {
  console.error("Give one or more report runs, e.g. npm run bench:reportbar -- eval/results/reports-0.55-qwen3.5-4b-q4km.json");
  process.exit(1);
}

interface Run {
  harnessVersion: string;
  environment: { modelId: string };
  results: Array<{ suite: "reports" | "reportsholdout"; taskId: string; plan: { sections: string[]; fallback?: boolean }; sections: WrittenSection[] }>;
}

const tasks = [...reportTasks, ...reportHoldoutTasks];
const pct = (n: number, d: number) => (d ? `${Math.round((100 * n) / d)}%` : "–");
const mark = (ok: boolean) => (ok ? "✅ met" : "❌ not met");

for (const file of files) {
  const run = JSON.parse(await readFile(file, "utf8")) as Run;
  const totals = (suite: Run["results"][number]["suite"]) => {
    const results = run.results.filter((r) => r.suite === suite);
    const scores = results.map((r) => scoreReport(tasks.find((t) => t.id === r.taskId)!, r.plan, r.sections));
    const sections = results.flatMap((r) => r.sections);
    return { reports: results.length, sum: sumScores(scores), written: sections.length, unanswered: sections.filter((s) => s.status === "not-found" || !s.answer.trim()).length };
  };
  const open = totals("reports");
  const held = totals("reportsholdout");
  const labelled = open.sum.labelled + held.sum.labelled;
  const labelledWrong = open.sum.labelledWrong + held.sum.labelledWrong;

  const b1 = open.sum.expected > 0 && open.sum.covered / open.sum.expected >= 0.6;
  const b2 = held.sum.covered >= 6;
  const b3 = labelled === 0 || labelledWrong / labelled < 0.1;
  const b4 = open.written > 0 && open.unanswered / open.written <= 0.2;
  const gated = run.environment.modelId.replace(/-q4km$/, "") === "qwen3.5-4b";

  const cache = reportUsedPromptCache(run as unknown as RecordedReportRun);
  if (cache !== false) console.log(`\nWarning: ${file.split("/").pop()} ${cache ? "used" : "may have used"} the model server's prompt cache, so a report can depend on the ones run before it: compare it only with a run that did too.`);
  console.log(`\n${file.split("/").pop()} (harness ${run.harnessVersion}, ${run.environment.modelId}${gated ? "" : ": reported, not gated"}): ${open.reports} open and ${held.reports} held-out reports`);
  console.log("| # | Measure | Bar | Result | |");
  console.log("| --- | --- | --- | --- | --- |");
  console.log(`| B1 | Report coverage, \`reports\` | ≥ 60% | ${open.sum.covered} of ${open.sum.expected} (${pct(open.sum.covered, open.sum.expected)}) | ${mark(b1)} |`);
  console.log(`| B2 | Held-out coverage, total | ≥ 6 of 9, and not below a same-harness baseline | ${held.sum.covered} of ${held.sum.expected} | ${mark(b2)} |`);
  console.log(`| B3 | Labelled Backed by quotes without their facts | < 10% of those labelled | ${labelledWrong} of ${labelled} (${pct(labelledWrong, labelled)}) | ${mark(b3)} |`);
  console.log(`| B4 | Sections "not found" or without an answer, \`reports\` | ≤ 1 in 5 | ${open.unanswered} of ${open.written} (${pct(open.unanswered, open.written)}) | ${mark(b4)} |`);
  console.log(`${b1 && b2 && b3 && b4 ? "Meets" : "Does not meet"} the adoption bar${gated ? "" : " (not gated for this model)"}.`);
}
