import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { describe, it } from "node:test";
import { INTEL_PREFILL_CHUNK, isDiscreteIntel, prefillChunkFor } from "../src/models/prefill-chunk.ts";

describe("prompt chunk by GPU", () => {
  it("reads prompts in smaller chunks on integrated Intel graphics", () => {
    assert.equal(INTEL_PREFILL_CHUNK, 256);
    // Chromium's names for integrated Intel GPUs; "gen-12lp" is the class 1 laptop's Iris Xe.
    for (const architecture of ["gen-9", "gen-11", "gen-12lp", "xe-lpg", "xe-2lpg", "xe-3lpg", "xe-3lpg-xs"]) {
      assert.equal(prefillChunkFor({ vendor: "intel", architecture }), 256, architecture);
    }
    assert.equal(prefillChunkFor({ vendor: "Intel", architecture: "gen-12lp" }), 256);
  });

  it("counts an Intel GPU with no reported architecture as integrated", () => {
    assert.equal(prefillChunkFor({ vendor: "intel" }), 256);
    assert.equal(prefillChunkFor({ vendor: "intel", architecture: "" }), 256);
  });

  it("keeps the library's chunk on discrete Intel GPUs and other vendors", () => {
    // Arc A-series (Alchemist) and B-series (Battlemage) cards.
    for (const architecture of ["gen-12hp", "xe-2hpg", "XE-2HPG"]) {
      assert.ok(isDiscreteIntel(architecture), architecture);
      assert.equal(prefillChunkFor({ vendor: "intel", architecture }), undefined, architecture);
    }
    for (const vendor of ["nvidia", "amd", "apple", "google", "", undefined]) {
      assert.equal(prefillChunkFor({ vendor, architecture: "gen-12lp" }), undefined);
    }
    assert.equal(prefillChunkFor({}), undefined);
  });

  it("enables the benchmark page's Run button only once the GPU is detected", async () => {
    const html = await readFile(new URL("../eval/browser/index.html", import.meta.url), "utf8");
    assert.match(html, /<button id="run" disabled>/);
    const bench = await readFile(new URL("../eval/browser/main.ts", import.meta.url), "utf8");
    assert.match(bench, /const updateRunButton = \(\) => \(\$<HTMLButtonElement>\("run"\)\.disabled = !hardwareKnown \|\| running\);/);
    // The chunk is filled in before Run is enabled.
    const fill = bench.indexOf('$<HTMLInputElement>("prefill-chunk").value = String(chunk)');
    const known = bench.indexOf("hardwareKnown = true;");
    assert.ok(fill > 0 && known > fill);
    assert.doesNotMatch(bench, /\$<HTMLButtonElement>\("run"\)\.disabled = false/);
  });

  it("is passed to WebLLM by the app and the benchmark page", async () => {
    const loader = await readFile(new URL("../src/models/webllm.ts", import.meta.url), "utf8");
    assert.match(loader, /prefill_chunk_size: options\.prefillChunk/);
    const app = await readFile(new URL("../src/app/models.ts", import.meta.url), "utf8");
    assert.match(app, /prefillChunk: prefillChunkFor\(caps\)/);
    const bench = await readFile(new URL("../eval/browser/main.ts", import.meta.url), "utf8");
    assert.match(bench, /prefillChunk: options\.prefillChunk,/);
    assert.match(bench, /prefillChunk: options\.prefillChunk \?\? "library"/);
  });
});
