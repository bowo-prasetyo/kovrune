import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { describe, it } from "node:test";
import { MAX_GRAMMAR_WHITESPACE, patchWebLLM, WEBLLM_MODULE } from "../src/models/webllm-patch.ts";

const require = createRequire(import.meta.url);

describe("WebLLM grammar whitespace patch", () => {
  it("applies once to the installed WebLLM and limits whitespace as WebLLM 0.2.89 does", async () => {
    const path = require.resolve("@mlc-ai/web-llm");
    assert.match(path, WEBLLM_MODULE);
    const code = await readFile(path, "utf8");
    const patched = patchWebLLM(code);
    assert.ok(
      patched.includes(`compileJSONSchema(responseFormat.schema, true, undefined, undefined, true, ${MAX_GRAMMAR_WHITESPACE})`),
    );
    // The patched call matches XGrammar's signature in this version.
    assert.match(code, /async compileJSONSchema\(schema, anyWhitespace = true, indent = 2, separators, strictMode = true, maxWhitespaceCnt\)/);
    assert.equal(patched.length - code.length, ", true, undefined, undefined, true, 16".length);
  });

  it("fails rather than build an unpatched WebLLM", () => {
    assert.throws(() => patchWebLLM("no such line"), /found it 0 times/);
    const line = "this.grammarCompiler.compileJSONSchema(responseFormat.schema)";
    assert.throws(() => patchWebLLM(`${line}\n${line}`), /found it 2 times/);
  });
});
