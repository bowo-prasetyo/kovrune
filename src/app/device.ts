// Device advisor (docs/m1-plan.md, decision D1): recommends running the model in
// the browser or on a local server, from what the browser reports about its GPU.
//
// The rules are deliberately conservative. In M0, browser models on integrated
// Intel graphics were either broken (WebGPU) or far too slow (CPU), while a
// native local server on the same laptop met the speed gate.

import { BROWSER_MODELS, STANDARD_BROWSER_MODELS, type BrowserModel, type BrowserModelVariant } from "../models/catalog.ts";

export type ModelPath = "browser" | "local-server";

export interface DeviceCapabilities {
  webgpu: boolean;
  shaderF16?: boolean;
  /** GPU vendor as reported by WebGPU, e.g. "apple", "nvidia", "amd", "intel". */
  vendor?: string;
  architecture?: string;
  /** Largest single GPU buffer, in MiB; a rough proxy for usable GPU memory. */
  maxBufferMiB?: number;
  /** Approximate device memory in GiB (navigator.deviceMemory; browsers round it and may cap it). */
  ramGiB?: number;
}

export interface Recommendation {
  path: ModelPath;
  reason: string;
}

/** The default browser model needs large GPU buffers; below this, use a local server. */
export const MIN_BUFFER_MIB = 1024;

const CAPABLE_VENDORS = new Set(["apple", "nvidia", "amd"]);

/**
 * Whether WebGPU's architecture names a discrete Intel GPU. Chromium reports Intel GPUs as
 * "gen-9", "gen-11", "gen-12lp", "xe-lpg", "xe-2lpg", "xe-3lpg" (integrated: "lp" for low power)
 * and "gen-12hp", "xe-2hpg" (Arc A- and B-series cards: "hp" for high performance). The one
 * discrete card reported as "gen-12lp", Iris Xe MAX, is as slow as integrated Xe.
 */
export function isDiscreteIntel(architecture: string | undefined): boolean {
  return /hp/i.test(architecture ?? "");
}

/**
 * Integrated Intel graphics, where both standard browser models made the GPU stop responding in
 * testing (INTEL_4B_FREEZES, INTEL_2B_HANGS). An Intel GPU that reports no architecture counts as
 * integrated. Discrete Arc cards are not tested, like other GPUs outside CAPABLE_VENDORS.
 */
export function isIntegratedIntel(caps: Pick<DeviceCapabilities, "vendor" | "architecture">): boolean {
  return caps.vendor?.toLowerCase() === "intel" && !isDiscreteIntel(caps.architecture);
}

/** Decimal gigabytes, as Hugging Face and most download dialogs show sizes. */
const gb = (mb: number) => `${(mb / 1000).toFixed(1)} GB`;

/**
 * Whether the device reports enough memory for a model variant: its GPU memory plus about 2 GB
 * for the system and the browser. Phones and integrated graphics share one memory. Unknown
 * memory counts as enough.
 */
export function memoryFits(caps: DeviceCapabilities, variant: BrowserModelVariant): boolean {
  return caps.ramGiB === undefined || caps.ramGiB * 1024 >= variant.vramMB + 2048;
}

const variantFor = (caps: DeviceCapabilities, model: BrowserModel) => (caps.shaderF16 === false ? model.f32 : model.f16);

/** The variant of the lightest standard (not experimental) browser model this device would load. */
function lightestVariant(caps: DeviceCapabilities): BrowserModelVariant {
  return variantFor(caps, STANDARD_BROWSER_MODELS[STANDARD_BROWSER_MODELS.length - 1]!);
}

/**
 * Whether the device reports too little memory for even the lightest standard browser model. On an
 * Android phone reporting 4 GB, Qwen3.5-2B (2.2 GB of GPU memory) always failed near the end
 * of loading.
 */
export function tooLittleMemory(caps: DeviceCapabilities): boolean {
  return !memoryFits(caps, lightestVariant(caps));
}

/**
 * The experimental model to mention on a device with too little memory for the standard ones,
 * when it fits by memoryFits; undefined otherwise. It is never selected first or shown as
 * recommended. Fitting by that rule is no promise: on an Android phone reporting 4 GB (Arm Mali),
 * Qwen3.5-0.8B loaded, then the GPU connection was lost at its first answer, every time.
 */
export function experimentalFallback(caps: DeviceCapabilities): BrowserModel | undefined {
  if (!tooLittleMemory(caps)) return undefined;
  return BROWSER_MODELS.find((m) => m.experimental && memoryFits(caps, variantFor(caps, m)));
}

/** Shown when an experimental model is chosen, and in the user guide's words. */
export function experimentalWarning(model: BrowserModel): string {
  return `${model.label} is experimental and the weakest model: it answers fewer questions correctly than Qwen3.5-2B, and in testing about 1 in 5 of its answers labelled Quotes found were wrong. Check every answer against its quoted passages. A local model server gives better answers, on this computer or, from a device that can't run one, such as a phone, on another computer.`;
}

/** What to do on a device with too little memory for the browser models. */
export const OTHER_COMPUTER_ADVICE = "To use Kovrune from this device, run the model on a computer on the same network:";
export const OTHER_COMPUTER_SECTION = "Use a model server on another computer";
export const OTHER_COMPUTER_HELP = "#use-a-model-server-on-another-computer";

export function recommendPath(caps: DeviceCapabilities): Recommendation {
  if (!caps.webgpu) {
    return { path: "local-server", reason: "This browser does not offer WebGPU, which browser models need." };
  }
  if (caps.shaderF16 === false) {
    return {
      path: "local-server",
      reason: "This GPU lacks 16-bit shader support, so browser models would need their slower 32-bit versions.",
    };
  }
  if (tooLittleMemory(caps)) {
    const fallback = experimentalFallback(caps);
    return {
      path: "local-server",
      reason: `This device reports about ${caps.ramGiB} GB of memory, and even the lighter browser model needs about ${gb(lightestVariant(caps).vramMB)} of GPU memory, so it would likely fail to load. A model server on another computer on your network works from this device (${OTHER_COMPUTER_SECTION}, in the user guide).${fallback ? ` The browser path also offers the experimental ${fallback.label}, which needs about ${gb(variantFor(caps, fallback).vramMB)}. It may not run either (on a 4 GB Android phone it loaded, then the GPU stopped at its first answer), and its answers are wrong more often: check every one.` : ""}`,
    };
  }
  const vendor = caps.vendor?.toLowerCase() ?? "";
  if (isIntegratedIntel(caps)) {
    return {
      path: "local-server",
      // Measured on the class 1 laptop (Intel UHD Graphics, gen-12lp, 16 GB), docs/m0-benchmark.md.
      reason: "Integrated Intel graphics: in testing on such a laptop, browser models ran slowly (Qwen3.5-4B at about 3 tokens/s, against 5.5 with a local server), and all three browser models made the GPU stop responding, Qwen3.5-4B and Qwen3.5-2B several times freezing Windows until a restart. A local server ran Qwen3.5-4B and Qwen3.5-2B there without trouble.",
    };
  }
  if (!CAPABLE_VENDORS.has(vendor)) {
    return { path: "local-server", reason: "The browser path has not been tested on this GPU." };
  }
  if (caps.maxBufferMiB !== undefined && caps.maxBufferMiB < MIN_BUFFER_MIB) {
    return { path: "local-server", reason: "This GPU allows only small memory buffers, too small for the default browser model." };
  }
  return { path: "browser", reason: "This GPU supports WebGPU with 16-bit shaders, which the browser models need." };
}

interface GpuAdapterLike {
  info?: { vendor?: string; architecture?: string };
  features: { has(name: string): boolean };
  limits: { maxBufferSize: number };
}

/** Reads capabilities from the browser. Never throws; missing WebGPU is reported as such. */
/** The last detection, for advice shown after setup, where the GPU is not detected again (knownIntegratedIntel). */
let known: DeviceCapabilities | undefined;

/**
 * Whether the last detection found integrated Intel graphics, or undefined before any detection or
 * without WebGPU. Messages use it to leave out a browser model that failed on such graphics in testing.
 */
export function knownIntegratedIntel(): boolean | undefined {
  return known?.webgpu ? isIntegratedIntel(known) : undefined;
}

export async function detectCapabilities(): Promise<DeviceCapabilities> {
  known = await detectNow();
  return known;
}

async function detectNow(): Promise<DeviceCapabilities> {
  const nav = navigator as Navigator & {
    gpu?: { requestAdapter(): Promise<GpuAdapterLike | null> };
    deviceMemory?: number;
  };
  const ramGiB = nav.deviceMemory;
  try {
    const adapter = await nav.gpu?.requestAdapter();
    if (!adapter) return { webgpu: false, ramGiB };
    return {
      webgpu: true,
      ramGiB,
      shaderF16: adapter.features.has("shader-f16"),
      vendor: adapter.info?.vendor,
      architecture: adapter.info?.architecture,
      maxBufferMiB: Math.floor(adapter.limits.maxBufferSize / 2 ** 20),
    };
  } catch {
    return { webgpu: false, ramGiB };
  }
}

/**
 * The browser model to select first: the lighter one on devices reporting 8 GB of memory or less, and on
 * integrated Intel graphics, where Qwen3.5-4B froze Windows more often (INTEL_4B_FREEZES). It is shown as
 * recommended only when it fits (tooLittleMemory) and not on integrated Intel graphics
 * (recommendsBrowserModel), where the 2B fails too (INTEL_2B_HANGS).
 */
export function recommendBrowserModel(caps: DeviceCapabilities): BrowserModel {
  const lighter = (caps.ramGiB !== undefined && caps.ramGiB <= 8) || isIntegratedIntel(caps);
  return lighter ? STANDARD_BROWSER_MODELS[1]! : STANDARD_BROWSER_MODELS[0]!;
}

/** Whether the model step may mark recommendBrowserModel's choice "recommended for this device". */
export function recommendsBrowserModel(caps: DeviceCapabilities): boolean {
  return !tooLittleMemory(caps) && !isIntegratedIntel(caps);
}

/**
 * Measured on the class 1 laptop (Intel UHD Graphics, gen-12lp, 16 GB, Windows, Edge 159), 30 December 2026:
 * in the browser benchmark, Qwen3.5-4B's GPU was reset by Windows three times in about 20 minutes of work,
 * and then twice in a row Windows stopped responding during the self-check and had to be restarted
 * (docs/m1-plan.md).
 */
export const INTEL_4B_FREEZES =
  "Not recommended on integrated Intel graphics. In testing on such a laptop, this model made the graphics driver reset several times and twice froze Windows completely, which needed a restart. Use a local model server, which ran this model without trouble on the same laptop.";

/**
 * Measured on the same laptop, 30 and 31 December 2026: Qwen3.5-2B ran 34 benchmark tasks without a reset
 * once, then made the GPU stop at the self-check's first prompt four times in a row, twice with WebLLM's
 * prompt chunk at 1,024 tokens and twice at 256; Windows froze twice and recovered twice (docs/m0-benchmark.md).
 */
export const INTEL_2B_HANGS =
  "Not recommended on integrated Intel graphics. In testing on such a laptop, this model once ran for half an hour, then made the GPU stop responding at the model test's first answer four times in a row, twice freezing Windows until a restart. Use a local model server, which ran Qwen3.5-2B and Qwen3.5-4B without trouble on the same laptop.";

/**
 * Measured on the same laptop, 31 December 2026: the model test passed once in Edge (13.8 tokens/s) and
 * once in Chrome (13.9 tokens/s), and each time the next one lost the GPU (DXGI_ERROR_DEVICE_HUNG);
 * Windows recovered both times (docs/m0-benchmark.md).
 */
export const INTEL_08B_HANGS =
  "Not recommended on integrated Intel graphics. In testing on such a laptop, this model passed the model test once in Edge and once in Chrome, and each time made the GPU stop responding at the next one, as Qwen3.5-2B and Qwen3.5-4B did. Use a local model server, which ran Qwen3.5-2B and Qwen3.5-4B without trouble on the same laptop, and gives better answers.";

export interface StorageInfo {
  /** Free browser storage for this site, in MB. */
  freeMB: number;
  /** Whether this model is already in the browser's cache. */
  downloaded: boolean;
}

export interface BrowserModelCheck {
  /** The variant to load: 16-bit when the GPU supports it, otherwise the 32-bit fallback. */
  variant: BrowserModelVariant;
  /** Reasons the model cannot run here at all. */
  problems: string[];
  /** Reasons it may not work well; the model test decides. */
  warnings: string[];
}


/** The compatibility check for running one model in this browser. */
export function checkBrowserModel(caps: DeviceCapabilities, model: BrowserModel, storage?: StorageInfo): BrowserModelCheck {
  const variant = variantFor(caps, model);
  const problems: string[] = [];
  const warnings: string[] = [];
  if (!caps.webgpu) {
    problems.push("This browser does not offer WebGPU. Use a recent Chrome or Edge, or a local model server.");
    return { variant, problems, warnings };
  }
  if (caps.maxBufferMiB !== undefined && caps.maxBufferMiB < MIN_BUFFER_MIB) {
    problems.push(`This GPU allows buffers of only ${caps.maxBufferMiB} MiB; the model needs at least ${MIN_BUFFER_MIB} MiB.`);
  }
  if (storage && !storage.downloaded && storage.freeMB < model.downloadMB * 1.1) {
    problems.push(`Not enough browser storage: the download needs ${gb(model.downloadMB)}, and about ${gb(storage.freeMB)} is free.`);
  }
  if (caps.shaderF16 === false) {
    warnings.push(
      `This GPU lacks 16-bit shader support, so Kovrune uses the 32-bit version of the model. It needs more GPU memory (${gb(variant.vramMB)}) and runs slower.`,
    );
  }
  const vendor = caps.vendor?.toLowerCase() ?? "";
  if (isIntegratedIntel(caps)) {
    warnings.push(
      model.key === STANDARD_BROWSER_MODELS[0]!.key ? INTEL_4B_FREEZES : model.key === STANDARD_BROWSER_MODELS[1]!.key ? INTEL_2B_HANGS : INTEL_08B_HANGS,
    );
  } else if (!CAPABLE_VENDORS.has(vendor)) {
    warnings.push("The browser path has not been tested on this GPU. The model test will show whether it works here.");
  }
  if (!memoryFits(caps, variant)) {
    warnings.push(
      `This device reports about ${caps.ramGiB} GB of memory, and the model needs about ${gb(variant.vramMB)} of GPU memory. It may fail to load, near the end; on a phone the page may just reload.`,
    );
  }
  return { variant, problems, warnings };
}
