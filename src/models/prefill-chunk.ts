// The size of the chunks WebLLM reads a prompt in, by GPU. Kept apart from webllm.ts, which loads
// WebLLM itself (about 6 MB), so pages can choose the chunk before loading a model.

/**
 * How many prompt tokens WebLLM reads in one GPU step on integrated Intel graphics. The model
 * libraries are compiled for 1,024. Windows resets the graphics driver when one piece of GPU work
 * takes about 2 seconds, and on the class 1 laptop (Intel Iris Xe) every reset and freeze came at
 * the first prompt after loading, on WebLLM 0.2.85 with and without the 0.121.0 fixes
 * (docs/m0-benchmark.md, harness 0.122.0). A quarter of the chunk makes each step about a quarter
 * as long, at some cost in prefill speed. It saves little memory: the library's working memory is
 * planned for its own chunk when it is compiled.
 */
export const INTEL_PREFILL_CHUNK = 256;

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
 * The prompt chunk for a GPU: smaller on integrated Intel graphics, else the model library's own.
 * An Intel GPU whose architecture isn't reported counts as integrated: a smaller chunk costs some
 * prefill speed, a driver reset can cost a restart.
 */
export function prefillChunkFor(gpu: { vendor?: string; architecture?: string }): number | undefined {
  return gpu.vendor?.toLowerCase() === "intel" && !isDiscreteIntel(gpu.architecture) ? INTEL_PREFILL_CHUNK : undefined;
}
