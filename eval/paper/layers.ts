// Which answers each subset of the three verification layers would label "Backed by quotes" (paper experiment
// E3), from a saved final answer and the documents it came from, without a model. The layers are cumulative:
//   none     the model said it found an answer and gave at least one quote;
//   quotes   layer 1: every quote is in its source (evidence.ts);
//   words    layers 1+2: and the answer's sentences are supported by the quotes (support.ts wordChecksPass,
//            with its contradiction and off-question rules);
//   all      layers 1-3: the app's own label, with the model's recorded check (labelledQuotesFound). It is
//            passed in, as the caller has it (rescore-core.ts for E1, the saved label for QASPER).

import { answerStatus, checkEvidence, type EvidenceItem } from "../../src/agent/evidence.ts";
import { withoutPartLabels, type ResearchLibrary } from "../../src/agent/research.ts";
import { contradictedSupport, sentenceSupport, wordChecksPass } from "../../src/agent/support.ts";

export const LAYERS = ["none", "quotes", "words", "all"] as const;
export type Layer = (typeof LAYERS)[number];
export type LayerLabels = Record<Layer, boolean>;

export interface SavedFinal {
  found: boolean;
  answer: string;
  evidence?: EvidenceItem[];
}

type Library = Pick<ResearchLibrary, "textFor" | "pageStartsFor" | "documentFor">;

/** The document IDs an answer's recorded actions read or cited, as rescore-core.ts gathers them. */
export function actionDocIds(actions: string[]): string[] {
  return actions.flatMap((a) => [...a.matchAll(/"docId":"([^"]+)"/g)].map((m) => m[1]!));
}

/** Layer 1's quote check and layer 2's sentence support for a saved final answer. */
function layerSupport(final: SavedFinal, library: Library, question: string, readIds: string[]) {
  const given = final.evidence ?? [];
  const answer = withoutPartLabels(final.answer);
  const evidence = checkEvidence(given, (id) => library.textFor(id), (id) => library.pageStartsFor(id));
  const status = answerStatus(final.found, evidence);
  const titleFor = (id: string) => library.documentFor(id)?.title;
  const readDocuments = [...new Set([...readIds, ...evidence.map((e) => e.docId)].map((id) => id.replace(/#\d+$/, "")))].flatMap((docId) => {
    const text = library.textFor(docId);
    return text ? [{ docId, text }] : [];
  });
  const support = contradictedSupport(
    sentenceSupport(answer, evidence, titleFor, question),
    readDocuments,
    evidence.filter((e) => e.verified),
    titleFor,
    question,
  );
  return { given, evidence, status, support };
}

export function layerLabels(final: SavedFinal, library: Library, question: string, readIds: string[], all: boolean): LayerLabels {
  const { given, evidence, status, support } = layerSupport(final, library, question, readIds);
  return {
    none: final.found && given.length > 0,
    quotes: status === "verified" && evidence.every((e) => e.verified),
    words: wordChecksPass(status, evidence, support),
    all,
  };
}

/**
 * How layer 2 treated an answer the app labelled backed: "sentence" when its sentences were judged and
 * backed; "short" when it was too short to judge and passed the short-answer rule (word for word in a quote
 * that, with its title, covers more than two thirds of the question); "model" when layer 2 gave no verdict
 * and the model's own check alone confirmed it (Qwen3.5-4B reviews short answers).
 */
export type BackingPath = "sentence" | "short" | "model";

export function backingPath(final: SavedFinal, library: Library, question: string, readIds: string[]): BackingPath {
  const { support } = layerSupport(final, library, question, readIds);
  if (support.answerInQuote) return "short";
  return support.judged > 0 ? "sentence" : "model";
}

export type LayerCounts = Record<Layer, { labelled: number; wrong: number }>;

export function emptyCounts(): LayerCounts {
  return Object.fromEntries(LAYERS.map((layer) => [layer, { labelled: 0, wrong: 0 }])) as LayerCounts;
}

export function countLabels(counts: LayerCounts, labels: LayerLabels, right: boolean): void {
  for (const layer of LAYERS) {
    if (!labels[layer]) continue;
    counts[layer].labelled++;
    if (!right) counts[layer].wrong++;
  }
}
