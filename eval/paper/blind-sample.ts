// The blind sample for a human check of the AI judge's QASPER labels (paper Section 5): a random sample of the
// backed answers in eval/results/paper-v1/errors/qasper-backed-handcheck.tsv, stratified by model in proportion
// to its backed answers, then shuffled together so that the order says nothing about the model.
//
//   npm run paper:blind-sample -- --key eval/results/paper-v1/errors/blind-sample.tsv [--sheet OUT.json]
//
// --key writes the sample (row number, model, question, paper), with no text and no label, so the draw can be
// checked and the human labels joined to it later. --sheet writes, for each row, the question, every annotator's
// reference answer and the system's answer, which is QASPER text: write it outside the repository. The sheet
// leaves out the model, the AI judge's label and the automatic score. No model; --sheet needs the QASPER test data
// (npm run bench:qasper downloads it).

import { readFile, writeFile } from "node:fs/promises";
import { parseArgs } from "node:util";
import { ensureSplit, references } from "../qasper/data.ts";
import { seeded } from "./bootstrap.ts";
import { loadPaperRuns } from "./runs.ts";

const { values } = parseArgs({
  options: {
    results: { type: "string", default: "eval/results/paper-v1" },
    size: { type: "string", default: "60" },
    seed: { type: "string", default: "1" },
    key: { type: "string" },
    sheet: { type: "string" },
  },
});
const size = Number(values.size);
const random = seeded(Number(values.seed));

interface Row { model: string; question: string; paper: string }
const rows: Row[] = (await readFile(`${values.results}/errors/qasper-backed-handcheck.tsv`, "utf8"))
  .split("\n")
  .filter((line) => line && !line.startsWith("#") && !line.startsWith("model\t"))
  .map((line) => {
    const [model, question, paper] = line.split("\t");
    return { model: model!, question: question!, paper: paper! };
  });

function shuffle<T>(items: T[]): T[] {
  const out = [...items];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [out[i], out[j]] = [out[j]!, out[i]!];
  }
  return out;
}

// Proportional allocation by largest remainder, models in sorted order so that the draw is fixed.
const models = [...new Set(rows.map((r) => r.model))].sort();
const shares = models.map((m) => (size * rows.filter((r) => r.model === m).length) / rows.length);
const counts = shares.map(Math.floor);
const byRemainder = models.map((_, i) => i).sort((a, b) => shares[b]! - counts[b]! - (shares[a]! - counts[a]!) || a - b);
for (let k = 0; counts.reduce((a, b) => a + b, 0) < size; k++) counts[byRemainder[k]!]!++;
const sample = shuffle(models.flatMap((m, i) => shuffle(rows.filter((r) => r.model === m)).slice(0, counts[i])));

console.log(`Blind sample: ${sample.length} of ${rows.length} backed answers, seed ${values.seed}; ${models.map((m, i) => `${m} ${counts[i]}`).join(", ")}`);

if (values.key) {
  const lines = [
    `# Blind sample for a human check of the AI judge's labels (eval/paper/blind-sample.ts, seed ${values.seed}): ${sample.length} of the ${rows.length} backed`,
    "# QASPER answers in qasper-backed-handcheck.tsv, stratified by model and shuffled. No text and no label; row is the sheet's row number.",
    "row\tmodel\tquestion\tpaper",
    ...sample.map((r, i) => `${i + 1}\t${r.model}\t${r.question}\t${r.paper}`),
  ];
  await writeFile(values.key, `${lines.join("\n")}\n`);
}

if (values.sheet) {
  const runs = await loadPaperRuns(values.results!, ensureSplit);
  const data = await ensureSplit("test");
  const sheet = sample.map((r, i) => {
    const result = runs.e2.get(r.model)!.report.results.find((x) => x.questionId.startsWith(r.question));
    if (!result) throw new Error(`${r.model}/${r.question}: not in the recorded runs.`);
    const question = data[result.paperId]!.qas.find((q) => q.question_id === result.questionId)!;
    return {
      row: i + 1,
      question: result.question,
      references: references(question).map((ref) => ({ type: ref.type, answer: ref.answer })),
      answer: result.answer ?? "",
    };
  });
  await writeFile(values.sheet, JSON.stringify(sheet, null, 1));
}
