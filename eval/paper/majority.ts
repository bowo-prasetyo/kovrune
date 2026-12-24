// Majority-vote variants of Kovrune's QASPER score (answer to a reader's review, point A). The score used in
// the paper (kovruneCheck, eval/qasper/metrics.ts) passes an answer that matches any one annotator, as
// QASPER's evaluator takes the best annotator; the AI judge's labels judge against the majority. These apply the
// same per-annotator match, but ask for a majority of the annotators whose answers can be checked:
// - "majority": at least half of them, so an even split passes (the AI judge's rule);
// - "strict": more than half, so an even split fails.
// Annotators who wrote only a free-form answer too long to check (SHORT_FREE_FORM) are left out of the count,
// as the score leaves them out. No model.

import type { Reference } from "../qasper/data.ts";
import { kovruneCheck, type KovruneCheck } from "../qasper/metrics.ts";

export type AnnotatorRule = "any" | "majority" | "strict";

type Result = Parameters<typeof kovruneCheck>[1];

/** Kovrune's score under one rule for combining annotators. "any" is kovruneCheck itself. */
export function combinedCheck(refs: Reference[], result: Result, rule: AnnotatorRule): KovruneCheck {
  if (rule === "any") return kovruneCheck(refs, result);
  const perAnnotator = refs.map((ref) => kovruneCheck([ref], result)).filter((check) => check.scored);
  if (!perAnnotator.length) return { scored: false, passed: false };
  const matches = perAnnotator.filter((check) => check.passed).length;
  const passed = rule === "majority" ? 2 * matches >= perAnnotator.length : 2 * matches > perAnnotator.length;
  return { scored: true, passed, ...(passed ? { matched: perAnnotator.find((check) => check.passed)!.matched } : {}) };
}

export interface RuleSummary {
  scored: number;
  right: number;
  labelled: number;
  wrongLabelled: number;
  /** Right answers that are labelled backed. */
  rightLabelled: number;
}

/** Success, false reassurance and coverage counts over a run's answers, under one rule. */
export function ruleSummary(
  answers: Array<{ refs: Reference[]; result: Result; labelled: boolean }>,
  rule: AnnotatorRule,
): RuleSummary {
  const out: RuleSummary = { scored: 0, right: 0, labelled: 0, wrongLabelled: 0, rightLabelled: 0 };
  for (const { refs, result, labelled } of answers) {
    const check = combinedCheck(refs, result, rule);
    if (!check.scored) continue;
    out.scored++;
    if (check.passed) out.right++;
    if (labelled) {
      out.labelled++;
      if (check.passed) out.rightLabelled++;
      else out.wrongLabelled++;
    }
  }
  return out;
}
