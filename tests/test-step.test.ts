import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { describe, it } from "node:test";

describe("model test page", () => {
  it("shows one error at a time: a new test clears the last result, and a load error hides it", async () => {
    const page = await readFile(new URL("../src/app/steps/TestStep.tsx", import.meta.url), "utf8");
    // Test again clears the last result before loading or testing again.
    const click = page.slice(page.indexOf("onClick={() => {"), page.indexOf("Test again\n"));
    assert.match(click, /setState\(\{ phase: "waiting" \}\);\s*\n\s*if \(browserModelLost\(\)\) load\.retry\(\);/);
    // A result is shown only while the model is loaded, so a load error (with its own Try again) stands alone.
    for (const phase of ["error", "done"]) assert.match(page, new RegExp(`\\{ready && state\\.phase === "${phase}"`));
    assert.doesNotMatch(page, /\{state\.phase === "(error|done)" &&/);
  });
});
