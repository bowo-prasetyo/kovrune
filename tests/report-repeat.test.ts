import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { compareReportRuns, reportUsedPromptCache, type RecordedReportRun } from "../eval/harness/report-repeat.ts";

const section = (question: string, answer: string, cachedTokens?: number) => ({ question, answer, status: "verified", quotesFound: false, ...(cachedTokens === undefined ? {} : { cachedTokens }) });
const run = (extraBody: Record<string, unknown> | undefined, sections: RecordedReportRun["results"][number]["sections"]): RecordedReportRun => ({
  environment: extraBody ? { extraBody } : {},
  results: [{ suite: "reports", taskId: "rp05", plan: { title: "Ada", sections: sections.map((s) => s.question) }, sections }],
});

describe("report runs: the prompt cache and repeats (harness 0.130.0)", () => {
  it("tells whether a run used the prompt cache", () => {
    assert.equal(reportUsedPromptCache(run(undefined, [section("Q1", "A", 120)])), true, "cached tokens reused");
    assert.equal(reportUsedPromptCache(run({ cache_prompt: false }, [section("Q1", "A")])), false, "turned off");
    assert.equal(reportUsedPromptCache(run(undefined, [section("Q1", "A", 0)])), false, "none reused");
    assert.equal(reportUsedPromptCache(run(undefined, [section("Q1", "A")])), undefined, "not recorded");
  });

  it("compares two runs report by report: the plan, then each section", () => {
    const a = run({ cache_prompt: false }, [section("Q1", "A"), section("Q2", "B")]);
    assert.deepEqual(compareReportRuns(a, a), [{ taskId: "rp05", suite: "reports", planSame: true, sectionsSame: 2, sections: 2 }]);
    const answerDiffers = run({ cache_prompt: false }, [section("Q1", "A"), section("Q2", "C")]);
    assert.equal(compareReportRuns(a, answerDiffers)[0]!.sectionsSame, 1);
    const planDiffers = run({ cache_prompt: false }, [section("Q1", "A"), section("Q3", "B")]);
    assert.deepEqual(compareReportRuns(a, planDiffers)[0], { taskId: "rp05", suite: "reports", planSame: false, sectionsSame: 0, sections: 2 });
    assert.deepEqual(compareReportRuns(a, { environment: {}, results: [] }), [], "a report only one run wrote is left out");
  });
});
