// QASPER, a public benchmark of questions over full NLP papers (eval/qasper/README.md), answered by Kovrune
// with each paper as the only document in its library:
//
//   npm run bench:qasper -- --base-url http://127.0.0.1:8080/v1 --model qwen3.5-4b-q4km \
//     --extra-body '{"chat_template_kwargs":{"enable_thinking":false}}' --split dev --count 50 --out qasper.json
//
// The first run downloads the split (eval/qasper/data.ts). The report gives QASPER's answer F1 and evidence
// F1, Kovrune's own task success and false reassurance (eval/qasper/metrics.ts), and every model reply, as
// bench:endpoint records them. --predictions and --gold write the files the official evaluator reads:
//
//   python3 eval/qasper/data/qasper_evaluator.py --predictions p.jsonl --gold g.json
//
// A saved report is re-scored after a change to Kovrune's own score (QASPER_SCORING), with no model:
//
//   node --experimental-strip-types --no-warnings eval/qasper/rescore.ts qasper.json --out qasper-rescored.json
//
// Develop on the dev split. The test split is for the paper's final numbers: run it once, on a frozen harness.
// The prompt cache is off unless --prompt-cache, as in bench:endpoint. Ctrl+C stops after the current
// question; the finished ones are still written.

import { arch, cpus, platform, totalmem } from "node:os";
import { writeFile } from "node:fs/promises";
import { parseArgs } from "node:util";
import { ResearchLibrary, runResearch } from "../src/agent/research.ts";
import { ReplayingModel, type RecordedCall } from "../src/agent/replay.ts";
import { describeSelfCheck, runSelfCheck } from "../src/agent/self-check.ts";
import { labelledQuotesFound } from "../src/agent/support.ts";
import { LocalEndpointModel } from "../src/models/local-endpoint.ts";
import { HARNESS_VERSION } from "./harness/benchmark.ts";
import { benchExtraBody } from "./harness/request.ts";
import { corpus } from "./tasks/corpus.ts";
import { ensureSplit, goldSubset, paperDocument, QASPER_VERSION, references, sampleQuestions, type QasperSplitName } from "./qasper/data.ts";
import { answerF1, evidenceF1, kovruneCheck, predictedEvidence, QASPER_SCORING, submittedAnswer, summarize, type QasperResultScores } from "./qasper/metrics.ts";

const { values } = parseArgs({
  options: {
    "base-url": { type: "string", default: "http://127.0.0.1:8080/v1" },
    model: { type: "string" },
    context: { type: "string", default: "4096" },
    "api-key": { type: "string" },
    "extra-body": { type: "string" },
    "prompt-cache": { type: "boolean", default: false },
    split: { type: "string", default: "dev" },
    count: { type: "string", default: "50" },
    seed: { type: "string", default: "1" },
    /** Run only these question IDs (comma-separated) from the sample. */
    questions: { type: "string" },
    "text-evidence-only": { type: "boolean", default: false },
    "ignore-self-check": { type: "boolean", default: false },
    notes: { type: "string" },
    out: { type: "string" },
    predictions: { type: "string" },
    gold: { type: "string" },
  },
});

if (!values.model) {
  console.error("Missing --model, e.g. --model qwen3.5-4b-q4km");
  process.exit(1);
}
const split = values.split as QasperSplitName;
if (!["train", "dev", "test"].includes(split)) {
  console.error(`Unknown --split "${values.split}". Use dev or test.`);
  process.exit(1);
}

const contextLength = Number(values.context);
const extraBody = benchExtraBody(values["extra-body"] ? JSON.parse(values["extra-body"]) : undefined, values["prompt-cache"]);
const model = new LocalEndpointModel({ baseUrl: values["base-url"], model: values.model, contextLength, apiKey: values["api-key"], extraBody });

const controller = new AbortController();
process.once("SIGINT", () => {
  console.log("\nStopping after the current question. Press Ctrl+C again to quit immediately.");
  controller.abort();
  process.once("SIGINT", () => process.exit(130));
});

const data = await ensureSplit(split);
const only = values.questions?.split(",");
const sampled = sampleQuestions(data, { count: Number(values.count), seed: Number(values.seed) }).filter((s) => !only || only.includes(s.question.question_id));
console.log(`QASPER ${QASPER_VERSION} ${split}: ${sampled.length} questions (seed ${values.seed}).`);

console.log("Running the self-check…");
const selfCheck = await runSelfCheck(model, { signal: controller.signal, documents: corpus });
for (const line of describeSelfCheck(selfCheck)) console.log(line);
if (!selfCheck.passed && !values["ignore-self-check"]) {
  console.error("Self-check failed, so the run did not start. Pass --ignore-self-check to run anyway.");
  process.exit(1);
}

export interface QasperResult extends QasperResultScores {
  questionId: string;
  paperId: string;
  question: string;
  /** Each annotator's answer type. */
  referenceTypes: string[];
  answer?: string;
  found?: boolean;
  status: string;
  submitted: string;
  evidence: string[];
  quotes: Array<{ quote: string; verified: boolean }>;
  wallMs: number;
  actions: string[];
  replies: RecordedCall[];
}

const results: QasperResult[] = [];
for (const [index, { paperId, question }] of sampled.entries()) {
  if (controller.signal.aborted) break;
  const { document, units } = paperDocument(paperId, data[paperId]!);
  const refs = references(question, values["text-evidence-only"]);
  const started = performance.now();
  let replies: RecordedCall[] = [];
  const recording = new ReplayingModel(model, { onRecord: (calls) => (replies = calls) });
  const research = await runResearch({ question: question.question.trim(), library: new ResearchLibrary([document]), model: recording, constrained: true, signal: controller.signal });
  if (controller.signal.aborted) break;
  const submitted = submittedAnswer(research);
  const evidence = predictedEvidence(research, document.text, units);
  const answer = answerF1(submitted, refs);
  const result: QasperResult = {
    questionId: question.question_id,
    paperId,
    question: question.question.trim(),
    referenceTypes: refs.map((r) => r.type),
    ...(research.final ? { answer: research.final.answer, found: research.final.found } : {}),
    status: research.status,
    submitted,
    evidence,
    quotes: research.evidence.map(({ quote, verified }) => ({ quote, verified })),
    answerF1: answer.f1,
    answerType: answer.type,
    evidenceF1: evidenceF1(evidence, refs),
    labelled: labelledQuotesFound(research.status, research.evidence, research.support),
    kovrune: kovruneCheck(refs, research),
    wallMs: Math.round(performance.now() - started),
    actions: research.agent.calls.map((call) => (call.valid ? `${call.tool}${call.rejected ? " (rejected)" : ""} ${JSON.stringify(call.args)}` : `invalid: ${call.error ?? "unknown"}`).slice(0, 160)),
    replies,
  };
  results.push(result);
  const kovrune = result.kovrune.scored ? (result.kovrune.passed ? "pass" : "fail") : "unscored";
  console.log(
    `[${index + 1}/${sampled.length}] ${question.question_id.slice(0, 8)} answer F1 ${result.answerF1.toFixed(2)}, evidence F1 ${result.evidenceF1.toFixed(2)}, Kovrune ${kovrune}${result.labelled ? ", labelled" : ""} (${Math.round(result.wallMs / 1000)} s)`,
  );
}

const summary = summarize(results);
console.log(`\nAnswer F1 ${summary.answerF1}, evidence F1 ${summary.evidenceF1} over ${summary.questions} questions.`);
console.log(`Kovrune: ${summary.kovrune.passed} of ${summary.kovrune.scored} passed (${summary.kovrune.unscored} free-form only, not scored).`);
console.log(`False reassurance: ${summary.falseReassurance.wrong} of ${summary.falseReassurance.labelled} labelled answers wrong.`);

if (values.out) {
  const report = {
    harnessVersion: HARNESS_VERSION,
    scoring: QASPER_SCORING,
    createdAt: new Date().toISOString(),
    complete: results.length === sampled.length,
    qasper: { version: QASPER_VERSION, split, seed: Number(values.seed), count: Number(values.count), textEvidenceOnly: values["text-evidence-only"] },
    environment: {
      runtime: "local-endpoint",
      modelId: values.model,
      contextLength,
      hardware: { platform: platform(), arch: arch(), cpu: cpus()[0]?.model, cpuCores: cpus().length, memoryGb: Math.round(totalmem() / 2 ** 30), endpoint: values["base-url"] },
      extraBody,
      notes: values.notes,
    },
    selfCheck,
    summary,
    results,
  };
  await writeFile(values.out, `${JSON.stringify(report, null, 2)}\n`);
}
if (values.predictions) {
  const lines = results.map((r) => JSON.stringify({ question_id: r.questionId, predicted_answer: r.submitted, predicted_evidence: r.evidence }));
  await writeFile(values.predictions, `${lines.join("\n")}\n`);
}
if (values.gold) {
  const done = new Set(results.map((r) => r.questionId));
  await writeFile(values.gold, JSON.stringify(goldSubset(data, sampled.filter((s) => done.has(s.question.question_id)))));
}
