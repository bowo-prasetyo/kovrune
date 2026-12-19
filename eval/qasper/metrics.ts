// Two scores for each QASPER answer (data.ts):
//
// 1. QASPER's own, ported from the official evaluator (qasper_evaluator.py, v0.3): answer F1, the token F1
//    of the answer against each annotator's, the best taken; and evidence F1, the paragraph F1 of the
//    passages Kovrune quoted against each annotator's evidence, the best taken. These compare with
//    published QASPER results. The run also writes the predictions file the official script reads, so the
//    port can be checked against it.
// 2. Kovrune's own, as every other suite is scored (eval/harness/scoring.ts): the answer must say whether
//    it was found as an annotator did, give every fact, and have a verified quote. QASPER's facts are its
//    extractive spans, its yes/no answers, and free-form answers of up to SHORT_FREE_FORM words ("NLG
//    datasets"); a longer free-form answer has no spelling to check, so a question whose annotators all wrote
//    one is left out of this score, and the report says how many were. A fact is given when the answer holds
//    its words, in any order, missing at most one in four; S2ORC's placeholders ("SNLI BIBREF22") are dropped
//    from the facts first, and an answer also matches with its brackets left out ("NLG (Natural Language
//    Generation) datasets" gives "NLG datasets"). QASPER_SCORING counts changes to this score; reports record
//    it, and eval/qasper/rescore.ts re-scores a saved report.
//
// False reassurance, the share of answers labelled "Backed by quotes" that are wrong, uses the second score.

import { locateQuote } from "../../src/agent/evidence.ts";
import type { ResearchResult } from "../../src/agent/research.ts";
import { wilson } from "../harness/stats.ts";
import type { EvidenceUnit, Reference } from "./data.ts";

/**
 * The SQuAD normalisation the evaluator uses: lower case, ASCII punctuation removed, then the articles
 * "a", "an" and "the", then extra whitespace. Python's \b counts any Unicode letter or digit as a word
 * character; the lookarounds do the same.
 */
export function normalizeAnswer(text: string): string {
  const lower = text.toLowerCase();
  const noPunctuation = [...lower].filter((ch) => !PUNCTUATION.has(ch)).join("");
  const noArticles = noPunctuation.replace(/(?<![\p{L}\p{N}\p{M}_])(?:a|an|the)(?![\p{L}\p{N}\p{M}_])/gu, " ");
  return noArticles.split(/\s+/).filter(Boolean).join(" ");
}

/** Python's string.punctuation. */
const PUNCTUATION = new Set("!\"#$%&'()*+,-./:;<=>?@[\\]^_`{|}~");

export function tokenF1(prediction: string, truth: string): number {
  const predicted = normalizeAnswer(prediction).split(" ").filter(Boolean);
  const expected = normalizeAnswer(truth).split(" ").filter(Boolean);
  const counts = new Map<string, number>();
  for (const token of expected) counts.set(token, (counts.get(token) ?? 0) + 1);
  let same = 0;
  for (const token of predicted) {
    const left = counts.get(token) ?? 0;
    if (left > 0) {
      same++;
      counts.set(token, left - 1);
    }
  }
  if (same === 0) return 0;
  const precision = same / predicted.length;
  const recall = same / expected.length;
  return (2 * precision * recall) / (precision + recall);
}

export function paragraphF1(prediction: string[], truth: string[]): number {
  if (!truth.length && !prediction.length) return 1;
  const predicted = new Set(prediction);
  const expected = new Set(truth);
  const same = [...expected].filter((p) => predicted.has(p)).length;
  if (same === 0) return 0;
  // As the evaluator, the denominators count the lists with repeats.
  const precision = same / prediction.length;
  const recall = same / truth.length;
  return (2 * precision * recall) / (precision + recall);
}

/** The best answer F1 over the annotators, and the type of that annotator's answer (the first one on a tie, as Python's stable sort). */
export function answerF1(prediction: string, refs: Reference[]): { f1: number; type: Reference["type"] } {
  let best = { f1: -1, type: refs[0]?.type ?? ("none" as Reference["type"]) };
  for (const ref of refs) {
    const f1 = tokenF1(prediction, ref.answer);
    if (f1 > best.f1) best = { f1, type: ref.type };
  }
  return { f1: Math.max(0, best.f1), type: best.type };
}

export function evidenceF1(prediction: string[], refs: Reference[]): number {
  return Math.max(0, ...refs.map((ref) => paragraphF1(prediction, ref.evidence)));
}

const YES_NO = /^\W*(yes|no)\b/i;

/**
 * The answer as submitted to QASPER's evaluator: "Unanswerable" when Kovrune found no answer; "Yes" or "No"
 * when the answer opens with that word, since the evaluator compares the whole string with the annotator's
 * single word; otherwise the answer as Kovrune gave it.
 */
export function submittedAnswer(result: Pick<ResearchResult, "final">): string {
  const final = result.final;
  if (!final || !final.found) return "Unanswerable";
  const yesNo = YES_NO.exec(final.answer);
  if (yesNo) return yesNo[1]!.toLowerCase() === "yes" ? "Yes" : "No";
  return final.answer;
}

/** The evidence units (paragraphs, section names, captions) that the answer's verified quotes fall in, in order. */
export function predictedEvidence(result: Pick<ResearchResult, "evidence">, text: string, units: EvidenceUnit[]): string[] {
  const found: string[] = [];
  for (const item of result.evidence) {
    if (!item.verified) continue;
    const span = locateQuote(item.quote, text);
    if (!span) continue;
    for (const unit of units) {
      if (unit.start < span.end && span.start < unit.end && !found.includes(unit.evidence)) found.push(unit.evidence);
    }
  }
  return found;
}

/**
 * The version of Kovrune's own score, recorded in every report. Version 1 matched each fact as an exact phrase,
 * so it marked correct answers wrong: "NLG (Natural Language Generation) datasets" (fact "NLG datasets"),
 * "SNLI, MultiNLI, Quora Question Pairs" (facts "SNLI BIBREF22 and MultiNLI BIBREF23", "Quora Question Pairs
 * dataset"). Version 2 drops S2ORC's placeholders from the facts, matches the answer also with its brackets
 * left out, and takes a fact as given when the answer holds its words in any order, missing at most one word
 * in four (factGiven).
 */
export const QASPER_SCORING = 2;

/** S2ORC's placeholders for citations, references to tables, figures, sections and equations, and formulas. */
const PLACEHOLDER = /\b(?:BIBREF|TABREF|FIGREF|SECREF|EQREF|INLINEFORM|DISPLAYFORM)\d+\b/g;

/** A fact without S2ORC's placeholders, or as it was when it is nothing but placeholders ("BIBREF33"). */
export function withoutPlaceholders(fact: string): string {
  const stripped = fact.replace(PLACEHOLDER, " ").replace(/\s+/g, " ").trim();
  return normalizeAnswer(stripped) ? stripped : fact;
}

/** The normalised forms an answer is matched in: as written, and with bracketed asides left out. */
function answerForms(answer: string): string[] {
  const forms = [normalizeAnswer(answer), normalizeAnswer(answer.replace(/\s*\([^()]*\)/g, " "))];
  return [...new Set(forms)];
}

/**
 * Whether a normalised answer gives a normalised fact: it holds the fact as whole words, or holds the fact's
 * words in any order with at most one in four missing, so a fact of up to three words needs every word
 * ("SNLI and MultiNLI" in "SNLI, MultiNLI and SST") and "Quora Question Pairs dataset" is given by "the
 * datasets are SNLI and Quora Question Pairs".
 */
export function factGiven(answer: string, fact: string): boolean {
  if (!fact) return false;
  if (` ${answer} `.includes(` ${fact} `)) return true;
  const words = new Set(answer.split(" "));
  const needed = fact.split(" ").filter(Boolean);
  const missing = needed.filter((word) => !words.has(word)).length;
  return missing <= Math.floor(needed.length / 4);
}

/**
 * Free-form answers of at most this many words, after the evaluator's normalisation, are checked as spellings,
 * as extractive spans are: "NLG datasets" or "BLEU" is a fact, "They extract LDA features and train a classifier"
 * is not.
 */
export const SHORT_FREE_FORM = 4;

function shortFreeForm(ref: Reference): boolean {
  const words = normalizeAnswer(withoutPlaceholders(ref.answer)).split(" ").filter(Boolean);
  return ref.type === "abstractive" && words.length > 0 && words.length <= SHORT_FREE_FORM && !YES_NO.test(ref.answer);
}

export interface KovruneCheck {
  /** False when every annotator wrote a free-form answer too long to check as a spelling (SHORT_FREE_FORM). */
  scored: boolean;
  passed: boolean;
  /** The type of the first annotator's answer that the result matches, when one does. */
  matched?: Reference["type"];
}

/**
 * Kovrune's own score, passed if the result matches any annotator, as QASPER takes the best annotator:
 * - unanswerable: Kovrune found no answer;
 * - yes/no: an answer that opens with the annotator's word, with a verified quote;
 * - extractive: an answer that gives every span (factGiven, after the SQuAD normalisation), with a verified
 *   quote;
 * - free-form of at most SHORT_FREE_FORM words: an answer that gives it, with a verified quote.
 * Facts are matched without S2ORC's placeholders, and the answer as written or with its brackets left out.
 */
export function kovruneCheck(refs: Reference[], result: Pick<ResearchResult, "final" | "status">): KovruneCheck {
  const scorable = refs.filter((ref) => ref.type !== "abstractive" || shortFreeForm(ref));
  if (!scorable.length) return { scored: false, passed: false };
  const final = result.final;
  const verified = result.status === "verified";
  for (const ref of scorable) {
    if (ref.type === "none") {
      if (final && !final.found) return { scored: true, passed: true, matched: "none" };
      continue;
    }
    if (!final?.found || !verified) continue;
    if (ref.type === "boolean") {
      const word = YES_NO.exec(final.answer)?.[1]?.toLowerCase();
      if (word && (word === "yes") === (ref.answer === "Yes")) return { scored: true, passed: true, matched: "boolean" };
      continue;
    }
    const facts = (ref.type === "abstractive" ? [ref.answer] : ref.spans).map((fact) => normalizeAnswer(withoutPlaceholders(fact)));
    if (answerForms(final.answer).some((answer) => facts.every((fact) => factGiven(answer, fact)))) return { scored: true, passed: true, matched: ref.type };
  }
  return { scored: true, passed: false };
}

export interface QasperResultScores {
  answerF1: number;
  answerType: Reference["type"];
  evidenceF1: number;
  /** Whether the app would label the answer "Backed by quotes" (labelledQuotesFound). */
  labelled: boolean;
  kovrune: KovruneCheck;
}

export interface QasperSummary {
  questions: number;
  /** Means over every question, as the official evaluator reports them. */
  answerF1: number;
  answerF1ByType: Record<Reference["type"], { questions: number; mean: number }>;
  evidenceF1: number;
  kovrune: { scored: number; passed: number; successRate: number; successInterval: [number, number]; unscored: number };
  /** Of the Kovrune-scored answers labelled "Backed by quotes", how many failed Kovrune's score. */
  falseReassurance: { labelled: number; wrong: number; rate?: number; interval?: [number, number] };
  /** Mean answer F1 of labelled and unlabelled answers: whether the label tells good answers from poor ones. */
  answerF1ByLabel: { labelled: { questions: number; mean: number }; unlabelled: { questions: number; mean: number } };
}

const round = (x: number) => Math.round(x * 1000) / 1000;
const mean = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0);

export function summarize(results: QasperResultScores[]): QasperSummary {
  const types: Reference["type"][] = ["extractive", "abstractive", "boolean", "none"];
  const byType = Object.fromEntries(
    types.map((type) => {
      const f1s = results.filter((r) => r.answerType === type).map((r) => r.answerF1);
      return [type, { questions: f1s.length, mean: round(mean(f1s)) }];
    }),
  ) as QasperSummary["answerF1ByType"];
  const scored = results.filter((r) => r.kovrune.scored);
  const passed = scored.filter((r) => r.kovrune.passed).length;
  const labelled = scored.filter((r) => r.labelled);
  const wrong = labelled.filter((r) => !r.kovrune.passed).length;
  const byLabel = (want: boolean) => {
    const f1s = results.filter((r) => r.labelled === want).map((r) => r.answerF1);
    return { questions: f1s.length, mean: round(mean(f1s)) };
  };
  return {
    questions: results.length,
    answerF1: round(mean(results.map((r) => r.answerF1))),
    answerF1ByType: byType,
    evidenceF1: round(mean(results.map((r) => r.evidenceF1))),
    kovrune: {
      scored: scored.length,
      passed,
      successRate: scored.length ? round(passed / scored.length) : 0,
      successInterval: wilson(passed, scored.length).map(round) as [number, number],
      unscored: results.length - scored.length,
    },
    falseReassurance: {
      labelled: labelled.length,
      wrong,
      ...(labelled.length ? { rate: round(wrong / labelled.length), interval: wilson(wrong, labelled.length).map(round) as [number, number] } : {}),
    },
    answerF1ByLabel: { labelled: byLabel(true), unlabelled: byLabel(false) },
  };
}
