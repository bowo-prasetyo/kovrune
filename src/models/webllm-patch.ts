// Changes to the pinned WebLLM (0.2.85), applied when the app is built.
//
// 1. Grammar whitespace. WebLLM 0.2.85 compiles a reply's JSON schema with XGrammar's defaults,
//    which allow any amount of whitespace between JSON tokens. A model that wants to end its reply
//    before the JSON is complete can then only write whitespace, and does until the length limit:
//    seen with Qwen3.5-2B on integrated Intel graphics, together with the wrong stop tokens that
//    QWEN35_STOP_TOKEN_IDS (pinned.ts) corrects. WebLLM 0.2.89 allows at most 16 whitespace
//    characters between tokens; this makes 0.2.85 do the same, with the same call.
//
// 2. Prompt chunk. WebLLM reads a prompt in chunks of the size its model library was compiled for
//    (1,024 tokens for the Qwen3.5 libraries), taken from the library's metadata: the
//    `prefill_chunk_size` in a model's config is ignored. The patch lets the config lower the chunk,
//    never raise it: the compiled kernels take any length up to their own, as the last chunk of
//    every prompt already does. From 0.122.0 to 0.123.0 the app read prompts 256 tokens at a time on
//    integrated Intel graphics, in case shorter GPU steps kept Windows from resetting the driver;
//    the class 1 laptop's GPU stopped with 256 too (docs/m0-benchmark.md, harness 0.124.0), so the
//    app keeps the library's chunk, and only the benchmark page offers a smaller one, for experiments.
//
// Moving to WebLLM 0.2.89 itself is not done: on a software GPU its memory grew without limit from
// the first prompt, where 0.2.85's did not (docs/m0-benchmark.md, harness 0.122.0).
//
// Each patch is exact: if its code isn't found once (another WebLLM version), the build fails.

import type { Plugin } from "vite";

/** WebLLM's module that the patch applies to. */
export const WEBLLM_MODULE = /[\\/]@mlc-ai[\\/]web-llm[\\/]lib[\\/]index\.js$/;

/** The longest run of whitespace a reply's grammar allows between JSON tokens, as in WebLLM 0.2.89. */
export const MAX_GRAMMAR_WHITESPACE = 16;

interface Patch {
  name: string;
  from: string;
  to: string;
}

export const PATCHES: Patch[] = [
  {
    name: "grammar line",
    from: "this.grammarCompiler.compileJSONSchema(responseFormat.schema)",
    // compileJSONSchema(schema, anyWhitespace, indent, separators, strictMode, maxWhitespaceCnt)
    to: `this.grammarCompiler.compileJSONSchema(responseFormat.schema, true, undefined, undefined, true, ${MAX_GRAMMAR_WHITESPACE})`,
  },
  {
    // In LLMChatPipeline's constructor, where `config` is the model's config with the engine's chat options.
    name: "prefill chunk lines",
    from: `this.prefillChunkSize = metadata.prefill_chunk_size;
        log.info("Using prefillChunkSize: ", this.prefillChunkSize);`,
    to: `this.prefillChunkSize = config.prefill_chunk_size > 0 ? Math.min(metadata.prefill_chunk_size, config.prefill_chunk_size) : metadata.prefill_chunk_size;
        log.info("Using prefillChunkSize: ", this.prefillChunkSize);`,
  },
];

/** WebLLM's code with every patch applied. Throws unless each patch's code occurs exactly once. */
export function patchWebLLM(code: string): string {
  for (const patch of PATCHES) {
    const count = code.split(patch.from).length - 1;
    if (count !== 1) {
      throw new Error(`webllm-patch: expected the ${patch.name} once in WebLLM, found ${count}; check the patch for this WebLLM version`);
    }
    code = code.replace(patch.from, patch.to);
  }
  return code;
}

/**
 * The Vite plugin. It runs in builds and on the dev server; the configs exclude WebLLM from the
 * dev server's dependency pre-bundling, which plugins don't see. The worker that runs the model
 * bundles WebLLM separately, so the plugin goes in `worker.plugins` too.
 */
export function webllmPatch(): Plugin {
  return {
    name: "kovrune-webllm-patch",
    transform(code, id) {
      if (!WEBLLM_MODULE.test(id.split("?")[0]!)) return undefined;
      return { code: patchWebLLM(code), map: null };
    },
  };
}
