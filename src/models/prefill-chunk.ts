// The size of the chunks WebLLM reads a prompt in, by GPU. Kept apart from webllm.ts, which loads
// WebLLM itself (about 6 MB), so pages can choose the chunk before loading a model.

/**
 * How many prompt tokens WebLLM reads in one GPU step on integrated Intel graphics. The model
 * libraries are compiled for 1,024. Windows resets the graphics driver when one piece of GPU work
 * takes about 2 seconds, and on the class 1 laptop (Intel Iris Xe) every reset and freeze came at
 * the first prompt after loading, on WebLLM 0.2.85 with and without the 0.119.0 fixes
 * (docs/m0-benchmark.md, harness 0.121.0). A quarter of the chunk makes each step about a quarter
 * as long, at some cost in prefill speed. It saves little memory: the library's working memory is
 * planned for its own chunk when it is compiled.
 */
export const INTEL_PREFILL_CHUNK = 256;

/** The prompt chunk for a GPU vendor: smaller on integrated Intel graphics, else the model library's own. */
export function prefillChunkFor(vendor: string | undefined): number | undefined {
  return vendor?.toLowerCase() === "intel" ? INTEL_PREFILL_CHUNK : undefined;
}
