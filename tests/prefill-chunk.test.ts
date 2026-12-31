import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { describe, it } from "node:test";
import { INTEL_PREFILL_CHUNK, prefillChunkFor } from "../src/models/prefill-chunk.ts";

describe("prompt chunk by GPU", () => {
  it("reads prompts in smaller chunks on Intel graphics only", () => {
    assert.equal(INTEL_PREFILL_CHUNK, 256);
    assert.equal(prefillChunkFor("intel"), 256);
    assert.equal(prefillChunkFor("Intel"), 256);
    for (const vendor of ["nvidia", "amd", "apple", "google", "", undefined]) assert.equal(prefillChunkFor(vendor), undefined);
  });

  it("is passed to WebLLM by the app and the benchmark page", async () => {
    const loader = await readFile(new URL("../src/models/webllm.ts", import.meta.url), "utf8");
    assert.match(loader, /prefill_chunk_size: options\.prefillChunk/);
    const app = await readFile(new URL("../src/app/models.ts", import.meta.url), "utf8");
    assert.match(app, /prefillChunk: prefillChunkFor\(caps\.vendor\)/);
    const bench = await readFile(new URL("../eval/browser/main.ts", import.meta.url), "utf8");
    assert.match(bench, /prefillChunk: options\.prefillChunk,/);
    assert.match(bench, /prefillChunk: options\.prefillChunk \?\? "library"/);
  });
});
