// How much the AI judge's cut inputs could move its QASPER false reassurance (paper Appendix E). The judge read the
// backed answers in three batches by the automatic verdict, each with its own cuts, applied after collapsing runs of
// white space: the answer to 400 characters (wrong), 700 (right) or 800 (unscored), and each reference, written as
// "[type] answer", to 220, 220 or 400 characters (qasper-backed-handcheck.tsv). This counts, per model, the rows where either cut shortened something, split by the judge's label, and gives the two
// extremes: every cut row it judged wrong was in fact right (the low end), or every cut row it judged right was in
// fact wrong (the high end). Then, on the author's blind sample, how often the author and the judge disagree on cut
// rows and on the others. Reads the recorded runs and the QASPER test split (downloaded once by the harness); no model.
//
//   npm run paper:truncation [-- --results eval/results/paper-v1]

import { readdir, readFile } from "node:fs/promises";
import { parseArgs } from "node:util";
import { ensureSplit, references, type QasperQuestion } from "../qasper/data.ts";

/** The cuts of each batch, by the automatic verdict: [answer characters, characters of each "[type] answer" reference]. */
const CUTS: Record<string, [number, number]> = { wrong: [400, 220], right: [700, 220], unscored: [800, 400] };
const flat = (text: string) => text.replace(/\s+/g, " ");

const { values } = parseArgs({ options: { results: { type: "string", default: "eval/results/paper-v1" } } });
const dir = values.results;
const table = async (file: string) =>
  (await readFile(file, "utf8"))
    .split("\n")
    .filter((line) => line && !line.startsWith("#"))
    .slice(1)
    .map((line) => line.split("\t"));

const questions = new Map<string, QasperQuestion>();
for (const paper of Object.values(await ensureSplit("test"))) for (const q of paper.qas) questions.set(q.question_id.slice(0, 8), q);

const answers = new Map<string, string>();
for (const file of (await readdir(dir)).filter((f) => /^e2-qasper-test-.*\.json$/.test(f))) {
  const model = file.match(/(qwen3\.5-[24]b-q4km)/)?.[1];
  if (!model) continue;
  const report = JSON.parse(await readFile(`${dir}/${file}`, "utf8")) as { results: Array<{ questionId: string; labelled?: boolean; answer: string }> };
  for (const r of report.results) if (r.labelled) answers.set(`${model}/${r.questionId.slice(0, 8)}`, r.answer);
}

const human = new Map((await table(`${dir}/errors/blind-sample-human.tsv`)).map(([, model, question, label]) => [`${model}/${question}`, label === "R"]));
const perModel = new Map<string, { rows: number; wrong: number; cutWrong: number; cutRight: number; cutAnswers: number; cutReferences: number }>();
const sample = { cut: 0, cutDisagree: 0, other: 0, otherDisagree: 0 };
for (const [model, question, , auto, label] of await table(`${dir}/errors/qasper-backed-handcheck.tsv`)) {
  const key = `${model}/${question}`;
  const answer = answers.get(key);
  const q = questions.get(question!);
  if (answer === undefined || !q) throw new Error(`${key}: no recorded backed answer or QASPER question`);
  const cuts = CUTS[auto!];
  if (!cuts) throw new Error(`${key}: unknown automatic verdict ${auto}`);
  const right = label === "R";
  const cutAnswer = flat(answer).length > cuts[0];
  const cutReference = references(q).some((r) => flat(`[${r.type}] ${r.answer}`).length > cuts[1]);
  const m = perModel.get(model!) ?? { rows: 0, wrong: 0, cutWrong: 0, cutRight: 0, cutAnswers: 0, cutReferences: 0 };
  perModel.set(model!, m);
  m.rows++;
  if (!right) m.wrong++;
  if (cutAnswer) m.cutAnswers++;
  if (cutReference) m.cutReferences++;
  if (cutAnswer || cutReference) right ? m.cutRight++ : m.cutWrong++;
  const author = human.get(key);
  if (author !== undefined) {
    const disagree = author !== right;
    if (cutAnswer || cutReference) {
      sample.cut++;
      if (disagree) sample.cutDisagree++;
    } else {
      sample.other++;
      if (disagree) sample.otherDisagree++;
    }
  }
}

const pct = (k: number, n: number) => `${((100 * k) / n).toFixed(1)}%`;
console.log("AI-judged false reassurance and the rows whose answer or a reference was cut (batch cuts: wrong 400/220, right 700/220, unscored 800/400)");
let all = 0;
for (const [model, m] of [...perModel].sort()) {
  const cut = m.cutWrong + m.cutRight;
  all += cut;
  console.log(
    `  ${model}: FR ${m.wrong}/${m.rows} (${pct(m.wrong, m.rows)}); cut rows ${cut} (${m.cutAnswers} answers, ${m.cutReferences} with a reference cut), judged wrong ${m.cutWrong}, right ${m.cutRight}; ` +
      `low end (${m.wrong} - ${m.cutWrong})/${m.rows} = ${pct(m.wrong - m.cutWrong, m.rows)}, high end (${m.wrong} + ${m.cutRight})/${m.rows} = ${pct(m.wrong + m.cutRight, m.rows)}`,
  );
}
console.log(`  cut rows in all: ${all}`);
console.log(`\nAuthor against the AI judge on the blind sample: disagree on ${sample.cutDisagree} of ${sample.cut} cut rows and ${sample.otherDisagree} of ${sample.other} others`);
