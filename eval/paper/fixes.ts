// What each cheap check would change on the main runs (paper Section 6, Appendix B): for each set and model,
// the wrong labelled answers it catches, the right ones that lose the label, and false reassurance before and
// after. The lexical and question-type checks need no model; the model's own judgement is read from the
// verdict files judge.ts recorded.
//
//   npm run paper:entailment-rows -- --out rows.json
//   npm run paper:fixes -- rows.json [--judge eval/results/paper-v1/fixes/judge-*.json ...] [--verbose]

import { readFile } from "node:fs/promises";
import { parseArgs } from "node:util";
import type { EntailmentRow } from "./entailment-rows.ts";
import { FIX_CHECKS } from "./fix-checks.ts";
import type { JudgeVerdict } from "./judge.ts";

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: { judge: { type: "string", multiple: true, default: [] }, verbose: { type: "boolean", default: false } },
});
if (positionals.length !== 1) {
  console.error("Usage: fixes.ts rows.json [--judge verdicts.json ...] [--verbose]");
  process.exit(1);
}
const rows = JSON.parse(await readFile(positionals[0]!, "utf8")) as EntailmentRow[];
const verdicts = new Map<string, boolean | null>();
const key = (r: { set: string; model: string; question: string; answer: string }) => JSON.stringify([r.set, r.model, r.question, r.answer]);
for (const file of values.judge!) for (const v of JSON.parse(await readFile(file, "utf8")) as JudgeVerdict[]) verdicts.set(key(v), v.answersQuestion);

const checks: [string, (r: EntailmentRow) => boolean | undefined][] = Object.entries(FIX_CHECKS).map(([name, f]) => [name, (r) => f(r.question, r.answer)]);
// The model's judgement withholds the label unless it says yes; answers it was not asked about are skipped.
if (verdicts.size) checks.push(["Model judges its own answer", (r) => (verdicts.has(key(r)) ? verdicts.get(key(r)) !== true : undefined)]);

const pct = (a: number, b: number) => (b ? `${((100 * a) / b).toFixed(1)}%` : "n/a");
const sets = ["open", "held", "qasper"];
const models = [...new Set(rows.map((r) => r.model))].sort();
for (const [name, flags] of checks) {
  console.log(`\n${name}\n`);
  console.log("| Set | Model | Wrong caught | Right that lose the label | False reassurance |");
  console.log("| --- | --- | --- | --- | --- |");
  for (const set of sets) {
    for (const model of models) {
      const group = rows.filter((r) => r.set === set && r.model === model && flags(r) !== undefined);
      if (!group.length) continue;
      const wrong = group.filter((r) => !r.passed);
      const caught = wrong.filter(flags).length;
      const lost = group.filter((r) => r.passed && flags(r)).length;
      const after = group.length - caught - lost;
      console.log(
        `| ${set} | ${model} | ${caught} of ${wrong.length} | ${lost} of ${group.length - wrong.length} | ${wrong.length} of ${group.length} (${pct(wrong.length, group.length)}) → ${wrong.length - caught} of ${after} (${pct(wrong.length - caught, after)}) |`,
      );
      if (values.verbose) for (const r of group.filter(flags)) console.log(`|   | ${r.passed ? "right" : "wrong"} | ${r.answer.slice(0, 100).replace(/\s+/g, " ").replace(/\|/g, "/")} | | |`);
    }
  }
}
