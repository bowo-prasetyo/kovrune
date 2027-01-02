// Whether two recorded report-suite runs wrote the same reports, without a model (harness 0.130.0):
//
//   npm run bench:reportsame -- eval/results/reports-a.json eval/results/reports-b.json
//
// For each report both runs wrote: the same plan, and how many sections have the same question, answer,
// status and label. Runs of the same code, build, model file and machine with the prompt cache off
// should repeat in full, whatever ran before each report. Held-out reports are listed by ID only.

import { readFile } from "node:fs/promises";
import { compareReportRuns, reportUsedPromptCache, type RecordedReportRun } from "./harness/report-repeat.ts";

const files = process.argv.slice(2).filter((a) => !a.startsWith("--"));
if (files.length !== 2) {
  console.error("Give two report runs, e.g. npm run bench:reportsame -- eval/results/reports-a.json eval/results/reports-b.json");
  process.exit(1);
}
const [a, b] = (await Promise.all(files.map(async (f) => JSON.parse(await readFile(f, "utf8")) as RecordedReportRun))) as [RecordedReportRun, RecordedReportRun];
for (const [file, run] of [[files[0]!, a], [files[1]!, b]] as const) {
  const cache = reportUsedPromptCache(run);
  if (cache !== false) console.log(`Warning: ${file} ${cache ? "used" : "may have used"} the model server's prompt cache, so its reports can depend on the ones run before them.`);
}
const rows = compareReportRuns(a, b);
console.log("| Report | Plan | Sections the same |");
console.log("| --- | --- | --- |");
for (const r of rows) console.log(`| ${r.taskId} | ${r.planSame ? "same" : "differs"} | ${r.planSame ? `${r.sectionsSame} of ${r.sections}` : "–"} |`);
const same = rows.filter((r) => r.planSame && r.sectionsSame === r.sections).length;
console.log(`\n${same} of ${rows.length} reports the same in full.`);
