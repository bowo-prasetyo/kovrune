// Loads the paper's main runs (eval/results/paper-v1/, eval/paper/README.md) as one report per model and
// experiment: every E1 unit report of a model concatenated, and the E2 QASPER units in sample order. Checks
// that each unit finished, that no question was answered twice, and that the E2 units together hold exactly
// the sampled questions.

import { readdir, readFile } from "node:fs/promises";
import type { Report, TaskResult } from "../harness/benchmark.ts";
import { sampleQuestions, type QasperSplit } from "../qasper/data.ts";
import { summarize, type QasperResultScores, type QasperSummary } from "../qasper/metrics.ts";

/** One saved QASPER answer, as bench:qasper writes it (eval/qasper.ts). */
export interface QasperSaved extends QasperResultScores {
  questionId: string;
  paperId: string;
  question: string;
  answer?: string;
  found?: boolean;
  status: string;
  quotes: Array<{ quote: string; verified: boolean }>;
  actions: string[];
  replies: Array<{ output: string }>;
}

export interface QasperReport {
  harnessVersion: string;
  scoring: number;
  complete: boolean;
  qasper: { version: string; split: "train" | "dev" | "test"; seed: number; count: number; textEvidenceOnly: boolean };
  environment: { modelId: string; notes?: string } & Record<string, unknown>;
  summary: QasperSummary;
  results: QasperSaved[];
}

export interface PaperRuns {
  /** Per model ID (environment.modelId): every E1 answer in one report. */
  e1: Map<string, { report: Report; files: string[] }>;
  /** Per model ID: the E2 answers in sample order, their summary rebuilt, and the predictions file's lines. */
  e2: Map<string, { report: QasperReport; files: string[]; predictions: string[] }>;
}

const E1_FILE = /^e1-.+\.json$/;
const E2_FILE = /^e2-.+(?<!-pred)\.json$/;

export async function loadPaperRuns(dir: string, splitData?: (split: QasperReport["qasper"]["split"]) => Promise<QasperSplit>): Promise<PaperRuns> {
  const files = (await readdir(dir)).sort();
  const e1 = new Map<string, { report: Report; files: string[] }>();
  const e2Units = new Map<string, Array<{ file: string; report: QasperReport; predictions: string[] }>>();
  for (const file of files) {
    if (E1_FILE.test(file)) {
      const report = JSON.parse(await readFile(`${dir}/${file}`, "utf8")) as Report;
      if (!report.complete) throw new Error(`${file} did not finish.`);
      const model = report.environment.modelId;
      const entry = e1.get(model);
      if (entry) {
        entry.report.results.push(...report.results);
        entry.files.push(file);
      } else e1.set(model, { report: { ...report, results: [...report.results] }, files: [file] });
    } else if (E2_FILE.test(file)) {
      const report = JSON.parse(await readFile(`${dir}/${file}`, "utf8")) as QasperReport;
      if (!report.complete) throw new Error(`${file} did not finish.`);
      const predictions = (await readFile(`${dir}/${file.replace(/\.json$/, "-pred.jsonl")}`, "utf8")).split("\n").filter(Boolean);
      const model = report.environment.modelId;
      e2Units.set(model, [...(e2Units.get(model) ?? []), { file, report, predictions }]);
    }
  }
  for (const [model, { report }] of e1) assertUnique(model, report.results.map((r: TaskResult) => `${r.suite}/${r.taskId}/${r.mode}`));

  const e2: PaperRuns["e2"] = new Map();
  for (const [model, units] of e2Units) e2.set(model, await mergeQasper(model, units, splitData));
  return { e1, e2 };
}

/** The QASPER units of one model as one report, in sample order, with its summary rebuilt. */
export async function mergeQasper(
  model: string,
  units: Array<{ file: string; report: QasperReport; predictions: string[] }>,
  splitData?: (split: QasperReport["qasper"]["split"]) => Promise<QasperSplit>,
): Promise<{ report: QasperReport; files: string[]; predictions: string[] }> {
  const first = units[0]!.report;
  for (const { file, report } of units) {
    const same = report.scoring === first.scoring && JSON.stringify(report.qasper) === JSON.stringify(first.qasper) && report.harnessVersion === first.harnessVersion;
    if (!same) throw new Error(`${file} differs from ${units[0]!.file} in harness, scoring or sample.`);
  }
  const results = units.flatMap((u) => u.report.results);
  const predictions = units.flatMap((u) => u.predictions);
  assertUnique(model, results.map((r) => r.questionId));
  let order = results.map((r) => r.questionId);
  if (splitData) {
    const sampled = sampleQuestions(await splitData(first.qasper.split), first.qasper).map((s) => s.question.question_id);
    if (sampled.length !== results.length || !sampled.every((id) => order.includes(id))) {
      throw new Error(`${model}: the QASPER units hold ${results.length} questions, not the ${sampled.length} sampled with seed ${first.qasper.seed}.`);
    }
    order = sampled;
  }
  const rank = new Map(order.map((id, i) => [id, i]));
  results.sort((a, b) => rank.get(a.questionId)! - rank.get(b.questionId)!);
  const predRank = (line: string) => rank.get((JSON.parse(line) as { question_id: string }).question_id)!;
  predictions.sort((a, b) => predRank(a) - predRank(b));
  const notes = `${first.environment.notes?.replace(/; unit [^;]*$/, "") ?? ""}; merged from ${units.length} units`;
  return {
    report: { ...first, environment: { ...first.environment, notes }, summary: summarize(results), results },
    files: units.map((u) => u.file),
    predictions,
  };
}

function assertUnique(model: string, keys: string[]) {
  const seen = new Set<string>();
  for (const key of keys) {
    if (seen.has(key)) throw new Error(`${model}: ${key} was answered twice.`);
    seen.add(key);
  }
}
