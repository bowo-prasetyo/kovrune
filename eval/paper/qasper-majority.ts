// The QASPER test runs re-scored with the annotators combined three ways (eval/paper/majority.ts): any
// annotator (the paper's score), a majority with even splits passing (the hand check's rule), and a strict
// majority. Prints, per model and rule, right answers, false reassurance and coverage, and how many answers
// change. No model; needs the QASPER test data (npm run bench:qasper downloads it).
//
//   npm run paper:majority

import { parseArgs } from "node:util";
import { wilson } from "../harness/stats.ts";
import { ensureSplit, references, sampleQuestions } from "../qasper/data.ts";
import { combinedCheck, ruleSummary, type AnnotatorRule } from "./majority.ts";
import { loadPaperRuns } from "./runs.ts";

const { values } = parseArgs({ options: { results: { type: "string", default: "eval/results/paper-v1" } } });
const runs = await loadPaperRuns(values.results!, ensureSplit);
const rules: AnnotatorRule[] = ["any", "majority", "strict"];
const pct = (x: number) => `${(100 * x).toFixed(1)}%`;

for (const model of [...runs.e2.keys()].sort()) {
  const { report } = runs.e2.get(model)!;
  const split = await ensureSplit(report.qasper.split);
  const byId = new Map(sampleQuestions(split, report.qasper).map((s) => [s.question.question_id, s.question]));
  const answers = report.results.map((saved) => {
    const question = byId.get(saved.questionId);
    if (!question) throw new Error(`${saved.questionId} is not in the sample.`);
    return {
      refs: references(question, report.qasper.textEvidenceOnly),
      result: { status: saved.status, final: saved.found === undefined ? undefined : { found: saved.found, answer: saved.answer ?? "" } } as never,
      labelled: saved.labelled,
      saved,
      annotators: question.answers.length,
    };
  });
  console.log(`\n${model}: ${answers.length} questions`);
  const annotatorCounts = new Map<number, number>();
  for (const a of answers) annotatorCounts.set(a.annotators, (annotatorCounts.get(a.annotators) ?? 0) + 1);
  console.log(`  annotators per question: ${[...annotatorCounts].sort((x, y) => x[0] - y[0]).map(([k, n]) => `${k}: ${n}`).join(", ")}`);
  for (const rule of rules) {
    const s = ruleSummary(answers, rule);
    const [lo, hi] = wilson(s.wrongLabelled, s.labelled);
    console.log(
      `  ${rule.padEnd(8)} right ${s.right}/${s.scored} (${pct(s.right / s.scored)}), false reassurance ${s.wrongLabelled}/${s.labelled} (${pct(s.wrongLabelled / s.labelled)}, Wilson ${pct(lo)}-${pct(hi)}), coverage ${s.rightLabelled}/${s.right} (${pct(s.rightLabelled / s.right)})`,
    );
  }
  // The answers whose verdict changes from the paper's score, and whether each is labelled backed.
  for (const rule of ["majority", "strict"] as const) {
    const changed = answers.filter((a) => {
      const any = combinedCheck(a.refs, a.result, "any");
      const other = combinedCheck(a.refs, a.result, rule);
      return any.scored && any.passed !== other.passed;
    });
    console.log(`  ${rule}: ${changed.length} verdicts change from "any" (${changed.filter((a) => a.labelled).length} of them backed): ${changed.map((a) => `${a.saved.questionId.slice(0, 8)}${a.labelled ? "*" : ""}`).join(" ")}`);
  }
}
