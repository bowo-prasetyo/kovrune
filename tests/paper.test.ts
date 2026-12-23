import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { ResearchLibrary } from "../src/agent/research.ts";
import type { SourceDocument } from "../src/tools/search.ts";
import { echoesWithoutNaming, FIX_CHECKS, headNoun, nothingSpecific, restates } from "../eval/paper/fix-checks.ts";
import { actionDocIds, countLabels, emptyCounts, layerLabels } from "../eval/paper/layers.ts";
import { mergeQasper, type QasperReport, type QasperSaved } from "../eval/paper/runs.ts";

const doc: SourceDocument = {
  id: "orbit-notes",
  title: "Orbit notes",
  text: "The probe reached orbit on 12 March 2031. Its main antenna failed two weeks later.",
};

describe("paper ablation layers", () => {
  const library = new ResearchLibrary([doc]);
  const question = "When did the probe reach orbit?";

  it("labels an answer with a made-up quote only when no checks are used", () => {
    const final = { found: true, answer: "The probe reached orbit on 12 March 2031.", evidence: [{ docId: "orbit-notes", quote: "The probe reached orbit in April." }] };
    const labels = layerLabels(final, library, question, [], false);
    assert.deepEqual(labels, { none: true, quotes: false, words: false, all: false });
  });

  it("passes the quote and word checks for an answer its quote states", () => {
    const final = { found: true, answer: "The probe reached orbit on 12 March 2031.", evidence: [{ docId: "orbit-notes", quote: "The probe reached orbit on 12 March 2031." }] };
    const labels = layerLabels(final, library, question, ['read {"docId":"orbit-notes"}'], true);
    assert.equal(labels.none, true);
    assert.equal(labels.quotes, true);
    assert.equal(labels.words, true);
  });

  it("does not label an answer the model did not find", () => {
    const labels = layerLabels({ found: false, answer: "Not found." }, library, question, [], false);
    assert.deepEqual(labels, { none: false, quotes: false, words: false, all: false });
  });

  it("counts labelled and wrong answers per layer", () => {
    const counts = emptyCounts();
    countLabels(counts, { none: true, quotes: true, words: false, all: false }, false);
    countLabels(counts, { none: true, quotes: true, words: true, all: true }, true);
    assert.deepEqual(counts.none, { labelled: 2, wrong: 1 });
    assert.deepEqual(counts.words, { labelled: 1, wrong: 0 });
  });

  it("reads document IDs from recorded actions", () => {
    assert.deepEqual(actionDocIds(['read {"docId":"a#2"}', 'search {"query":"x"}', 'final_answer {"evidence":[{"docId":"b","quote":"q"}]}']), ["a#2", "b"]);
  });
});

describe("paper QASPER merge", () => {
  const saved = (id: string, labelled: boolean, passed: boolean): QasperSaved => ({
    questionId: id,
    paperId: "p",
    question: "q",
    status: "verified",
    quotes: [],
    actions: [],
    replies: [],
    answerF1: passed ? 1 : 0,
    answerType: "extractive",
    evidenceF1: 0,
    labelled,
    kovrune: { scored: true, passed },
  });
  const unit = (file: string, results: QasperSaved[]) => ({
    file,
    report: {
      harnessVersion: "0.114.0",
      scoring: 2,
      complete: true,
      qasper: { version: "0.3", split: "test", seed: 1, count: 3, textEvidenceOnly: false },
      environment: { modelId: "m", notes: "paper-v1; unit u" },
      summary: undefined!,
      results,
    } satisfies QasperReport,
    predictions: results.map((r) => JSON.stringify({ question_id: r.questionId, predicted_answer: "", predicted_evidence: [] })),
  });

  it("joins units and rebuilds the summary", async () => {
    const merged = await mergeQasper("m", [unit("a", [saved("q1", true, false)]), unit("b", [saved("q2", true, true), saved("q3", false, false)])]);
    assert.deepEqual(merged.report.results.map((r) => r.questionId), ["q1", "q2", "q3"]);
    assert.equal(merged.predictions.length, 3);
    assert.deepEqual(merged.report.summary.falseReassurance.labelled, 2);
    assert.deepEqual(merged.report.summary.falseReassurance.wrong, 1);
    assert.equal(merged.report.environment.notes, "paper-v1; merged from 2 units");
  });

  it("refuses a question answered twice", async () => {
    await assert.rejects(mergeQasper("m", [unit("a", [saved("q1", true, true)]), unit("b", [saved("q1", true, true)])]), /answered twice/);
  });
});

describe("paper fix checks", () => {
  it("finds the noun a which/what question asks for", () => {
    assert.equal(headNoun("What levels of document preprocessing are looked at?"), "levels");
    assert.equal(headNoun("Which kind of baselines do they compare against?"), "baselines");
    assert.equal(headNoun("How big is the dataset?"), undefined);
  });

  it("flags an answer that repeats the question's noun without naming one", () => {
    assert.equal(echoesWithoutNaming("Which corpora did they use?", "four major corpora of broadcast news"), true);
    assert.equal(echoesWithoutNaming("Which corpora did they use?", "the ESTER and REPERE corpora"), false);
    assert.equal(echoesWithoutNaming("Is it English or French?", "the French corpora"), false);
  });

  it("flags an answer that adds at most one word to the question", () => {
    assert.equal(restates("Which corpora did they use?", "They used several corpora."), true);
    assert.equal(restates("Which corpora did they use?", "ESTER, REPERE and ETAPE."), false);
  });

  it("flags an answer with no name or number the question lacks", () => {
    assert.equal(nothingSpecific("What baseline is used?", "a strong baseline model"), true);
    assert.equal(nothingSpecific("What baseline is used?", "a BiLSTM-CRF tagger"), false);
    assert.equal(nothingSpecific("How many layers?", "It has 12 layers."), false);
  });

  it("never lets a lexical check flag a yes or no answer", () => {
    for (const name of ["R: adds at most one word", "S: no new name or number", "S2: S, which/what only"]) {
      assert.equal(FIX_CHECKS[name]!("What do they use?", "Yes, they do."), false, name);
    }
  });
});
