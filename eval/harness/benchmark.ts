// Runs suites against one loaded model and produces a report with the M0 gate result.

import type { Completeness } from "../../src/agent/completeness.ts";
import { ModelLostError, type LanguageModel, type Runtime } from "../../src/models/types.ts";
import { codingTasks } from "../tasks/coding.ts";
import { pdfTasks } from "../tasks/pdf.ts";
import { researchTasks, type ResearchTask } from "../tasks/research.ts";
import { unanswerableTasks } from "../tasks/unanswerable.ts";
import { holdoutTasks } from "../field/holdout.ts";
import { multiHoldoutTasks, multiTasks } from "../field/multi.ts";
import { clinicalHoldoutTasks, clinicalTasks } from "../clinical/tasks.ts";
import { engineeringHoldoutTasks, engineeringTasks } from "../engineering/tasks.ts";
import { physicsHoldoutTasks, physicsTasks } from "../physics/tasks.ts";
import { mathHoldoutTasks, mathTasks } from "../math/tasks.ts";
import { chemHoldoutTasks, chemTasks } from "../chem/tasks.ts";
import { socsciHoldoutTasks, socsciTasks } from "../socsci/tasks.ts";
import { materialsHoldoutTasks, materialsTasks } from "../materials/tasks.ts";
import { csHoldoutTasks, csTasks } from "../cs/tasks.ts";
import { labHoldoutTasks, labTasks } from "../lab/tasks.ts";
import { officeHoldoutTasks, officeTasks } from "../field/office.ts";
import type { ResearchLibrary } from "../../src/agent/research.ts";
import type { CallRecord } from "../../src/agent/agent.ts";
import type { CodeRunner } from "./sandbox.ts";
import type { SelfCheckResult } from "../../src/agent/self-check.ts";
import { labelledQuotesFound } from "../../src/agent/support.ts";
import { ReplayingModel, type RecordedCall } from "../../src/agent/replay.ts";
import { wilson } from "./stats.ts";
import { ALL_SUITES, baseLibrary, FIELD_SUITES, runCodingTask, runResearchTask, type SuiteName, type TaskRun } from "./suites.ts";

export const HARNESS_VERSION = "0.129.0";

/**
 * How much of each final answer a report keeps, as JSON. Before harness 0.47.0 it kept 600 characters,
 * which cut off a third of the answers to questions that need more than one passage, so the tools that
 * ask the checks again about recorded answers (bench:rescore, bench:rereview, bench:crosscheck,
 * bench:completeness) could not judge them.
 */
export const FINAL_CHARS = 8000;

export type Mode = "constrained" | "unconstrained";

export type Preset = "full" | "quick";

/**
 * The quick preset covers every task kind in 8 tasks, for slow machines and
 * first checks. Only a complete full run can pass the gate.
 */
export const QUICK_TASK_IDS = [
  "r01-lumen-maintainer",
  "r03-advisory-affected",
  "r10-reporter-library",
  "r16-page-size-comparison",
  "r17-corrected-read",
  "r20-lumen-4-1-date",
  "c01-slugify",
  "c03-fix-chunk",
];

export interface BenchmarkConfig {
  suites: SuiteName[];
  modes: Mode[];
  /** Defaults to "full". Ignored when taskIds is set. */
  preset?: Preset;
  /** Run only these task IDs. */
  taskIds?: string[];
  /** AgentConfig.fitHeadroom for research tasks, when measuring a value other than the app's. */
  fitHeadroom?: number;
  /** AgentConfig.longReplyRoom for research tasks, when measuring a value other than the app's. */
  longReplyRoom?: "always" | "when-answering";
  /** The research option forcedReadPassage, when measuring a value other than the app's. */
  forcedReadPassage?: boolean;
  /** Serve the research tasks' documents as an open source (suites.ts archiveSource). */
  asSource?: boolean;
}

export interface Environment {
  runtime: Runtime;
  modelId: string;
  contextLength: number;
  /** Reference hardware class from docs/m0-benchmark.md: "1", "2", "3", or "other". */
  hardwareClass: string;
  hardware: Record<string, unknown>;
  /**
   * How the model server was built, e.g. "llama.cpp fae9ac5, -DGGML_NATIVE=OFF, AVX2". A portable
   * build (GGML_NATIVE=OFF) gives the same results on another CPU; a CPU-tuned one does not
   * (eval/field/README.md), so bench:compare reads it.
   */
  build?: string;
  /**
   * The fields added to every request (--extra-body, and cache_prompt: false unless --prompt-cache),
   * recorded from harness 0.75.0. bench:compare reads cache_prompt.
   */
  extraBody?: Record<string, unknown>;
  notes?: string;
}

export interface TaskResult {
  suite: SuiteName;
  taskId: string;
  kind: string;
  mode: Mode;
  passed: boolean;
  checks: Record<string, boolean>;
  stopReason: string;
  error?: string;
  calls: number;
  validCalls: number;
  promptTokens: number;
  completionTokens: number;
  estimatedTokens: boolean;
  /**
   * The largest prompt of any call, in tokens as the runtime counted them (estimated when it did not
   * report usage): how close the task came to the context window (environment.contextLength).
   */
  maxPromptTokens?: number;
  /** Tool results removed to fit the context window by the last call (CallRecord.droppedResults); absent when none were. */
  droppedResults?: number;
  /**
   * Prompt tokens the server took from its cache, over the task's agent calls, when it reports them:
   * promptTokens − cachedTokens is what it processed, the slow part on a laptop's CPU.
   */
  cachedTokens?: number;
  /** Time the server spent processing prompts, over the task's agent calls, when it reports it. */
  promptMs?: number;
  /** The final tool's objections that sent the model on (CallRecord.rejected), in order; absent when none did. */
  objections?: string[];
  /** Wall time spent in model calls. */
  modelMs: number;
  /** Time to first token, summed over calls. */
  ttftMs: number;
  wallMs: number;
  /** Each call's action, abbreviated, e.g. 'search {"query":"LumenDB"}' or 'invalid: ...'. */
  actions: string[];
  /**
   * Since harness 0.64.0: every call the model answered in the task, in order, as the app records a
   * question to resume it (src/agent/replay.ts): the conversation's fingerprint, the reply, why it stopped
   * and its token counts. `bench:replay` (harness/replay.ts) replays them to tell which tasks a code change
   * can affect without a model. Absent in earlier reports.
   */
  replies?: RecordedCall[];
  /** The final answer as JSON, cut at FINAL_CHARS characters (600 before harness 0.47.0). */
  final?: string;
  /** Research tasks: the answer's status (verified, unverified, not-found, no-answer). */
  status?: string;
  /** Research tasks: whether each quote was found in its document. */
  evidence?: Array<{ docId: string; verified: boolean; reason?: string }>;
  /**
   * Research tasks: how many answer sentences were long enough to judge, how many a found quote backs,
   * and the model's own check of the answer, asked when the word checks would label it or the answer
   * is too short for them to judge (agent/review.ts), and since harness 0.42.0 its cross-check, asked
   * after a "yes" for the models it runs for (agent/crosscheck.ts): the answer it read in the passages
   * and whether the answer agrees.
   */
  support?: { judged: number; backed: number; review?: string; crossCheck?: { extracted?: string; agrees: boolean }; completeness?: Completeness };
  /** Research tasks: whether the app would label the answer "Quotes found". */
  quotesFound?: boolean;
}

export interface Summary {
  suite: SuiteName;
  mode: Mode;
  tasks: number;
  passed: number;
  successRate: number;
  /** 95% Wilson interval of the success rate: with tens of tasks, one task moves it by several points (stats.ts). */
  successInterval: [number, number];
  validActionRate: number;
  /** Completion tokens per second of generation time after the first token. */
  decodeTokensPerSecond: number;
  /** Prompt tokens per second of time to first token (includes prompt-cache effects). */
  prefillTokensPerSecond: number;
  medianTaskSeconds: number;
  /** The largest prompt of any call in the suite, in tokens, against the context window. */
  maxPromptTokens?: number;
  /** Tasks in which tool results were removed to fit the context window, so the model answered without them. */
  tasksWithDroppedResults?: number;
  /** Prompt tokens the server processed rather than took from its cache, over the agent calls, when it reports cache use. */
  processedPromptTokens?: number;
  /** Time the server spent processing those prompts, when it reports it. */
  promptSeconds?: number;
  /**
   * Research suites: answers the app would label "Quotes found", and how many of those failed
   * their task. Their ratio is the false reassurance rate (docs/design.md §1.6).
   */
  falseReassurance?: { labelled: number; wrong: number };
}

export interface GateCriterion {
  name: string;
  threshold: string;
  actual: string;
  passed: boolean;
}

export interface GateResult {
  passed: boolean;
  criteria: GateCriterion[];
}

export interface FailedTask {
  mode: Mode;
  taskId: string;
  error: string;
}

/** After this many tasks in a row fail with an error, the server is taken to have stopped, and the run stops. */
export const MAX_FAILURES_IN_A_ROW = 2;

export interface Report {
  harnessVersion: string;
  createdAt: string;
  /**
   * False when the run was stopped early or a task failed with an error (see failed): the interrupted
   * or failed tasks are not included.
   */
  complete: boolean;
  /** Why the run stopped early, when it was not stopped by hand (runBenchmark's isBroken, or failures in a row). */
  stoppedBecause?: string;
  /**
   * Tasks whose run ended with an error from the model or its server (a refused connection, a server
   * that was killed), left out of results and summary: they measure the setup, not the model.
   */
  failed?: FailedTask[];
  /**
   * For a run continued after an interruption (eval/browser): how many task runs came from the earlier
   * sessions. Their speeds were measured in another session, with the model loaded again.
   */
  resumedWith?: number;
  environment: Environment;
  config: BenchmarkConfig;
  selfCheck?: SelfCheckResult;
  /** Runs with the field suite: its committed and local task counts (local tasks make a run not comparable with others'). */
  field?: { committedTasks: number; localTasks: number; localDocuments: number };
  summary: Summary[];
  gate: GateResult;
  results: TaskResult[];
}

/** M0 go/no-go thresholds for a single model run (docs/m0-benchmark.md). */
export const GATE = {
  researchSuccessRate: 0.6,
  validActionRate: 0.95,
  decodeTokensPerSecond: 10,
  medianResearchTaskSeconds: 60,
};

/** Target for the false reassurance rate on Qwen3.5-4B (docs/design.md §1.6); reported, not part of the gate. */
export const FALSE_REASSURANCE_TARGET = 0.1;

function toResult(run: TaskRun, mode: Mode, wallMs: number): TaskResult {
  const calls = run.agent.calls;
  const final = run.agent.final;
  return {
    suite: run.suite,
    taskId: run.taskId,
    kind: run.kind,
    mode,
    passed: run.score.passed,
    checks: run.score.checks,
    stopReason: run.agent.stopReason,
    error: run.agent.error,
    calls: calls.length,
    validCalls: calls.filter((c) => c.valid).length,
    promptTokens: calls.reduce((s, c) => s + c.promptTokens, 0),
    completionTokens: calls.reduce((s, c) => s + c.completionTokens, 0),
    estimatedTokens: calls.some((c) => c.estimatedTokens),
    ...(calls.length ? { maxPromptTokens: Math.max(...calls.map((c) => c.promptTokens)) } : {}),
    ...(calls.some((c) => c.droppedResults) ? { droppedResults: Math.max(...calls.map((c) => c.droppedResults ?? 0)) } : {}),
    ...(calls.length && calls.every((c) => c.cachedTokens !== undefined) ? { cachedTokens: calls.reduce((s, c) => s + c.cachedTokens!, 0) } : {}),
    ...(calls.length && calls.every((c) => c.promptMs !== undefined) ? { promptMs: calls.reduce((s, c) => s + c.promptMs!, 0) } : {}),
    ...(calls.some((c) => c.rejected) ? { objections: calls.flatMap((c) => (c.rejected ? [c.rejected] : [])) } : {}),
    modelMs: Math.round(calls.reduce((s, c) => s + c.totalMs, 0)),
    ttftMs: Math.round(calls.reduce((s, c) => s + c.ttftMs, 0)),
    wallMs: Math.round(wallMs),
    actions: actionTrace(run),
    final: final ? JSON.stringify(final).slice(0, FINAL_CHARS) : undefined,
    status: run.research?.status,
    evidence: run.research?.evidence.map(({ docId, verified, reason }) => ({ docId, verified, ...(reason ? { reason } : {}) })),
    ...(run.research
      ? {
          support: run.research.support && {
            judged: run.research.support.judged,
            backed: run.research.support.backed,
            ...(run.research.support.review ? { review: run.research.support.review } : {}),
            ...(run.research.support.crossCheck ? { crossCheck: run.research.support.crossCheck } : {}),
            ...(run.research.support.completeness ? { completeness: run.research.support.completeness } : {}),
          },
          quotesFound: labelledQuotesFound(run.research.status, run.research.evidence, run.research.support),
        }
      : {}),
  };
}

function actionTrace(run: TaskRun): string[] {
  return run.agent.calls.map((call) =>
    (call.valid ? `${call.tool}${call.rejected ? " (rejected)" : ""} ${JSON.stringify(call.args)}` : `invalid: ${call.error ?? "unknown"}`).slice(0, 160),
  );
}

function median(values: number[]): number {
  if (!values.length) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid]! : (sorted[mid - 1]! + sorted[mid]!) / 2;
}

const round = (n: number, digits = 2) => Math.round(n * 10 ** digits) / 10 ** digits;

export function summarize(results: TaskResult[]): Summary[] {
  const groups = new Map<string, TaskResult[]>();
  for (const r of results) {
    const key = `${r.suite}/${r.mode}`;
    groups.set(key, [...(groups.get(key) ?? []), r]);
  }
  return [...groups.values()].map((group) => {
    const calls = group.reduce((s, r) => s + r.calls, 0);
    const decodeMs = group.reduce((s, r) => s + Math.max(r.modelMs - r.ttftMs, 0), 0);
    const ttftMs = group.reduce((s, r) => s + r.ttftMs, 0);
    const passed = group.filter((r) => r.passed).length;
    const labelled = group.filter((r) => r.quotesFound);
    return {
      suite: group[0]!.suite,
      mode: group[0]!.mode,
      tasks: group.length,
      passed,
      successRate: round(passed / group.length, 3),
      successInterval: wilson(passed, group.length).map((x) => round(x, 3)) as [number, number],
      validActionRate: round(calls ? group.reduce((s, r) => s + r.validCalls, 0) / calls : 0, 3),
      decodeTokensPerSecond: round(decodeMs ? (group.reduce((s, r) => s + r.completionTokens, 0) / decodeMs) * 1000 : 0, 1),
      prefillTokensPerSecond: round(ttftMs ? (group.reduce((s, r) => s + r.promptTokens, 0) / ttftMs) * 1000 : 0, 1),
      medianTaskSeconds: round(median(group.map((r) => r.wallMs / 1000)), 1),
      ...(group.some((r) => r.maxPromptTokens !== undefined) ? { maxPromptTokens: Math.max(...group.map((r) => r.maxPromptTokens ?? 0)) } : {}),
      tasksWithDroppedResults: group.filter((r) => r.droppedResults).length,
      ...(group.every((r) => r.cachedTokens !== undefined)
        ? { processedPromptTokens: group.reduce((s, r) => s + r.promptTokens - r.cachedTokens!, 0) }
        : {}),
      ...(group.every((r) => r.promptMs !== undefined) ? { promptSeconds: round(group.reduce((s, r) => s + r.promptMs!, 0) / 1000, 1) } : {}),
      ...(group.some((r) => r.quotesFound !== undefined)
        ? { falseReassurance: { labelled: labelled.length, wrong: labelled.filter((r) => !r.passed).length } }
        : {}),
    };
  });
}

/**
 * The false reassurance rate over the constrained research suites: of the answers labelled
 * "Quotes found", the share that failed their task. Undefined when no answer was so labelled.
 */
export function falseReassurance(summary: Summary[]): { labelled: number; wrong: number; rate?: number } {
  const counts = summary
    .filter((s) => s.mode === "constrained" && s.falseReassurance)
    .reduce((sum, s) => ({ labelled: sum.labelled + s.falseReassurance!.labelled, wrong: sum.wrong + s.falseReassurance!.wrong }), {
      labelled: 0,
      wrong: 0,
    });
  return { ...counts, ...(counts.labelled ? { rate: round(counts.wrong / counts.labelled, 3) } : {}) };
}

export function selectedTaskIds(config: BenchmarkConfig): string[] | undefined {
  return config.taskIds ?? (config.preset === "quick" ? QUICK_TASK_IDS : undefined);
}

/** Whether a run covers the whole evaluation set in both suites. */
export function isFullSetRun(config: BenchmarkConfig, complete: boolean): boolean {
  return complete && !selectedTaskIds(config) && ALL_SUITES.every((suite) => config.suites.includes(suite));
}

export function evaluateGate(summary: Summary[], fullSetRun: boolean): GateResult {
  const coverage: GateCriterion = {
    name: "Complete run of the full evaluation set",
    threshold: "all 46 tasks, all four suites",
    actual: fullSetRun ? "yes" : "no (subset, preset, or stopped early)",
    passed: fullSetRun,
  };
  const research = summary.find((s) => s.suite === "research" && s.mode === "constrained");
  if (!research) {
    return {
      passed: false,
      criteria: [coverage, { name: "Constrained research run", threshold: "present", actual: "missing", passed: false }],
    };
  }
  const constrained = summary.filter((s) => s.mode === "constrained");
  // Only the research suites' replies count (since 0.126.0): the app does research, not coding, and the
  // coding suite's valid action rate is still reported in its summary row.
  const validRate = Math.min(...constrained.filter((s) => s.suite !== "coding").map((s) => s.validActionRate));
  const decode = Math.min(...constrained.map((s) => s.decodeTokensPerSecond));
  const criteria: GateCriterion[] = [
    coverage,
    {
      name: "Research task success (constrained)",
      threshold: `>= ${GATE.researchSuccessRate * 100}%`,
      actual: `${round(research.successRate * 100, 1)}%`,
      passed: research.successRate >= GATE.researchSuccessRate,
    },
    {
      name: "Valid action rate (constrained, research suites)",
      threshold: `>= ${GATE.validActionRate * 100}%`,
      actual: `${round(validRate * 100, 1)}%`,
      passed: validRate >= GATE.validActionRate,
    },
    {
      name: "Decode speed",
      threshold: `>= ${GATE.decodeTokensPerSecond} tokens/s`,
      actual: `${decode} tokens/s`,
      passed: decode >= GATE.decodeTokensPerSecond,
    },
    {
      name: "Median research task time",
      threshold: `<= ${GATE.medianResearchTaskSeconds} s`,
      actual: `${research.medianTaskSeconds} s`,
      passed: research.medianTaskSeconds <= GATE.medianResearchTaskSeconds,
    },
  ];
  return { passed: criteria.every((c) => c.passed), criteria };
}

export async function runBenchmark(options: {
  model: LanguageModel;
  environment: Environment;
  config: BenchmarkConfig;
  runner: CodeRunner;
  selfCheck?: SelfCheckResult;
  onResult?: (result: TaskResult, done: number, total: number) => void;
  onCall?: (call: CallRecord, index: number) => void;
  /** The base corpus plus the PDF documents; required for the pdf suite (see eval/tasks/pdf.ts). */
  pdfLibrary?: ResearchLibrary;
  /** Required for the field and holdout suites, which share its documents (see eval/harness/field.ts). */
  field?: { library: ResearchLibrary; officeLibrary?: ResearchLibrary; clinicalLibrary?: ResearchLibrary; csLibrary?: ResearchLibrary; labLibrary?: ResearchLibrary; engineeringLibrary?: ResearchLibrary; physicsLibrary?: ResearchLibrary; mathLibrary?: ResearchLibrary; chemLibrary?: ResearchLibrary; socsciLibrary?: ResearchLibrary; materialsLibrary?: ResearchLibrary; tasks: ResearchTask[]; local: { tasks: number; documents: number } };
  /** Aborting ends the run early and still returns a (partial) report. */
  signal?: AbortSignal;
  /**
   * Task runs finished in an earlier session of this run, such as one a browser reload interrupted
   * (eval/browser): kept in the report, and their tasks are not run again.
   */
  previous?: TaskResult[];
  /**
   * Whether the model can no longer run, such as a WebLLM model whose GPU device was lost. Checked after
   * each task: the task that saw it is left out, since it failed for the device and not the model, and the run stops.
   */
  isBroken?: () => boolean;
  /** Called for each task left out because its run ended with an error (Report.failed). */
  onFailed?: (failed: FailedTask, failures: number) => void;
}): Promise<Report> {
  const { model, config, runner, signal, onCall } = options;
  const ids = selectedTaskIds(config);
  const wanted = (id: string) => !ids || ids.includes(id);
  const pick = (suite: SuiteName, tasks: ResearchTask[]) => (config.suites.includes(suite) ? tasks.filter((t) => wanted(t.id)) : []);
  const pdf = pick("pdf", pdfTasks);
  if (pdf.length && !options.pdfLibrary) throw new Error("The pdf suite needs pdfLibrary.");
  if (FIELD_SUITES.some((suite) => config.suites.includes(suite)) && !options.field) {
    throw new Error("The field, holdout, multi, multiholdout, office, officeholdout, clinical, clinicalholdout, cs, csholdout, lab, labholdout, engineering, engineeringholdout, physics, physicsholdout, math, mathholdout, chem, chemholdout, socsci, socsciholdout, materials and materialsholdout suites need field (loadFieldSuite).");
  }
  const field = config.suites.includes("field") && options.field ? options.field.tasks.filter((t) => wanted(t.id)) : [];
  const researchSuites = [
    { suite: "research" as const, tasks: pick("research", researchTasks), library: baseLibrary },
    { suite: "unanswerable" as const, tasks: pick("unanswerable", unanswerableTasks), library: baseLibrary },
    { suite: "pdf" as const, tasks: pdf, library: options.pdfLibrary ?? baseLibrary },
    { suite: "field" as const, tasks: field, library: options.field?.library ?? baseLibrary },
    { suite: "holdout" as const, tasks: pick("holdout", holdoutTasks), library: options.field?.library ?? baseLibrary },
    { suite: "multi" as const, tasks: pick("multi", multiTasks), library: options.field?.library ?? baseLibrary },
    { suite: "multiholdout" as const, tasks: pick("multiholdout", multiHoldoutTasks), library: options.field?.library ?? baseLibrary },
    { suite: "office" as const, tasks: pick("office", officeTasks), library: options.field?.officeLibrary ?? baseLibrary },
    { suite: "officeholdout" as const, tasks: pick("officeholdout", officeHoldoutTasks), library: options.field?.officeLibrary ?? baseLibrary },
    { suite: "clinical" as const, tasks: pick("clinical", clinicalTasks), library: options.field?.clinicalLibrary ?? baseLibrary },
    { suite: "clinicalholdout" as const, tasks: pick("clinicalholdout", clinicalHoldoutTasks), library: options.field?.clinicalLibrary ?? baseLibrary },
    { suite: "engineering" as const, tasks: pick("engineering", engineeringTasks), library: options.field?.engineeringLibrary ?? baseLibrary },
    { suite: "engineeringholdout" as const, tasks: pick("engineeringholdout", engineeringHoldoutTasks), library: options.field?.engineeringLibrary ?? baseLibrary },
    { suite: "cs" as const, tasks: pick("cs", csTasks), library: options.field?.csLibrary ?? baseLibrary },
    { suite: "csholdout" as const, tasks: pick("csholdout", csHoldoutTasks), library: options.field?.csLibrary ?? baseLibrary },
    { suite: "lab" as const, tasks: pick("lab", labTasks), library: options.field?.labLibrary ?? baseLibrary },
    { suite: "labholdout" as const, tasks: pick("labholdout", labHoldoutTasks), library: options.field?.labLibrary ?? baseLibrary },
    { suite: "physics" as const, tasks: pick("physics", physicsTasks), library: options.field?.physicsLibrary ?? baseLibrary },
    { suite: "physicsholdout" as const, tasks: pick("physicsholdout", physicsHoldoutTasks), library: options.field?.physicsLibrary ?? baseLibrary },
    { suite: "math" as const, tasks: pick("math", mathTasks), library: options.field?.mathLibrary ?? baseLibrary },
    { suite: "mathholdout" as const, tasks: pick("mathholdout", mathHoldoutTasks), library: options.field?.mathLibrary ?? baseLibrary },
    { suite: "chem" as const, tasks: pick("chem", chemTasks), library: options.field?.chemLibrary ?? baseLibrary },
    { suite: "chemholdout" as const, tasks: pick("chemholdout", chemHoldoutTasks), library: options.field?.chemLibrary ?? baseLibrary },
    { suite: "socsci" as const, tasks: pick("socsci", socsciTasks), library: options.field?.socsciLibrary ?? baseLibrary },
    { suite: "socsciholdout" as const, tasks: pick("socsciholdout", socsciHoldoutTasks), library: options.field?.socsciLibrary ?? baseLibrary },
    { suite: "materials" as const, tasks: pick("materials", materialsTasks), library: options.field?.materialsLibrary ?? baseLibrary },
    { suite: "materialsholdout" as const, tasks: pick("materialsholdout", materialsHoldoutTasks), library: options.field?.materialsLibrary ?? baseLibrary },
  ];
  const coding = config.suites.includes("coding") ? codingTasks.filter((t) => wanted(t.id)) : [];
  const total = (researchSuites.reduce((n, s) => n + s.tasks.length, 0) + coding.length) * config.modes.length;
  const results: TaskResult[] = [...(options.previous ?? [])];
  const done = new Set(results.map((r) => `${r.mode}:${r.taskId}`));
  let stoppedBecause: string | undefined;
  const failed: FailedTask[] = [];
  let failuresInRow = 0;

  const queue = config.modes.flatMap((mode) => [
    ...researchSuites.flatMap(({ suite, tasks, library }) =>
      tasks.map((task) => ({
        mode,
        taskId: task.id,
        run: (o: { constrained: boolean }, model: LanguageModel) => runResearchTask(task, suite, library, model, { ...o, fitHeadroom: config.fitHeadroom, longReplyRoom: config.longReplyRoom, forcedReadPassage: config.forcedReadPassage, asSource: config.asSource, signal, onCall }),
      })),
    ),
    ...coding.map((task) => ({ mode, taskId: task.id, run: (o: { constrained: boolean }, model: LanguageModel) => runCodingTask(task, model, runner, { ...o, signal, onCall }) })),
  ]);
  for (const item of queue) {
    if (signal?.aborted) break;
    if (done.has(`${item.mode}:${item.taskId}`)) continue;
    const started = performance.now();
    // Each task's replies are recorded, so a later change can be replayed against them (harness/replay.ts).
    let replies: RecordedCall[] = [];
    const recording = new ReplayingModel(model, { onRecord: (calls) => (replies = calls) });
    let run: Awaited<ReturnType<typeof item.run>>;
    try {
      run = await item.run({ constrained: item.mode === "constrained" }, recording);
    } catch (error) {
      // A step that keeps going after a failed call (an answer check, a translation) passes this one
      // on: the task can't be finished, so the run stops as below.
      if (!(error instanceof ModelLostError) || signal?.aborted) throw error;
      stoppedBecause = `the model stopped working during ${item.mode} ${item.taskId}, which is left out`;
      break;
    }
    // A task interrupted by the abort is incomplete, so it is left out of the report.
    if (signal?.aborted) break;
    if (options.isBroken?.()) {
      stoppedBecause = `the model stopped working during ${item.mode} ${item.taskId}, which is left out`;
      break;
    }
    const result: TaskResult = { ...toResult(run, item.mode, performance.now() - started), replies };
    if (result.stopReason === "error") {
      // An error from the model or its server says nothing about the model's answers: the task is left
      // out, so a continued run (previous) runs it again, and the report can't be complete.
      failed.push({ mode: item.mode, taskId: item.taskId, error: result.error ?? "unknown error" });
      options.onFailed?.(failed.at(-1)!, failed.length);
      if (++failuresInRow >= MAX_FAILURES_IN_A_ROW) {
        stoppedBecause = `${failuresInRow} tasks in a row failed with an error (last: ${failed.at(-1)!.error}), so the model or its server has likely stopped`;
        break;
      }
      continue;
    }
    failuresInRow = 0;
    results.push(result);
    options.onResult?.(result, results.length, total);
  }

  const complete = results.length === total && failed.length === 0;
  const summary = summarize(results);
  return {
    harnessVersion: HARNESS_VERSION,
    createdAt: new Date().toISOString(),
    complete,
    ...(stoppedBecause ? { stoppedBecause } : {}),
    ...(failed.length ? { failed } : {}),
    ...(options.previous?.length ? { resumedWith: options.previous.length } : {}),
    environment: options.environment,
    config,
    selfCheck: options.selfCheck,
    ...(options.field && config.suites.includes("field")
      ? {
          field: {
            committedTasks: options.field.tasks.length - options.field.local.tasks,
            localTasks: options.field.local.tasks,
            localDocuments: options.field.local.documents,
          },
        }
      : {}),
    summary,
    gate: evaluateGate(summary, isFullSetRun(config, complete)),
    results,
  };
}
