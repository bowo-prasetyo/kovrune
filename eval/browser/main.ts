import wllamaWasm from "@wllama/wllama/esm/wasm/wllama.wasm?url";
import type { LanguageModel } from "../../src/models/types.ts";
import { webllmCandidates, wllamaCandidates } from "../candidates.ts";
import { runBenchmark, type BenchmarkConfig, type Mode, type Preset, type Report } from "../harness/benchmark.ts";
import { formatCall, formatReport } from "../harness/format.ts";
import { BrowserCodeRunner } from "../harness/sandbox.ts";
import { describeSelfCheck, runSelfCheck, type SelfCheckResult } from "../../src/agent/self-check.ts";
import { ResearchLibrary } from "../../src/agent/research.ts";
import { loadBrowserPdfJs } from "../../src/documents/pdf-browser.ts";
import { corpus } from "../tasks/corpus.ts";
import { prefillChunkFor } from "../../src/models/prefill-chunk.ts";
import { loadPdfDocuments } from "../tasks/pdf.ts";
import { clearRun, keepScreenOn, loadRun, saveRun, type SavedRun } from "./progress.ts";
import { HARNESS_VERSION, type TaskResult } from "../harness/benchmark.ts";

const pdfUrls = import.meta.glob("../tasks/pdfs/*.pdf", { query: "?url", import: "default", eager: true }) as Record<string, string>;

async function loadBrowserPdfLibrary(): Promise<ResearchLibrary> {
  const documents = await loadPdfDocuments(async (id) => {
    const url = pdfUrls[`../tasks/pdfs/${id}.pdf`];
    if (!url) throw new Error(`Missing PDF: ${id}`);
    return new Uint8Array(await (await fetch(url)).arrayBuffer());
  }, await loadBrowserPdfJs());
  return new ResearchLibrary([...corpus, ...documents]);
}
import type { SuiteName } from "../harness/suites.ts";

export interface BrowserRunOptions {
  runtime: "webllm" | "wllama";
  /** WebLLM model ID, or "repo@revision/file" for wllama. */
  model: string;
  contextLength: number;
  gpuLayers?: number;
  /** WebLLM's prompt chunk in tokens; unset keeps the model library's (prefill-chunk.ts). */
  prefillChunk?: number;
  hardwareClass: string;
  notes?: string;
  /** Run the benchmark even when the post-load self-check fails. */
  ignoreSelfCheck?: boolean;
  config: BenchmarkConfig;
}

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const log = (line: string) => {
  const el = $("log");
  el.textContent += `${line}\n`;
  el.scrollTop = el.scrollHeight;
};

interface GpuAdapterLike {
  info: { vendor: string; architecture: string; device: string; description: string };
  features: { has(name: string): boolean };
}

async function detectHardware(): Promise<Record<string, unknown>> {
  const nav = navigator as Navigator & { deviceMemory?: number; gpu?: { requestAdapter(): Promise<GpuAdapterLike | null> } };
  let gpu: Record<string, unknown> = { available: false };
  try {
    const adapter = await nav.gpu?.requestAdapter();
    if (adapter) {
      const info = adapter.info;
      gpu = {
        available: true,
        vendor: info.vendor,
        architecture: info.architecture,
        device: info.device,
        description: info.description,
        shaderF16: adapter.features.has("shader-f16"),
      };
    }
  } catch (error) {
    gpu = { available: false, error: String(error) };
  }
  return {
    userAgent: navigator.userAgent,
    cpuCores: navigator.hardwareConcurrency,
    deviceMemoryGb: nav.deviceMemory,
    crossOriginIsolated: globalThis.crossOriginIsolated,
    webgpu: gpu,
  };
}

async function loadModel(options: BrowserRunOptions): Promise<LanguageModel> {
  // Runtimes are loaded on demand; each is several megabytes.
  if (options.runtime === "webllm") {
    const { loadWebLLMModel } = await import("../../src/models/webllm.ts");
    return loadWebLLMModel({
      modelId: options.model,
      contextLength: options.contextLength,
      prefillChunk: options.prefillChunk,
      onProgress: (report) => log(`[load] ${report.text}`),
    });
  }
  const match = /^([^@]+)@([0-9a-f]{40})\/(.+)$/.exec(options.model);
  if (!match) throw new Error('wllama models are given as "owner/repo@<commit sha>/file.gguf"');
  let lastPercent = -1;
  const { loadWllamaModel } = await import("../../src/models/wllama.ts");
  return loadWllamaModel({
    repo: match[1]!,
    revision: match[2]!,
    file: match[3]!,
    assets: { default: wllamaWasm },
    contextLength: options.contextLength,
    gpuLayers: options.gpuLayers,
    onProgress: ({ loaded, total }) => {
      const percent = Math.floor((loaded / total) * 100);
      if (percent !== lastPercent && percent % 10 === 0) log(`[load] ${percent}% of ${Math.round(total / 2 ** 20)} MiB`);
      lastPercent = percent;
    },
  });
}

let controller: AbortController | undefined;

function selfCheckHint(options: BrowserRunOptions, hardware: Record<string, unknown>, selfCheck: SelfCheckResult): string {
  if (selfCheck.failedStep === "uses-tool-result") {
    return "The model produced valid actions but ignored the tool result, so tasks would loop until the call limit. Try another candidate.";
  }
  const webgpu = hardware.webgpu as { available?: boolean; shaderF16?: boolean } | undefined;
  if (options.runtime === "wllama" && options.gpuLayers !== 0 && webgpu?.available) {
    return "The model ran on WebGPU. Some integrated GPUs produce broken output there: set GPU layers to 0 (CPU only) and run again.";
  }
  if (options.runtime === "webllm" && webgpu?.shaderF16 === false) {
    return "This GPU lacks shader-f16, which the q4f16 WebLLM models need. Try the wllama runtime instead.";
  }
  return "Check the model output above. Try another candidate, or the other runtime.";
}

/**
 * Entry point for both the form and automated runs (window.kovruneBench.run). With `resume`, a run saved
 * by an earlier session continues: its finished tasks are kept and the others run.
 */
async function run(options: BrowserRunOptions, resume?: SavedRun): Promise<Report> {
  controller = new AbortController();
  const letScreenSleep = keepScreenOn(log);
  try {
    return await runWithScreenOn(options, resume);
  } finally {
    letScreenSleep();
  }
}

async function runWithScreenOn(options: BrowserRunOptions, resume?: SavedRun): Promise<Report> {
  const controller_ = controller!;
  const hardware = await detectHardware();
  log(`Loading ${options.model} with ${options.runtime}…`);
  const loadStarted = performance.now();
  const model = await loadModel(options);
  const loadSeconds = Math.round((performance.now() - loadStarted) / 100) / 10;
  log(`Loaded in ${loadSeconds} s. Running the self-check…`);
  try {
    const selfCheck: SelfCheckResult = await runSelfCheck(model, { signal: controller_.signal, documents: corpus });
    if (controller_.signal.aborted) throw new Error("Stopped before the benchmark started.");
    for (const line of describeSelfCheck(selfCheck)) log(line);
    if (!selfCheck.passed) {
      const hint = selfCheckHint(options, hardware, selfCheck);
      log(`Hint: ${hint}`);
      if (!options.ignoreSelfCheck) throw new Error(`Self-check failed, so the benchmark did not start. ${hint}`);
    }
    const previous: TaskResult[] = resume?.results ?? [];
    if (previous.length) log(`Continuing: ${previous.length} task runs are kept from the saved run.`);
    const saved: SavedRun = resume ?? { harnessVersion: HARNESS_VERSION, startedAt: new Date().toISOString(), options, selfCheck, results: [], total: 0 };
    const results = [...previous];
    const report = await runBenchmark({
      model,
      previous,
      // A lost GPU device fails every task after it: stop, and leave out the task that saw it (webllm.ts).
      isBroken: () => (model as { lost?: boolean }).lost === true,
      runner: new BrowserCodeRunner(),
      pdfLibrary: options.config.suites.includes("pdf") ? await loadBrowserPdfLibrary() : undefined,
      config: options.config,
      selfCheck: saved.selfCheck ?? selfCheck,
      signal: controller_.signal,
      environment: {
        runtime: options.runtime,
        modelId: options.model,
        contextLength: options.contextLength,
        hardwareClass: options.hardwareClass,
        hardware: { ...hardware, loadSeconds, gpuLayers: options.gpuLayers ?? "all", ...(options.runtime === "webllm" ? { prefillChunk: options.prefillChunk ?? "library" } : {}) },
        notes: options.notes,
      },
      onCall: (call, index) => log(formatCall(call, index)),
      onResult: (r, done, total) => {
        log(`[${done}/${total}] ${r.mode} ${r.taskId}: ${r.passed ? "PASS" : "FAIL"} (${(r.wallMs / 1000).toFixed(1)} s, ${r.validCalls}/${r.calls} valid)`);
        results.push(r);
        saveRun({ ...saved, results: [...results], total }).catch((error) => log(`Couldn't save progress in this browser: ${String(error)}`));
      },
    });
    if (report.stoppedBecause) log(`Stopped: ${report.stoppedBecause}. Reload the page to continue the run with the model loaded again.`);
    else if (!report.complete) log(`Stopped early. The report includes the ${report.results.length} completed task runs; the page can continue the run later.`);
    $("summary").textContent = formatReport(report);
    return report;
  } finally {
    // A failure to unload must not hide the report: the run's results are what matter here.
    await model.dispose().catch((error) => log(`(Unloading the model failed: ${error instanceof Error ? error.message : String(error)})`));
  }
}

function populateCandidates() {
  const runtime = $<HTMLSelectElement>("runtime").value;
  const select = $<HTMLSelectElement>("candidate");
  select.innerHTML = "";
  const options =
    runtime === "webllm"
      ? webllmCandidates.map((c) => ({ value: c.modelId, label: `${c.modelId} (~${(c.vramMB / 1024).toFixed(1)} GB VRAM)` }))
      : wllamaCandidates.map((c) => ({
          value: `${c.repo}@${c.revision}/${c.file}`,
          label: `${c.repo} ${c.file} (${(c.sizeMB / 1024).toFixed(1)} GB)${c.smokeTestOnly ? " [smoke test only]" : ""}`,
        }));
  for (const option of options) select.add(new Option(option.label, option.value));
  $("gpu-layers-label").hidden = runtime !== "wllama";
  $("prefill-chunk-label").hidden = runtime !== "webllm";
}

function readForm(): BrowserRunOptions {
  const checked = (name: string) =>
    [...document.querySelectorAll<HTMLInputElement>(`input[name="${name}"]:checked`)].map((el) => el.value);
  const gpuLayers = $<HTMLInputElement>("gpu-layers").value;
  const prefillChunk = $<HTMLInputElement>("prefill-chunk").value;
  const tasks = $<HTMLInputElement>("tasks").value.trim();
  return {
    runtime: $<HTMLSelectElement>("runtime").value as BrowserRunOptions["runtime"],
    model: $<HTMLSelectElement>("candidate").value,
    contextLength: Number($<HTMLInputElement>("context").value),
    gpuLayers: gpuLayers === "" ? undefined : Number(gpuLayers),
    prefillChunk: prefillChunk === "" ? undefined : Number(prefillChunk),
    hardwareClass: $<HTMLSelectElement>("hardware-class").value,
    notes: $<HTMLInputElement>("notes").value || undefined,
    ignoreSelfCheck: $<HTMLInputElement>("ignore-self-check").checked,
    config: {
      suites: checked("suite") as SuiteName[],
      modes: checked("mode") as Mode[],
      preset: $<HTMLSelectElement>("preset").value as Preset,
      taskIds: tasks ? tasks.split(",").map((t) => t.trim()) : undefined,
    },
  };
}

function download(report: Report) {
  const name = `${report.environment.modelId.replace(/[^a-z0-9.-]+/gi, "_")}-class${report.environment.hardwareClass}.json`;
  const url = URL.createObjectURL(new Blob([JSON.stringify(report, null, 2)], { type: "application/json" }));
  const link = Object.assign(document.createElement("a"), { href: url, download: name });
  link.click();
  URL.revokeObjectURL(url);
}

let lastReport: Report | undefined;
/** Whether the GPU is detected (and the prompt chunk filled in), and whether a run is going: Run waits for the first and not the second. */
let hardwareKnown = false;
let running = false;
const updateRunButton = () => ($<HTMLButtonElement>("run").disabled = !hardwareKnown || running);

async function start(options: BrowserRunOptions, resume?: SavedRun) {
  running = true;
  updateRunButton();
  $<HTMLButtonElement>("stop").disabled = false;
  $("saved").hidden = true;
  $("log").textContent = "";
  try {
    if (!resume) await clearRun();
    lastReport = await run(options, resume);
    $<HTMLButtonElement>("download").disabled = false;
  } catch (error) {
    log(`Error: ${error instanceof Error ? error.message : String(error)}`);
  } finally {
    running = false;
    updateRunButton();
    $<HTMLButtonElement>("stop").disabled = true;
  }
}

/** A report of a saved run's finished tasks, without running anything. */
async function savedReport(saved: SavedRun): Promise<Report> {
  const report = await runBenchmark({
    model: { generate: () => Promise.reject(new Error("not run")), dispose: async () => {} } as unknown as LanguageModel,
    runner: new BrowserCodeRunner(),
    config: saved.options.config,
    // Never read: the run is already stopped, and only the saved results are scored.
    pdfLibrary: new ResearchLibrary(corpus),
    selfCheck: saved.selfCheck,
    previous: saved.results,
    signal: AbortSignal.abort(),
    environment: {
      runtime: saved.options.runtime,
      modelId: saved.options.model,
      contextLength: saved.options.contextLength,
      hardwareClass: saved.options.hardwareClass,
      hardware: await detectHardware(),
      notes: saved.options.notes,
    },
  });
  return report;
}

/** Offers a run saved by an earlier session: continue it, download what it finished, or discard it. */
async function offerSavedRun() {
  let saved: SavedRun | undefined;
  try {
    saved = await loadRun();
  } catch {
    return;
  }
  if (!saved?.results.length) return;
  const run = saved;
  const sameHarness = run.harnessVersion === HARNESS_VERSION;
  const finished = run.results.length >= run.total;
  $("saved-text").textContent =
    `${run.options.model} (${run.options.runtime}), started ${new Date(run.startedAt).toLocaleString()}: ` +
    `${run.results.length} of ${run.total} task runs finished.` +
    (finished ? " The run is complete." : sameHarness ? "" : ` It was made with harness ${run.harnessVersion} and this page is ${HARNESS_VERSION}, so it can't be continued; download it or discard it.`);
  $<HTMLButtonElement>("saved-continue").hidden = finished || !sameHarness;
  $("saved").hidden = false;
  $("saved-continue").onclick = () => void start(run.options, run);
  $("saved-download").onclick = async () => download((lastReport = await savedReport(run)));
  $("saved-discard").onclick = async () => {
    await clearRun();
    $("saved").hidden = true;
  };
}

$("runtime").addEventListener("change", populateCandidates);
$("run").addEventListener("click", () => void start(readForm()));
$("stop").addEventListener("click", () => controller?.abort());
$("download").addEventListener("click", () => lastReport && download(lastReport));

populateCandidates();
void offerSavedRun();
// The Run button is enabled once the GPU is known, so a run can't start before the prompt chunk is filled in.
void detectHardware()
  .then((hw) => {
    $("environment").textContent = JSON.stringify(hw, null, 2);
    // The app's choice for this GPU (prefill-chunk.ts); the field can be changed or cleared before a run.
    const chunk = prefillChunkFor((hw.webgpu as { vendor?: string; architecture?: string } | undefined) ?? {});
    if (chunk) $<HTMLInputElement>("prefill-chunk").value = String(chunk);
  })
  .finally(() => {
    hardwareKnown = true;
    updateRunButton();
  });

(window as unknown as { kovruneBench: unknown }).kovruneBench = { run, detectHardware };
