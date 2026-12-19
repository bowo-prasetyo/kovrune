import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { CheckedEvidence } from "../src/agent/evidence.ts";
import type { ResearchResult } from "../src/agent/research.ts";
import { documentId, goldSubset, paperDocument, references, sampleQuestions, type QasperPaper, type QasperQuestion, type QasperSplit } from "../eval/qasper/data.ts";
import { answerF1, evidenceF1, factGiven, kovruneCheck, normalizeAnswer, paragraphF1, predictedEvidence, submittedAnswer, summarize, tokenF1 } from "../eval/qasper/metrics.ts";

// A made-up paper in QASPER's format; the dataset itself is not committed.
const intro = "We present Tinybert-X, a compressed encoder for low-resource languages. It is trained on 3,044 sentences in 100 dialogs.";
const results = "Tinybert-X reaches 81.2 F1 on the test set, but it does not outperform the full model on Swahili.";
const caption = "Table 1: F1 of each model on the five languages.";

const paper: QasperPaper = {
  title: "Tinybert-X: Compressed Encoders for Low-Resource Languages",
  abstract: "We compress BERT for five low-resource languages.",
  full_text: [
    { section_name: "Introduction", paragraphs: [intro, ""] },
    { section_name: "Experiments ::: Results", paragraphs: [results] },
  ],
  figures_and_tables: [{ file: "1-Table1-1.png", caption }],
  qas: [],
};

const answer = (a: Partial<QasperQuestion["answers"][number]["answer"]>) => ({
  answer: { unanswerable: false, extractive_spans: [], yes_no: null, free_form_answer: "", evidence: [], highlighted_evidence: [], ...a },
});

const question: QasperQuestion = {
  question: "How big is the dataset?",
  question_id: "q1",
  answers: [
    answer({ extractive_spans: [" 3,044 sentences in 100 dialogs"], evidence: [intro] }),
    answer({ free_form_answer: "3,044 sentences", evidence: [intro, "Introduction"] }),
    answer({ unanswerable: true }),
  ],
};

const result = (found: boolean, answerText: string, quotes: Array<{ quote: string; verified: boolean }> = []): Pick<ResearchResult, "final" | "status" | "evidence"> => ({
  final: { found, answer: answerText, evidence: quotes.map(({ quote }) => ({ docId: documentId("1"), quote })) },
  status: !found ? "not-found" : quotes.some((q) => q.verified) ? "verified" : "unverified",
  evidence: quotes.map(({ quote, verified }) => ({ docId: documentId("1"), quote, verified }) as CheckedEvidence),
});

describe("QASPER adapter", () => {
  it("reads each annotation as the official evaluator does", () => {
    const refs = references(question);
    assert.deepEqual(
      refs.map((r) => [r.type, r.answer]),
      [["extractive", " 3,044 sentences in 100 dialogs"], ["abstractive", "3,044 sentences"], ["none", "Unanswerable"]],
    );
    assert.deepEqual(refs[0]!.spans, ["3,044 sentences in 100 dialogs"]);
    const boolean = references({ ...question, answers: [answer({ yes_no: false, evidence: [`FLOAT SELECTED: ${caption}`, results] })] }, true);
    assert.deepEqual([boolean[0]!.answer, boolean[0]!.evidence], ["No", [results]]);
  });

  it("writes the paper as one document, with every evidence unit found by position", () => {
    const { document, units } = paperDocument("1911.10742", paper);
    assert.equal(document.id, "qasper-1911-10742");
    assert.ok(document.text.startsWith("# Tinybert-X"));
    assert.ok(document.text.includes("## Experiments ::: Results"));
    for (const unit of units) {
      const evidence = unit.evidence.replace(/^FLOAT SELECTED: /, "");
      assert.equal(document.text.slice(unit.start, unit.end), evidence);
    }
    assert.deepEqual(
      units.map((u) => u.evidence),
      [paper.abstract, "Introduction", intro, "Experiments ::: Results", results, `FLOAT SELECTED: ${caption}`],
    );
  });

  it("normalises and scores answers as the SQuAD and QASPER evaluators do", () => {
    assert.equal(normalizeAnswer("The  3,044 Sentences, in an archive!"), "3044 sentences in archive");
    assert.equal(normalizeAnswer("Théâtre a la mode"), "théâtre la mode");
    assert.equal(tokenF1("3,044 sentences in 100 dialogs", " 3,044 sentences in 100 dialogs"), 1);
    // 2 of 3 predicted tokens and 2 of 5 expected: precision 2/3, recall 2/5.
    assert.equal(Math.round(tokenF1("3044 sentences total", "3,044 sentences in 100 dialogs") * 1000) / 1000, 0.5);
    assert.equal(tokenF1("", "anything"), 0);
    assert.equal(paragraphF1([], []), 1);
    assert.equal(paragraphF1(["a"], []), 0);
    assert.equal(paragraphF1(["a", "b"], ["a"]), 2 / 3);
    const refs = references(question);
    assert.deepEqual(answerF1("Unanswerable", refs), { f1: 1, type: "none" });
    assert.deepEqual(answerF1("3,044 sentences", refs), { f1: 1, type: "abstractive" });
    assert.deepEqual(answerF1("nothing alike", refs), { f1: 0, type: "extractive" });
    assert.equal(evidenceF1([intro], refs), 1);
    assert.equal(evidenceF1([], refs), 1, "the unanswerable annotation has no evidence, so an empty prediction matches it");
    assert.equal(evidenceF1([results], refs.slice(0, 2)), 0);
  });

  it("submits yes and no as the single word, and no answer as Unanswerable", () => {
    assert.equal(submittedAnswer(result(false, "The paper does not say.")), "Unanswerable");
    assert.equal(submittedAnswer(result(true, "No, it does not outperform the full model.")), "No");
    assert.equal(submittedAnswer(result(true, "Yes. It reaches 81.2 F1.")), "Yes");
    assert.equal(submittedAnswer(result(true, "Nothing beats it.")), "Nothing beats it.");
  });

  it("maps verified quotes to the paragraphs they come from", () => {
    const { document, units } = paperDocument("1", paper);
    const evidence = predictedEvidence(
      result(true, "x", [
        { quote: "trained on 3,044 sentences in 100 dialogs", verified: true },
        { quote: "Tinybert-X reaches 81.2 F1 on the test set", verified: true },
        { quote: "trained on 3,044 sentences", verified: true },
        { quote: "it reaches 99 F1", verified: false },
      ]),
      document.text,
      units,
    );
    assert.deepEqual(evidence, [intro, results]);
    const fromCaption = predictedEvidence(result(true, "x", [{ quote: "F1 of each model on the five languages", verified: true }]), document.text, units);
    assert.deepEqual(fromCaption, [`FLOAT SELECTED: ${caption}`]);
  });

  it("scores Kovrune's own way: every span, a verified quote, or found=false for unanswerable", () => {
    const refs = references(question);
    const quote = [{ quote: "trained on 3,044 sentences in 100 dialogs", verified: true }];
    assert.deepEqual(kovruneCheck(refs, result(true, "It has 3,044 sentences in 100 dialogs.", quote)), { scored: true, passed: true, matched: "extractive" });
    assert.deepEqual(kovruneCheck(refs, result(true, "It has 3,044 sentences.", quote)), { scored: true, passed: true, matched: "abstractive" }, "a short free-form answer is a spelling");
    assert.equal(kovruneCheck(refs, result(true, "It has 3,000 sentences.", quote)).passed, false);
    assert.equal(kovruneCheck(refs, result(true, "It has 3,044 sentences in 100 dialogs.", [{ quote: "3,044 sentences in 1000 dialogs", verified: false }])).passed, false);
    assert.deepEqual(kovruneCheck(refs, result(false, "Not found.")), { scored: true, passed: true, matched: "none" });
    const yesNo = references({ ...question, answers: [answer({ yes_no: false })] });
    const quoted = [{ quote: "it does not outperform the full model on Swahili", verified: true }];
    assert.equal(kovruneCheck(yesNo, result(true, "No, it does not outperform the full model.", quoted)).passed, true);
    assert.equal(kovruneCheck(yesNo, result(true, "Yes, it does.", quoted)).passed, false);
    const longFreeForm = references({ ...question, answers: [answer({ free_form_answer: "They compress the encoder by distilling it into a smaller one" })] });
    assert.deepEqual(kovruneCheck(longFreeForm, result(true, "They distil the encoder.", quoted)), { scored: false, passed: false });
    const yesFreeForm = references({ ...question, answers: [answer({ free_form_answer: "Yes, on Swahili" })] });
    assert.equal(kovruneCheck(yesFreeForm, result(true, "Yes, on Swahili.", quoted)).scored, false, "a free-form yes is not a spelling");
  });

  it("gives a fact in any order with one word in four missing, without S2ORC placeholders or the answer's brackets", () => {
    const n = normalizeAnswer;
    assert.equal(factGiven(n("SNLI, MultiNLI and SST"), n("SNLI and MultiNLI")), true, "every word of a short fact, in any order");
    assert.equal(factGiven(n("SNLI and SST"), n("SNLI and MultiNLI")), false, "a short fact needs every word");
    assert.equal(factGiven(n("the datasets are Quora Question Pairs"), n("Quora Question Pairs dataset")), true, "one word in four may be missing");
    assert.equal(factGiven(n("the Quora corpus"), n("Quora Question Pairs dataset")), false);
    assert.equal(factGiven(n("anything"), ""), false);
    const spans = (...extractive_spans: string[]) => references({ ...question, answers: [answer({ extractive_spans })] });
    const quoted = [{ quote: "we use SNLI", verified: true }];
    assert.equal(kovruneCheck(spans("SNLI BIBREF22 and MultiNLI BIBREF23"), result(true, "They use SNLI and MultiNLI.", quoted)).passed, true, "placeholders dropped");
    assert.equal(kovruneCheck(spans("BIBREF33"), result(true, "They follow BIBREF33.", quoted)).passed, true, "a placeholder-only span stays as it is");
    assert.equal(kovruneCheck(spans("BIBREF33"), result(true, "They follow Wang et al.", quoted)).passed, false);
    const shortFree = references({ ...question, answers: [answer({ free_form_answer: "NLG datasets" })] });
    assert.equal(kovruneCheck(shortFree, result(true, "On NLG (Natural Language Generation) datasets.", quoted)).passed, true, "brackets left out");
    assert.equal(kovruneCheck(shortFree, result(true, "On dialog datasets.", quoted)).passed, false);
  });

  it("samples the same questions for the same seed, whatever the order of the papers", () => {
    const qa = (id: string): QasperQuestion => ({ ...question, question_id: id });
    const split: QasperSplit = { a: { ...paper, qas: [qa("q3"), qa("q1")] }, b: { ...paper, qas: [qa("q2"), qa("q4"), qa("q5")] } };
    const reordered: QasperSplit = { b: split.b!, a: split.a! };
    const ids = (s: QasperSplit, seed: number) => sampleQuestions(s, { count: 3, seed }).map((x) => x.question.question_id);
    assert.deepEqual(ids(split, 1), ids(reordered, 1));
    assert.equal(new Set(ids(split, 1)).size, 3);
    assert.equal(sampleQuestions(split, { count: 99, seed: 1 }).length, 5);
    const subset = goldSubset(split, sampleQuestions(split, { count: 2, seed: 7 }));
    assert.equal(Object.values(subset).flatMap((p) => p.qas).length, 2);
  });

  it("summarises both scores and false reassurance", () => {
    const summary = summarize([
      { answerF1: 1, answerType: "extractive", evidenceF1: 1, labelled: true, kovrune: { scored: true, passed: true } },
      { answerF1: 0.2, answerType: "extractive", evidenceF1: 0, labelled: true, kovrune: { scored: true, passed: false } },
      { answerF1: 0.5, answerType: "abstractive", evidenceF1: 0.5, labelled: false, kovrune: { scored: false, passed: false } },
      { answerF1: 1, answerType: "none", evidenceF1: 1, labelled: false, kovrune: { scored: true, passed: true } },
    ]);
    assert.equal(summary.answerF1, 0.675);
    assert.equal(summary.evidenceF1, 0.625);
    assert.deepEqual(summary.answerF1ByType.extractive, { questions: 2, mean: 0.6 });
    assert.deepEqual([summary.kovrune.scored, summary.kovrune.passed, summary.kovrune.unscored], [3, 2, 1]);
    assert.deepEqual([summary.falseReassurance.labelled, summary.falseReassurance.wrong, summary.falseReassurance.rate], [2, 1, 0.5]);
    assert.deepEqual(summary.answerF1ByLabel, { labelled: { questions: 2, mean: 0.6 }, unlabelled: { questions: 2, mean: 0.75 } });
  });
});
