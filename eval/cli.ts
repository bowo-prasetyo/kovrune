// Runs the M0 benchmark against an OpenAI-compatible local model server.
//
//   npm run bench:endpoint -- --base-url http://localhost:11434/v1 --model qwen3:4b \
//     --context 8192 --hardware-class 2 --out eval/results/qwen3-4b-ollama.json
//
// --build names how the model server was built, e.g. --build "llama.cpp fae9ac5, -DGGML_NATIVE=OFF, AVX2".
// With a portable build (GGML_NATIVE=OFF), runs on different CPUs compare (eval/field/README.md).
//
// The field suite (real documents, eval/field/) runs only when named: --suites field. So does the
// held-out suite over the same documents (--suites field,holdout); its tasks print no result as they
// run, so a change is not developed against them (eval/field/holdout.ts). The questions that need more
// than one passage run as --suites multi,multiholdout, the second held out too (eval/field/multi.ts),
// the questions over Word, Excel and CSV files as --suites office,officeholdout (eval/field/office.ts),
// the questions over clinical trial reports as --suites clinical,clinicalholdout (eval/clinical/tasks.ts),
// and the questions over computer science papers as --suites cs,csholdout (eval/cs/tasks.ts),
// the questions over engineering documents as --suites engineering,engineeringholdout (eval/engineering/tasks.ts),
// the questions over physics documents as --suites physics,physicsholdout (eval/physics/tasks.ts),
// and the questions over mathematics documents as --suites math,mathholdout (eval/math/tasks.ts).
// the questions over chemistry papers as --suites chem,chemholdout (eval/chem/tasks.ts),
// the questions over social-science papers and interview transcripts as --suites socsci,socsciholdout (eval/socsci/tasks.ts),
// and the questions over materials science papers and test data as --suites materials,materialsholdout (eval/materials/tasks.ts).
//
// The model server's prompt cache is off (cache_prompt: false, eval/harness/request.ts), so a task's
// reply does not depend on the tasks before it; --prompt-cache keeps it on, faster but noisier to compare.
//
// Press Ctrl+C to stop early; the completed tasks are still reported and written.
// Browser runtimes (WebLLM, wllama) are benchmarked with the page in eval/browser/.

import { cpus, totalmem, platform, arch } from "node:os";
import { writeFile } from "node:fs/promises";
import { parseArgs } from "node:util";
import { LocalEndpointModel } from "../src/models/local-endpoint.ts";
import { runBenchmark, type Mode, type Preset } from "./harness/benchmark.ts";
import { HELD_OUT_SUITES } from "./harness/compare.ts";
import { benchExtraBody } from "./harness/request.ts";
import { formatCall, formatReport } from "./harness/format.ts";
import { NodeCodeRunner } from "./harness/sandbox.ts";
import { describeSelfCheck, runSelfCheck } from "../src/agent/self-check.ts";
import { corpus } from "./tasks/corpus.ts";
import { loadNodePdfLibrary } from "./harness/pdf-node.ts";
import { loadFieldSuite } from "./harness/field.ts";
import { FIELD_SUITES, type SuiteName } from "./harness/suites.ts";

const { values } = parseArgs({
  options: {
    "base-url": { type: "string", default: "http://localhost:11434/v1" },
    model: { type: "string" },
    context: { type: "string", default: "4096" },
    "api-key": { type: "string" },
    "extra-body": { type: "string" },
    "prompt-cache": { type: "boolean", default: false },
    suites: { type: "string", default: "research,unanswerable,pdf,coding" },
    modes: { type: "string", default: "constrained,unconstrained" },
    preset: { type: "string", default: "full" },
    "fit-headroom": { type: "string" },
    "long-reply-room": { type: "string" },
    "forced-read-passage": { type: "boolean" },
    "as-source": { type: "boolean" },
    tasks: { type: "string" },
    "ignore-self-check": { type: "boolean", default: false },
    "hardware-class": { type: "string", default: "other" },
    build: { type: "string" },
    notes: { type: "string" },
    out: { type: "string" },
  },
});

if (values.preset !== "full" && values.preset !== "quick") {
  console.error(`Unknown --preset "${values.preset}". Use "full" or "quick".`);
  process.exit(1);
}
if (!values.model) {
  console.error("Missing --model. Example: --model qwen3:4b");
  process.exit(1);
}

const contextLength = Number(values.context);
const extraBody = benchExtraBody(values["extra-body"] ? JSON.parse(values["extra-body"]) : undefined, values["prompt-cache"]);
const model = new LocalEndpointModel({
  baseUrl: values["base-url"],
  model: values.model,
  contextLength,
  apiKey: values["api-key"],
  extraBody,
});

const controller = new AbortController();
process.once("SIGINT", () => {
  console.log("\nStopping after discarding the current task. Press Ctrl+C again to quit immediately.");
  controller.abort();
  process.once("SIGINT", () => process.exit(130));
});

console.log("Running the self-check…");
const selfCheck = await runSelfCheck(model, { signal: controller.signal, documents: corpus });
if (controller.signal.aborted) process.exit(130);
for (const line of describeSelfCheck(selfCheck)) console.log(line);
if (!selfCheck.passed && !values["ignore-self-check"]) {
  console.error(
    selfCheck.failedStep !== "uses-tool-result"
      ? "Self-check failed, so the benchmark did not start. Check that the server supports json_schema response_format and that thinking is off, or pass --ignore-self-check. A server that rejects the cache_prompt field runs with --prompt-cache."
      : "Self-check failed, so the benchmark did not start. Pass --ignore-self-check to run anyway.",
  );
  process.exit(1);
}

const suites = values.suites.split(",") as SuiteName[];
const report = await runBenchmark({
  model,
  runner: new NodeCodeRunner(),
  pdfLibrary: suites.includes("pdf") ? await loadNodePdfLibrary() : undefined,
  field: FIELD_SUITES.some((suite) => suites.includes(suite)) ? await loadFieldSuite() : undefined,
  selfCheck,
  signal: controller.signal,
  environment: {
    runtime: "local-endpoint",
    modelId: values.model,
    contextLength,
    hardwareClass: values["hardware-class"],
    hardware: {
      platform: platform(),
      arch: arch(),
      cpu: cpus()[0]?.model,
      cpuCores: cpus().length,
      memoryGb: Math.round(totalmem() / 2 ** 30),
      endpoint: values["base-url"],
    },
    build: values.build,
    extraBody,
    notes: values.notes,
  },
  config: {
    suites,
    modes: values.modes.split(",") as Mode[],
    preset: values.preset as Preset,
    taskIds: values.tasks?.split(","),
    ...(values["fit-headroom"] !== undefined ? { fitHeadroom: Number(values["fit-headroom"]) } : {}),
    ...(values["long-reply-room"] !== undefined ? { longReplyRoom: values["long-reply-room"] as "always" | "when-answering" } : {}),
    ...(values["forced-read-passage"] ? { forcedReadPassage: true } : {}),
    ...(values["as-source"] ? { asSource: true } : {}),
  },
  onCall: (call, index) => console.log(formatCall(call, index)),
  onResult: (result, done, total) => {
    const outcome = HELD_OUT_SUITES.has(result.suite) ? "held out" : result.passed ? "PASS" : "FAIL";
    console.log(`[${done}/${total}] ${result.mode} ${result.taskId}: ${outcome} (${(result.wallMs / 1000).toFixed(1)} s)`);
  },
  onFailed: (failed) => console.log(`${failed.mode} ${failed.taskId}: ERROR, left out (${failed.error})`),
});

console.log(`\n${formatReport(report)}`);
if (values.out) {
  await writeFile(values.out, `${JSON.stringify(report, null, 2)}\n`);
  console.log(`Report written to ${values.out}`);
}
