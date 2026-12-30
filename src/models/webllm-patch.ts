// A fix from a later WebLLM, applied to the pinned version when the app is built.
//
// WebLLM 0.2.85 compiles a reply's JSON schema with XGrammar's defaults, which allow any amount of
// whitespace between JSON tokens. A model that wants to end its reply before the JSON is complete
// can then only write whitespace, and does until the length limit: seen with Qwen3.5-2B on
// integrated Intel graphics, together with the wrong stop tokens that QWEN35_STOP_TOKEN_IDS
// (pinned.ts) corrects. WebLLM 0.2.89 allows at most 16 whitespace characters between tokens; this
// makes 0.2.85 do the same, with the same call. Moving to 0.2.89 itself would change the WebGPU
// runtime and the model libraries, which need testing on real GPUs first.
//
// The patch is exact: if the line isn't found once (another WebLLM version), the build fails.

import type { Plugin } from "vite";

/** WebLLM's module that the patch applies to. */
export const WEBLLM_MODULE = /[\\/]@mlc-ai[\\/]web-llm[\\/]lib[\\/]index\.js$/;

/** The longest run of whitespace a reply's grammar allows between JSON tokens, as in WebLLM 0.2.89. */
export const MAX_GRAMMAR_WHITESPACE = 16;

const UNPATCHED = "this.grammarCompiler.compileJSONSchema(responseFormat.schema)";
// compileJSONSchema(schema, anyWhitespace, indent, separators, strictMode, maxWhitespaceCnt)
const PATCHED = `this.grammarCompiler.compileJSONSchema(responseFormat.schema, true, undefined, undefined, true, ${MAX_GRAMMAR_WHITESPACE})`;

/** WebLLM's code with the whitespace limit. Throws unless the line to patch occurs exactly once. */
export function patchWebLLM(code: string): string {
  const count = code.split(UNPATCHED).length - 1;
  if (count !== 1) {
    throw new Error(`webllm-patch: expected the grammar line once in WebLLM, found it ${count} times; check the patch for this WebLLM version`);
  }
  return code.replace(UNPATCHED, PATCHED);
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
