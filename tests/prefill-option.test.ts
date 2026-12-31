import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { describe, it } from "node:test";

const read = (path: string) => readFile(new URL(path, import.meta.url), "utf8");

describe("WebLLM's prompt chunk", () => {
  it("is the model library's in the app: the 256-token chunk on Intel graphics did not stop the GPU hangs", async () => {
    const app = await read("../src/app/models.ts");
    assert.doesNotMatch(app, /prefillChunk/);
    await assert.rejects(read("../src/models/prefill-chunk.ts"), { code: "ENOENT" });
  });

  it("can still be set on the benchmark page, for experiments, and is recorded in the report", async () => {
    const loader = await read("../src/models/webllm.ts");
    assert.match(loader, /prefill_chunk_size: options\.prefillChunk/);
    const bench = await read("../eval/browser/main.ts");
    assert.match(bench, /prefillChunk: options\.prefillChunk,/);
    assert.match(bench, /prefillChunk: options\.prefillChunk \?\? "library"/);
    // Nothing fills the field in: blank means the library's chunk.
    assert.doesNotMatch(bench, /\$<HTMLInputElement>\("prefill-chunk"\)\.value =/);
  });

  it("leaves the benchmark page's Run button disabled until the GPU is detected", async () => {
    const html = await read("../eval/browser/index.html");
    assert.match(html, /<button id="run" disabled>/);
    const bench = await read("../eval/browser/main.ts");
    assert.match(bench, /const updateRunButton = \(\) => \(\$<HTMLButtonElement>\("run"\)\.disabled = !hardwareKnown \|\| running\);/);
    assert.ok(bench.indexOf('$("environment").textContent = JSON.stringify(hw, null, 2)') < bench.indexOf("hardwareKnown = true;"));
    assert.doesNotMatch(bench, /\$<HTMLButtonElement>\("run"\)\.disabled = false/);
  });
});
