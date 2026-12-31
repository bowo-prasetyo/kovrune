import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { describe, it } from "node:test";
import { MAX_GRAMMAR_WHITESPACE, PATCHES, patchWebLLM, WEBLLM_MODULE } from "../src/models/webllm-patch.ts";

const require = createRequire(import.meta.url);
const webllmCode = async () => {
  const path = require.resolve("@mlc-ai/web-llm");
  assert.match(path, WEBLLM_MODULE);
  return readFile(path, "utf8");
};

describe("WebLLM patches", () => {
  it("limits grammar whitespace as WebLLM 0.2.89 does", async () => {
    const code = await webllmCode();
    const patched = patchWebLLM(code);
    assert.ok(
      patched.includes(`compileJSONSchema(responseFormat.schema, true, undefined, undefined, true, ${MAX_GRAMMAR_WHITESPACE})`),
    );
    // The patched call matches XGrammar's signature in this version.
    assert.match(code, /async compileJSONSchema\(schema, anyWhitespace = true, indent = 2, separators, strictMode = true, maxWhitespaceCnt\)/);
  });

  it("lets the config lower the prompt chunk, in the chat pipeline where the config is in scope", async () => {
    const patched = patchWebLLM(await webllmCode());
    const at = patched.indexOf("Math.min(metadata.prefill_chunk_size, config.prefill_chunk_size)");
    assert.ok(at > 0);
    // The same constructor goes on to read the config's window sizes, so `config` is the model's.
    assert.ok(patched.lastIndexOf("class LLMChatPipeline", at) > patched.lastIndexOf("class EmbeddingPipeline", at));
    assert.match(patched.slice(at, at + 1500), /this\.slidingWindowSize = config\.sliding_window_size;/);
    // The KV cache is made with the chunk the patch sets.
    assert.match(patched.slice(at, at + 8000), /this\.tvm\.makeShapeTuple\(\[this\.prefillChunkSize\]\)/);
    // The embedding pipeline keeps its own rule (its chunk must equal its context window).
    assert.equal(patched.split("this.prefillChunkSize = metadata.prefill_chunk_size;").length - 1, 1);
  });

  it("changes nothing else", async () => {
    const code = await webllmCode();
    const grown = PATCHES.reduce((n, p) => n + p.to.length - p.from.length, 0);
    assert.equal(patchWebLLM(code).length - code.length, grown);
  });

  it("fails rather than build an unpatched WebLLM", () => {
    assert.throws(() => patchWebLLM("no such line"), /expected the grammar line once in WebLLM, found 0/);
    const line = PATCHES[0]!.from;
    assert.throws(() => patchWebLLM(`${line}\n${line}`), /found 2/);
    assert.throws(() => patchWebLLM(line), /expected the prefill chunk lines once in WebLLM, found 0/);
  });
});
