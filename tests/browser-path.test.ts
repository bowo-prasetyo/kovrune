import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { prebuiltAppConfig } from "@mlc-ai/web-llm";
import {
  checkBrowserModel,
  experimentalFallback,
  experimentalWarning,
  recommendBrowserModel,
  recommendPath,
  recommendsBrowserModel,
  isDiscreteIntel,
  isIntegratedIntel,
  INTEL_2B_HANGS,
  detectCapabilities,
  knownIntegratedIntel,
  tooLittleMemory,
  type DeviceCapabilities,
} from "../src/app/device.ts";
import { describeLoadProgress, describeModelError, GPU_BLOCKED_MESSAGE, describeSetup, modelCaution, stalledLoadHint } from "../src/app/models.ts";
import { parseSettings } from "../src/app/settings.ts";
import { BROWSER_MODELS, browserModelFor, DEFAULT_BROWSER_MODEL, STANDARD_BROWSER_MODELS } from "../src/models/catalog.ts";

const [qwen4b, qwen2b, qwen08b] = BROWSER_MODELS as [(typeof BROWSER_MODELS)[0], (typeof BROWSER_MODELS)[0], (typeof BROWSER_MODELS)[0]];
const capable: DeviceCapabilities = { webgpu: true, shaderF16: true, vendor: "nvidia", maxBufferMiB: 4096, ramGiB: 16 };

describe("browser model catalog", () => {
  it("matches WebLLM's prebuilt config", () => {
    const byId = new Map(prebuiltAppConfig.model_list.map((m) => [m.model_id, m]));
    for (const model of BROWSER_MODELS) {
      for (const variant of [model.f16, model.f32]) {
        const record = byId.get(variant.modelId);
        assert.ok(record, `${variant.modelId} is not in WebLLM's prebuilt list`);
        assert.equal(Math.round(record.vram_required_MB!), variant.vramMB, variant.modelId);
      }
    }
  });

  it("defaults to Qwen3.5-4B, the model the M1 targets were measured with", () => {
    assert.equal(DEFAULT_BROWSER_MODEL.f16.modelId, "Qwen3.5-4B-q4f16_1-MLC");
    assert.equal(browserModelFor("Qwen3.5-2B-q4f32_1-MLC")?.model.key, "qwen3.5-2b");
    assert.equal(browserModelFor("Llama-3.2-3B-Instruct-q4f16_1-MLC"), undefined);
  });
});

describe("browser compatibility check", () => {
  it("passes a capable GPU with the 16-bit model and no warnings", () => {
    const check = checkBrowserModel(capable, qwen4b, { freeMB: 50_000, downloaded: false });
    assert.equal(check.variant.modelId, "Qwen3.5-4B-q4f16_1-MLC");
    assert.deepEqual([check.problems, check.warnings], [[], []]);
  });

  it("falls back to the 32-bit model without shader-f16, with a warning", () => {
    const check = checkBrowserModel({ ...capable, shaderF16: false }, qwen4b);
    assert.equal(check.variant.modelId, "Qwen3.5-4B-q4f32_1-MLC");
    assert.match(check.warnings.join(), /32-bit/);
  });

  it("blocks missing WebGPU, small buffers and full storage", () => {
    assert.match(checkBrowserModel({ webgpu: false }, qwen2b).problems.join(), /WebGPU/);
    assert.match(checkBrowserModel({ ...capable, maxBufferMiB: 256 }, qwen2b).problems.join(), /256 MiB/);
    assert.match(checkBrowserModel(capable, qwen4b, { freeMB: 1000, downloaded: false }).problems.join(), /storage/);
    assert.deepEqual(checkBrowserModel(capable, qwen4b, { freeMB: 1000, downloaded: true }).problems, []);
  });

  it("warns on Intel graphics, untested GPUs and low memory, leaving the decision to the model test", () => {
    assert.match(checkBrowserModel({ ...capable, vendor: "intel" }, qwen2b).warnings.join(), /integrated Intel graphics/);
    assert.match(checkBrowserModel({ ...capable, vendor: "google" }, qwen2b).warnings.join(), /not been tested/);
    assert.match(checkBrowserModel({ ...capable, ramGiB: 4 }, qwen4b).warnings.join(), /may fail to load/);
    assert.equal(checkBrowserModel({ ...capable, vendor: "intel" }, qwen2b).problems.length, 0);
  });

  it("suggests the lighter model on devices with 8 GB or less", () => {
    assert.equal(recommendBrowserModel(capable).key, "qwen3.5-4b");
    assert.equal(recommendBrowserModel({ ...capable, ramGiB: 8 }).key, "qwen3.5-2b");
    assert.equal(recommendBrowserModel({ ...capable, ramGiB: undefined }).key, "qwen3.5-4b");
    // On integrated Intel graphics both standard models stopped the GPU in testing: the 2B, which did so
    // less often, is selected first, but neither is marked recommended, and each is warned about.
    const intel = { ...capable, vendor: "intel", architecture: "gen-12lp", ramGiB: 16 };
    assert.equal(recommendBrowserModel(intel).key, "qwen3.5-2b");
    assert.equal(recommendsBrowserModel(intel), false);
    assert.equal(recommendsBrowserModel(capable), true);
    assert.match(checkBrowserModel(intel, qwen4b).warnings.join(), /froze Windows[\s\S]*Use a local model server/);
    assert.doesNotMatch(checkBrowserModel(intel, qwen4b).warnings.join(), /Choose Qwen3\.5-2B/);
    assert.deepEqual(checkBrowserModel(intel, qwen2b).warnings, [INTEL_2B_HANGS]);
    assert.match(INTEL_2B_HANGS, /four times in a row, twice freezing Windows[\s\S]*local model server/);
    assert.match(checkBrowserModel(intel, qwen08b).warnings.join(), /^Not recommended on integrated Intel graphics\. In testing on such a laptop, this model passed the model test once in Edge and once in Chrome, and each time made the GPU stop responding at the next one[\s\S]*Use a local model server/);
    assert.doesNotMatch(checkBrowserModel(capable, qwen4b).warnings.join(), /froze/);
  });

  it("remembers the last GPU detection for advice shown after setup", async () => {
    const original = Object.getOwnPropertyDescriptor(globalThis.navigator, "gpu");
    const fake = (vendor: string, architecture: string) =>
      Object.defineProperty(globalThis.navigator, "gpu", {
        configurable: true,
        value: { requestAdapter: async () => ({ info: { vendor, architecture }, features: { has: () => true }, limits: { maxBufferSize: 2 ** 31 } }) },
      });
    try {
      fake("intel", "gen-12lp");
      await detectCapabilities();
      assert.equal(knownIntegratedIntel(), true);
      fake("intel", "xe-2hpg");
      await detectCapabilities();
      assert.equal(knownIntegratedIntel(), false);
      Object.defineProperty(globalThis.navigator, "gpu", { configurable: true, value: { requestAdapter: async () => null } });
      await detectCapabilities();
      assert.equal(knownIntegratedIntel(), undefined);
    } finally {
      if (original) Object.defineProperty(globalThis.navigator, "gpu", original);
      else delete (globalThis.navigator as { gpu?: unknown }).gpu;
    }
  });

  it("tells integrated Intel graphics from discrete Arc cards by WebGPU's architecture", () => {
    for (const architecture of ["gen-9", "gen-11", "gen-12lp", "xe-lpg", "xe-2lpg", "xe-3lpg", "xe-3lpg-xs", "", undefined]) {
      assert.equal(isIntegratedIntel({ vendor: "intel", architecture }), true, String(architecture));
    }
    assert.equal(isIntegratedIntel({ vendor: "Intel", architecture: "gen-12lp" }), true);
    for (const architecture of ["gen-12hp", "xe-2hpg", "XE-2HPG"]) {
      assert.equal(isDiscreteIntel(architecture), true, architecture);
      assert.equal(isIntegratedIntel({ vendor: "intel", architecture }), false, architecture);
    }
    for (const vendor of ["nvidia", "amd", "apple", "google", "", undefined]) assert.equal(isIntegratedIntel({ vendor, architecture: "gen-12lp" }), false);
    // A discrete Arc card is untested, so it gets the generic warning and keeps the badge rules of other GPUs.
    const arc = { ...capable, vendor: "intel", architecture: "xe-2hpg" };
    assert.match(checkBrowserModel(arc, qwen2b).warnings.join(), /not been tested/);
    assert.equal(recommendBrowserModel(arc).key, "qwen3.5-4b");
  });

  it("recommends a model server on another computer when even the lighter model won't fit (Android phone, 4 GB)", () => {
    const phone: DeviceCapabilities = { webgpu: true, shaderF16: true, vendor: "arm", architecture: "valhall", maxBufferMiB: 2048, ramGiB: 4 };
    assert.equal(tooLittleMemory(phone), true);
    const advice = recommendPath(phone);
    assert.equal(advice.path, "local-server");
    assert.match(advice.reason, /about 4 GB of memory, and even the lighter browser model needs about 2\.2 GB[\s\S]*another computer/);
    assert.match(checkBrowserModel(phone, qwen2b).warnings.join(), /may fail to load, near the end; on a phone the page may just reload/);
    // Lets the user try anyway: a warning, not a problem.
    assert.deepEqual(checkBrowserModel(phone, qwen2b).problems, []);
  });

  it("offers the experimental model, never recommended, where only it fits (Android phone, 4 GB)", () => {
    const phone: DeviceCapabilities = { webgpu: true, shaderF16: true, vendor: "arm", architecture: "valhall", maxBufferMiB: 2048, ramGiB: 4 };
    assert.equal(qwen08b.experimental, true);
    assert.deepEqual(STANDARD_BROWSER_MODELS.map((m) => m.key), ["qwen3.5-4b", "qwen3.5-2b"]);
    // 1.6 GB plus 2 GB for the system fits 4 GB by the rule; the advice still points to another
    // computer first, and says it may not run (on this phone the GPU stopped at its first answer).
    assert.equal(experimentalFallback(phone)?.key, "qwen3.5-0.8b");
    assert.equal(recommendBrowserModel(phone).key, "qwen3.5-2b");
    const advice = recommendPath(phone);
    assert.equal(advice.path, "local-server");
    assert.match(advice.reason, /another computer[\s\S]*experimental Qwen3\.5-0\.8B, which needs about 1\.6 GB\. It may not run either \(on a 4 GB Android phone it loaded, then the GPU stopped at its first answer\)[\s\S]*check every one/);
    assert.deepEqual(checkBrowserModel(phone, qwen08b).warnings.filter((w) => /may fail to load/.test(w)), []);
    assert.match(experimentalWarning(qwen08b), /experimental and the weakest model[\s\S]*Check every answer/);
    // A local server comes first, as on the laptop where it ran both standard models; another computer only for a phone.
    assert.match(experimentalWarning(qwen08b), /A local model server gives better answers, on this computer or, from a device that can't run one, such as a phone, on another computer\.$/);
    // Its 32-bit version (1.9 GB) fits 4 GB too. Not mentioned where a standard model fits, nor where
    // even it does not (3 GB).
    assert.equal(experimentalFallback({ ...phone, shaderF16: false })?.key, "qwen3.5-0.8b");
    assert.equal(experimentalFallback(capable), undefined);
    assert.equal(experimentalFallback({ ...phone, ramGiB: 3 }), undefined);
    assert.doesNotMatch(recommendPath({ ...phone, ramGiB: 3 }).reason, /0\.8B/);
  });

  it("counts the lighter model as fitting from 8 GB, or when the browser does not say", () => {
    assert.equal(tooLittleMemory({ ...capable, ramGiB: 8 }), false);
    assert.equal(tooLittleMemory({ ...capable, ramGiB: undefined }), false);
    assert.equal(recommendPath({ ...capable, ramGiB: 8 }).path, "browser");
    // Without 16-bit shaders the 32-bit variant (2.6 GB) is what has to fit; 4 GB is still too little.
    assert.equal(tooLittleMemory({ ...capable, shaderF16: false, ramGiB: 4 }), true);
  });
});

describe("browser settings", () => {
  it("accepts catalog models and pins the context length", () => {
    assert.deepEqual(parseSettings(JSON.stringify({ path: "browser", modelId: "Qwen3.5-2B-q4f16_1-MLC", contextLength: 999 })), {
      path: "browser",
      modelId: "Qwen3.5-2B-q4f16_1-MLC",
      contextLength: 4096,
    });
    assert.equal(parseSettings(JSON.stringify({ path: "browser", modelId: "SomethingElse-MLC" })), undefined);
  });

  it("reads settings saved before slice 3 as local-server settings", () => {
    const old = { serverKind: "llama.cpp", baseUrl: "http://127.0.0.1:8080/v1", model: "qwen", contextLength: 4096 };
    assert.deepEqual(parseSettings(JSON.stringify(old)), { path: "local-server", ...old });
  });

  it("describes the setup", () => {
    assert.equal(describeSetup({ path: "browser", modelId: "Qwen3.5-4B-q4f16_1-MLC", contextLength: 4096 }), "Qwen3.5-4B in this browser");
    assert.equal(describeSetup({ path: "browser", modelId: "Qwen3.5-2B-q4f32_1-MLC", contextLength: 4096 }), "Qwen3.5-2B (32-bit) in this browser");
    // Qwen3.5-2B's answers need more checking (docs/ai-ml-audit.md §1); 4B's get no caution.
    assert.match(modelCaution({ path: "browser", modelId: "Qwen3.5-2B-q4f16_1-MLC", contextLength: 4096 })!, /wrong more often/);
    // In the browser, the 4B is suggested with the integrated Intel caveat, as Kovrune warns against it there.
    assert.match(modelCaution({ path: "browser", modelId: "Qwen3.5-2B-q4f16_1-MLC", contextLength: 4096 })!, /use Qwen3\.5-4B when accuracy matters; on integrated Intel graphics, run it with a local model server\.$/);
    // Once the GPU is known, the caution says only what applies to it.
    const b2 = { path: "browser", modelId: "Qwen3.5-2B-q4f16_1-MLC", contextLength: 4096 } as const;
    assert.match(modelCaution(b2, true)!, /or use Qwen3\.5-4B with a local model server when accuracy matters\.$/);
    assert.match(modelCaution(b2, false)!, /or use Qwen3\.5-4B when accuracy matters\.$/);
    assert.match(
      modelCaution({ path: "local-server", serverKind: "llama.cpp", baseUrl: "http://127.0.0.1:8080/v1", model: "Qwen3.5-2B-Q4_K_M.gguf", contextLength: 4096 })!,
      /Qwen3\.5-4B when accuracy matters/,
    );
    assert.equal(modelCaution({ path: "browser", modelId: "Qwen3.5-4B-q4f16_1-MLC", contextLength: 4096 }), undefined);
    assert.match(modelCaution({ path: "browser", modelId: "Qwen3.5-0.8B-q4f16_1-MLC", contextLength: 4096 })!, /experimental and the weakest model[\s\S]*Check every answer/);
    assert.equal(describeSetup({ path: "browser", modelId: "Qwen3.5-0.8B-q4f32_1-MLC", contextLength: 4096 }), "Qwen3.5-0.8B (32-bit) in this browser");
    assert.equal(
      modelCaution({ path: "local-server", serverKind: "ollama", baseUrl: "http://127.0.0.1:11434/v1", model: "qwen3.5:4b", contextLength: 4096 }),
      undefined,
    );
  });
});

describe("load progress", () => {
  it("turns WebLLM reports into short lines", () => {
    const text = (progress: number, raw: string) => describeLoadProgress({ progress, text: raw }, 2390).text;
    assert.equal(text(0.5, "Fetching param cache[3/86]: 1195MB fetched. 50% completed, 60 secs elapsed."), "Downloading the model: 1,195 of 2,390 MB (50%)");
    assert.match(text(0.2, "Loading model from cache[3/86]: 300MB loaded."), /from this browser's storage \(20%\)/);
    assert.equal(text(1, "Loading GPU shader modules[10/20]: 50% completed"), "Preparing the GPU…");
    assert.equal(text(1, "Finish loading on WebGPU - nvidia"), "Model loaded.");
    assert.equal(text(0, "Start to fetch params"), "Starting the download…");
    assert.equal(text(0, "Starting the model runner"), "Starting the model runner and connecting to the GPU…");
  });

  it("says what may be wrong when loading stalls", () => {
    // Class 1 preview check: the model runner's download was cut off and the page said "Starting…" for over five minutes.
    assert.match(stalledLoadHint("Starting the model runner and connecting to the GPU…"), /Reload the page[\s\S]*VPN, antivirus web protection or a network filter/);
    assert.match(stalledLoadHint("Downloading the model: 214 of 2,390 MB (9%)"), /finished parts are kept/);
    assert.match(stalledLoadHint("Preparing the GPU…"), /several minutes the first time/);
  });

  it("explains a model runner that could not be downloaded", () => {
    const error = Object.assign(new Error("The model runner could not be loaded"), { name: "RunnerLoadError" });
    const settings = { path: "browser" as const, modelId: "Qwen3.5-4B-q4f16_1-MLC", contextLength: 4096 };
    assert.match(describeModelError(error, settings), /^Part of Kovrune, the model runner, could not be downloaded[\s\S]*Reload the page/);
  });
});

describe("WebLLM adapter", () => {
  it("reports a lost GPU plainly and marks the model for reloading", async () => {
    // Class 1 laptop (Intel Iris Xe, Windows): the driver reset with DXGI_ERROR_DEVICE_HUNG during the
    // model test, WebLLM unloaded the model, and the test showed "BindingError: Cannot pass deleted
    // object as a pointer of type GrammarMatcher".
    const { GPU_LOST_MESSAGE, WebLLMModel } = await import("../src/models/webllm.ts");
    const { ModelLostError } = await import("../src/models/types.ts");
    const failing = (message: string) => ({
      chat: {
        completions: {
          create: async () => ({
            async *[Symbol.asyncIterator]() {
              throw Object.assign(new Error(message), { name: "BindingError" });
            },
          }),
        },
      },
      interruptGenerate: () => {},
    });
    const settings = { path: "browser" as const, modelId: "Qwen3.5-4B-q4f16_1-MLC", contextLength: 4096 };
    for (const message of [
      "Cannot pass deleted object as a pointer of type GrammarMatcher",
      "Model not loaded before trying to complete ChatCompletionRequest.",
      // The same laptop, a benchmark run's third task.
      "GrammarMatcher instance already deleted",
      // Android phone, Arm Mali, Qwen3.5-0.8B: the browser's GPU connection itself was gone.
      "Failed to execute 'mapAsync' on 'GPUBuffer': A valid external Instance reference no longer exists.",
    ]) {
      const model = new WebLLMModel(failing(message) as never, {} as Worker, { id: "Qwen3.5-4B-q4f16_1-MLC", runtime: "webllm", contextLength: 4096 });
      const error = await (async () => {
        for await (const _ of model.generate({ messages: [], maxTokens: 8 }));
      })().catch((e) => e);
      assert.equal(model.lost, true);
      assert.match(describeModelError(error, settings, true), /^The GPU stopped responding or ran out of memory, so the model was unloaded\. On Windows[\s\S]*DXGI_ERROR_DEVICE_HUNG/);
    }
    // Once lost, a model sends no more requests: each call fails at once, the same way.
    let requests = 0;
    const engine = failing("Model not loaded before trying to complete ChatCompletionRequest.") as { chat: { completions: { create: (...a: unknown[]) => unknown } } };
    const create = engine.chat.completions.create;
    engine.chat.completions.create = (...a: unknown[]) => (requests++, create(...a));
    const unloaded = new WebLLMModel(engine as never, {} as Worker, { id: "Qwen3.5-2B-q4f16_1-MLC", runtime: "webllm", contextLength: 4096 });
    const call = () => (async () => {
      for await (const _ of unloaded.generate({ messages: [], maxTokens: 8 }));
    })().catch((e) => e);
    const first = await call();
    const second = await call();
    assert.equal(requests, 1);
    for (const error of [first, second]) {
      assert.ok(error instanceof ModelLostError);
      assert.equal(error.message, GPU_LOST_MESSAGE);
    }
    const lost = new Error("The GPU device was lost (the graphics driver reset or ran out of memory), so the model was unloaded");
    assert.match(describeModelError(lost, settings), /use the lighter model, Qwen3\.5-2B\./);
    // The Windows driver error is named only on Windows: it means nothing on a phone.
    assert.doesNotMatch(describeModelError(lost, settings, false), /Windows|DXGI/);
    assert.match(describeModelError(lost, settings, false), /^The GPU stopped responding or ran out of memory, so the model was unloaded\. Close other tabs/);
    // With the lightest standard model, or the experimental one, there is no lighter model to suggest.
    // A local server on the same computer comes first; another computer only for a phone.
    for (const modelId of ["Qwen3.5-2B-q4f16_1-MLC", "Qwen3.5-0.8B-q4f16_1-MLC"]) {
      const advice = describeModelError(lost, { ...settings, modelId });
      assert.doesNotMatch(advice, /lighter model/);
      assert.match(advice, /Close other tabs and programs and try again\. If it fails the same way again, this device cannot run Qwen3\.5-(2B|0\.8B) in the browser\. On a computer, use a local model server on it instead/);
      assert.match(advice, /On a phone, use a model server on another computer\.$/);
      assert.ok(advice.indexOf("local model server") < advice.indexOf("another computer"));
    }
    // After the 2B, the experimental 0.8B is mentioned, with its caution; after the 0.8B itself, it is not.
    const after2b = describeModelError(lost, { ...settings, modelId: "Qwen3.5-2B-q4f16_1-MLC" });
    // The evidence is what was measured: a server ran the 2B and the 4B there, never the 0.8B.
    assert.match(after2b, /: on a laptop where the browser lost the GPU, a local server ran Qwen3\.5-2B and Qwen3\.5-4B without trouble \(see the user guide\)\. The experimental Qwen3\.5-0\.8B may still run in the browser, but its answers are wrong more often: check every one\./);
    assert.doesNotMatch(describeModelError(lost, { ...settings, modelId: "Qwen3.5-0.8B-q4f16_1-MLC" }), /experimental/);
    // On integrated Intel graphics every browser model stopped the GPU: no other browser model is suggested,
    // only the local server; there is no phone line, as these are computers.
    const intel4b = describeModelError(lost, settings, true, true);
    assert.match(intel4b, /cannot run Qwen3\.5-4B in the browser\. On integrated Intel graphics, every browser model stopped the GPU in testing\. Use a local model server on this computer instead: on a laptop where the browser lost the GPU, a local server ran Qwen3\.5-2B and Qwen3\.5-4B without trouble \(see the user guide\)\.$/);
    for (const modelId of ["Qwen3.5-2B-q4f16_1-MLC", "Qwen3.5-0.8B-q4f16_1-MLC"]) {
      const intel = describeModelError(lost, { ...settings, modelId }, true, true);
      assert.match(intel, /every browser model stopped the GPU in testing\. Use a local model server on this computer instead/);
      assert.doesNotMatch(intel, /lighter model|experimental|phone|ran Qwen3\.5-0\.8B/);
    }
    // After repeated resets the browser gives the site no GPU; WebLLM's text (no GPU, see a chart) misleads there.
    const blocked = new Error("Unable to find a compatible GPU. This issue might be because your computer doesn't have a GPU, or your system settings are not configured properly.");
    const advice = describeModelError(blocked, settings, true, true);
    assert.equal(advice, GPU_BLOCKED_MESSAGE);
    assert.match(advice, /did not let this site use the GPU[\s\S]*close every browser window, open the browser again and press Test again[\s\S]*local model server/);
    assert.doesNotMatch(advice, /webgpureport|doesn't have a GPU/);
    // Another GPU keeps the lighter model; an undetected one gets the same as before.
    assert.match(describeModelError(lost, settings, true, false), /use the lighter model, Qwen3\.5-2B\./);
    assert.equal(describeModelError(lost, settings, true, undefined), describeModelError(lost, settings, true));
    // Unloading a model whose GPU was lost fails on freed objects; it is ignored, and the worker still ends.
    let terminated = 0;
    const worker = { terminate: () => terminated++ } as unknown as Worker;
    const dead = new WebLLMModel({ unload: async () => { throw Object.assign(new Error("GrammarMatcher instance already deleted"), { name: "BindingError" }); } } as never, worker, { id: "Qwen3.5-4B-q4f16_1-MLC", runtime: "webllm", contextLength: 4096 });
    await dead.dispose();
    assert.equal(terminated, 1);
    // Any other failure to unload is still reported, after the worker ends.
    const otherFailure = new WebLLMModel({ unload: async () => { throw new Error("something else"); } } as never, worker, { id: "Qwen3.5-4B-q4f16_1-MLC", runtime: "webllm", contextLength: 4096 });
    await assert.rejects(otherFailure.dispose(), /something else/);
    assert.equal(terminated, 2);
    // Other errors pass through unchanged and leave the model usable.
    const other = new WebLLMModel(failing("JSON parse error") as never, {} as Worker, { id: "x", runtime: "webllm", contextLength: 4096 });
    const error = await (async () => {
      for await (const _ of other.generate({ messages: [], maxTokens: 8 }));
    })().catch((e) => e);
    assert.equal(other.lost, false);
    assert.equal(error.message, "JSON parse error");
  });

  it("stops at once, without waiting for the engine's next token", async () => {
    const { WebLLMModel } = await import("../src/models/webllm.ts");
    let interrupted = false;
    const stuck = {
      async *[Symbol.asyncIterator]() {
        await new Promise(() => {}); // a prefill that never finishes
      },
    };
    const engine = {
      chat: { completions: { create: async () => stuck } },
      interruptGenerate: () => {
        interrupted = true;
      },
    };
    const model = new WebLLMModel(engine as never, {} as Worker, { id: "Qwen3.5-2B-q4f16_1-MLC", runtime: "webllm", contextLength: 4096 });
    const controller = new AbortController();
    const run = (async () => {
      for await (const _ of model.generate({ messages: [], maxTokens: 8, signal: controller.signal }));
    })();
    setTimeout(() => controller.abort(), 10);
    await assert.rejects(run, { name: "AbortError" });
    assert.equal(interrupted, true);
  });
});
