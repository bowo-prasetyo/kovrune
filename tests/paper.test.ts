import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { ResearchLibrary } from "../src/agent/research.ts";
import type { SourceDocument } from "../src/tools/search.ts";
import { echoesWithoutNaming, FIX_CHECKS, headNoun, nothingSpecific, restates } from "../eval/paper/fix-checks.ts";
import { actionDocIds, backingPath, countLabels, emptyCounts, layerLabels } from "../eval/paper/layers.ts";
import { clusterPairedDifference, clusterRatioDifference, clusterRatioInterval, ratioClusters, seeded } from "../eval/paper/bootstrap.ts";
import { mergeQasper, type QasperReport, type QasperSaved } from "../eval/paper/runs.ts";
import { combinedCheck, ruleSummary } from "../eval/paper/majority.ts";
import type { Reference } from "../eval/qasper/data.ts";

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

  it("tells which layer 2 path backed an answer", () => {
    const quote = { docId: "orbit-notes", quote: "The probe reached orbit on 12 March 2031." };
    const sentence = { found: true, answer: "The probe reached orbit on 12 March 2031.", evidence: [quote] };
    assert.equal(backingPath(sentence, library, question, []), "sentence");
    // Too short to judge, but word for word in a quote that covers the question: the short-answer rule.
    assert.equal(backingPath({ found: true, answer: "March 2031", evidence: [quote] }, library, question, []), "short");
    // Too short to judge, and its quote does not cover the question: only the model's check can confirm it.
    assert.equal(backingPath({ found: true, answer: "March 2031", evidence: [{ docId: "orbit-notes", quote: "on 12 March 2031" }] }, library, question, []), "model");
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

describe("paper cluster bootstrap", () => {
  it("repeats exactly for a seed", () => {
    const a = seeded(7);
    const b = seeded(7);
    for (let i = 0; i < 5; i++) assert.equal(a(), b());
    const clusters = [{ num: 1, den: 4 }, { num: 0, den: 3 }, { num: 2, den: 5 }, { num: 0, den: 2 }];
    assert.deepEqual(clusterRatioInterval(clusters, 2000, 3), clusterRatioInterval(clusters, 2000, 3));
  });

  it("brackets the observed rate, and has no width when every cluster has the same rate", () => {
    const clusters = Array.from({ length: 30 }, (_, i) => ({ num: i % 3 === 0 ? 1 : 0, den: 2 }));
    const [lo, hi] = clusterRatioInterval(clusters, 4000, 1);
    assert.ok(lo < 10 / 60 && 10 / 60 < hi, `${lo} ${hi}`);
    assert.deepEqual(clusterRatioInterval([{ num: 1, den: 4 }, { num: 2, den: 8 }], 500, 1), [0.25, 0.25]);
  });

  it("widens when the errors sit in a few clusters", () => {
    // 10 wrong of 100 either way: spread one per cluster, or all in one cluster.
    const spread = Array.from({ length: 10 }, () => ({ num: 1, den: 10 }));
    const lumped = [{ num: 10, den: 10 }, ...Array.from({ length: 9 }, () => ({ num: 0, den: 10 }))];
    const width = ([lo, hi]: [number, number]) => hi - lo;
    assert.ok(width(clusterRatioInterval(lumped, 4000, 1)) > width(clusterRatioInterval(spread, 4000, 1)));
  });

  it("gives the sign and size of a paired difference", () => {
    const clusters = Array.from({ length: 40 }, () => ({ a: 1, b: 3, n: 4 }));
    const { interval, p } = clusterPairedDifference(clusters, 2000, 1);
    assert.deepEqual(interval, [0.5, 0.5]);
    assert.equal(p, 2 / 2000);
    const mixed = Array.from({ length: 40 }, (_, i) => ({ a: i % 2, b: (i + 1) % 2, n: 1 }));
    assert.ok(clusterPairedDifference(mixed, 2000, 1).p > 0.5);
  });

  it("gives the difference of two independent rates", () => {
    const x = Array.from({ length: 20 }, () => ({ num: 0, den: 5 }));
    const y = Array.from({ length: 20 }, () => ({ num: 1, den: 2 }));
    assert.deepEqual(clusterRatioDifference(x, y, 500, 1), [0.5, 0.5]);
  });

  it("groups items into clusters, counting only the denominator's items", () => {
    const items = [
      { doc: "a", labelled: true, right: false },
      { doc: "a", labelled: true, right: true },
      { doc: "a", labelled: false, right: false },
      { doc: "b", labelled: false, right: true },
    ];
    const clusters = ratioClusters(items, (i) => i.doc, (i) => !i.right, (i) => i.labelled);
    assert.deepEqual(clusters, [{ num: 1, den: 2 }, { num: 0, den: 0 }]);
  });
});

describe("paper QASPER annotator rules", () => {
  const yes: Reference = { type: "boolean", answer: "Yes", spans: [], evidence: [] };
  const no: Reference = { type: "boolean", answer: "No", spans: [], evidence: [] };
  const long: Reference = { type: "abstractive", answer: "They train a classifier on features extracted from each sentence", spans: [], evidence: [] };
  const answer = (text: string) => ({ status: "verified", final: { found: true, answer: text } }) as never;

  it("passes a minority annotator's answer only under the any rule", () => {
    const refs = [yes, no, no];
    assert.equal(combinedCheck(refs, answer("Yes, it does."), "any").passed, true);
    assert.equal(combinedCheck(refs, answer("Yes, it does."), "majority").passed, false);
    assert.equal(combinedCheck(refs, answer("No."), "strict").passed, true);
  });

  it("passes an even split under majority but not under strict", () => {
    const refs = [yes, no];
    assert.equal(combinedCheck(refs, answer("Yes."), "majority").passed, true);
    assert.equal(combinedCheck(refs, answer("Yes."), "strict").passed, false);
  });

  it("leaves annotators with long free-form answers out of the count", () => {
    assert.equal(combinedCheck([yes, long], answer("Yes."), "strict").passed, true);
    assert.equal(combinedCheck([long], answer("Yes."), "majority").scored, false);
  });

  it("counts right, backed and wrong backed answers under a rule", () => {
    const rows = [
      { refs: [yes, no, no], result: answer("Yes."), labelled: true },
      { refs: [no], result: answer("No."), labelled: true },
      { refs: [yes], result: answer("Yes."), labelled: false },
    ];
    assert.deepEqual(ruleSummary(rows, "any"), { scored: 3, right: 3, labelled: 2, wrongLabelled: 0, rightLabelled: 2 });
    assert.deepEqual(ruleSummary(rows, "majority"), { scored: 3, right: 2, labelled: 2, wrongLabelled: 1, rightLabelled: 1 });
  });
});
