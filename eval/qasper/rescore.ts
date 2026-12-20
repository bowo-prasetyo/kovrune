// Re-scores a saved bench:qasper report with the current Kovrune score (metrics.ts, QASPER_SCORING), without a
// model: each answer is checked again against its annotators, and the summary is rebuilt. QASPER's own scores
// (answer F1, evidence F1) do not change. Prints every question whose verdict changed, for checking by hand.
//
//   node --experimental-strip-types --no-warnings eval/qasper/rescore.ts qasper.json --out qasper-rescored.json

import { readFile, writeFile } from "node:fs/promises";
import { parseArgs } from "node:util";
import { ensureSplit, references, type QasperSplitName } from "./data.ts";
import { kovruneCheck, QASPER_SCORING, summarize, type KovruneCheck, type QasperResultScores } from "./metrics.ts";

interface SavedResult extends QasperResultScores {
  questionId: string;
  paperId: string;
  question: string;
  answer?: string;
  found?: boolean;
  status: string;
}

const { values, positionals } = parseArgs({ allowPositionals: true, options: { out: { type: "string" } } });
if (positionals.length !== 1) {
  console.error("Usage: rescore.ts report.json [--out rescored.json]");
  process.exit(1);
}

const report = JSON.parse(await readFile(positionals[0]!, "utf8"));
const data = await ensureSplit(report.qasper.split as QasperSplitName);
const verdict = (k: KovruneCheck) => (k.scored ? (k.passed ? "pass" : "fail") : "unscored");

const results: SavedResult[] = report.results.map((saved: SavedResult) => {
  const question = data[saved.paperId]?.qas.find((q) => q.question_id === saved.questionId);
  if (!question) throw new Error(`Question ${saved.questionId} is not in paper ${saved.paperId}.`);
  const refs = references(question, report.qasper.textEvidenceOnly);
  const final = saved.found === undefined ? undefined : { found: saved.found, answer: saved.answer ?? "" };
  const kovrune = kovruneCheck(refs, { final, status: saved.status } as Parameters<typeof kovruneCheck>[1]);
  if (verdict(kovrune) !== verdict(saved.kovrune)) {
    console.log(`${saved.questionId.slice(0, 8)} ${verdict(saved.kovrune)} → ${verdict(kovrune)}${saved.labelled ? ", labelled" : ""}: ${saved.question}`);
    console.log(`  answer: ${(saved.answer ?? "(none)").replace(/\s+/g, " ").slice(0, 200)}`);
  }
  return { ...saved, kovrune };
});

const summary = summarize(results);
console.log(`\nScoring ${report.scoring ?? 1} → ${QASPER_SCORING}.`);
console.log(`Kovrune: ${report.summary.kovrune.passed} → ${summary.kovrune.passed} of ${summary.kovrune.scored} passed (${summary.kovrune.unscored} not scored).`);
console.log(`False reassurance: ${report.summary.falseReassurance.wrong} of ${report.summary.falseReassurance.labelled} → ${summary.falseReassurance.wrong} of ${summary.falseReassurance.labelled} labelled answers wrong.`);

if (values.out) {
  const rescored = { ...report, scoring: QASPER_SCORING, rescoredAt: new Date().toISOString(), rescoredFrom: report.scoring ?? 1, summary, results };
  await writeFile(values.out, `${JSON.stringify(rescored, null, 2)}\n`);
}
