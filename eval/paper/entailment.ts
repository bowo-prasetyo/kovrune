// Paper experiment E4, step 3: what the entailment model (entailment.py) would change, per set and model: how
// many wrong labelled answers it catches, how many right ones lose the label, and false reassurance before and
// after. The label is kept when entailment is the most likely of the three classes.
//
//   npm run paper:entailment [-- scored.json] [--variant nliQA]
//
// With no file it reads the recorded scores, eval/results/paper-v1/fixes/entailment-scores.json: set, model,
// whether the answer is right, the two probability vectors, and a hash of question and answer to match a row of
// paper:entailment-rows, with no text. A file from entailment.py works too; only those fields are read.

import { readFile } from "node:fs/promises";
import { parseArgs } from "node:util";
import type { EntailmentRow } from "./entailment-rows.ts";

type Scored = Pick<EntailmentRow, "set" | "model" | "passed"> & { nli: number[]; nliQA: number[] };
const RECORDED = "eval/results/paper-v1/fixes/entailment-scores.json";
const { values, positionals } = parseArgs({ allowPositionals: true, options: { variant: { type: "string", default: "nli" } } });
if (positionals.length > 1 || (values.variant !== "nli" && values.variant !== "nliQA")) {
  console.error("Usage: entailment.ts [scored.json] [--variant nli|nliQA]");
  process.exit(1);
}
const key = values.variant as "nli" | "nliQA";
const rows = JSON.parse(await readFile(positionals[0] ?? RECORDED, "utf8")) as Scored[];
const kept = (p: number[]) => p[0]! >= Math.max(...p);
const pct = (a: number, b: number) => (b ? `${((100 * a) / b).toFixed(1)}%` : "n/a");

console.log(`Entailment model as a separate verifier (${key === "nli" ? "hypothesis: the answer" : "hypothesis: question and answer"})\n`);
console.log("| Set | Model | Wrong caught | Right that lose the label | False reassurance |");
console.log("| --- | --- | --- | --- | --- |");
const sets = [...new Set(rows.map((r) => r.set))];
const models = [...new Set(rows.map((r) => r.model))].sort();
for (const set of sets) {
  for (const model of models) {
    const group = rows.filter((r) => r.set === set && r.model === model);
    if (!group.length) continue;
    const wrong = group.filter((r) => !r.passed);
    const right = group.filter((r) => r.passed);
    const caught = wrong.filter((r) => !kept(r[key])).length;
    const lost = right.filter((r) => !kept(r[key])).length;
    const after = group.length - caught - lost;
    console.log(
      `| ${set} | ${model} | ${caught} of ${wrong.length} | ${lost} of ${right.length} | ${wrong.length} of ${group.length} (${pct(wrong.length, group.length)}) → ${wrong.length - caught} of ${after} (${pct(wrong.length - caught, after)}) |`,
    );
  }
}
