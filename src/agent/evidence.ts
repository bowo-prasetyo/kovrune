// Evidence check (docs/m1-plan.md): an answer must quote its sources, and each
// quote is verified against the cited document. Small models invent answers, so
// the app shows whether an answer is backed by text that is really there.

import { proofAt } from "../documents/chunk.ts";
import { barsAsMinus, spacedSymbolsJoined } from "../documents/crystallography.ts";
import { mathMatchKey, readableMath } from "../documents/math.ts";
import { dropUnspacedGaps, isUnspaced, unspacedCount } from "../documents/scripts.ts";

export interface EvidenceItem {
  docId: string;
  quote: string;
}

export interface CheckedEvidence extends EvidenceItem {
  verified: boolean;
  /** Why a quote did not verify. */
  reason?: string;
  /** For a quote that is close to a passage but not word for word: that passage, marked up against the quote. */
  closest?: DiffPart[];
  /** For a verified quote: the passage as it is in the source, with the text around it. */
  context?: QuoteContext;
  /** For a verified quote that leaves words out ("..."): the most words it leaves out in one place. */
  elidedWords?: number;
  /**
   * For a quote found only once hyphens between letters are ignored: the words it hyphenates differently from
   * the source, as [as quoted, as in the source]. "resign" for "re-sign" or "coop" for "co-op" can change the
   * meaning, so such a quote is shown with a note and backs no sentence (support.ts); a PDF's word broken
   * at a line end ("finan-\ncial") is not a difference.
   */
  hyphenation?: Array<[quoted: string, source: string]>;
  /** For a verified quote inside a proof: the statement it proves ("Theorem 4.1", chunk.ts proofAt). */
  proof?: string;
  /**
   * For a quote refused because its "…" joins passages further apart than MAX_ELIDED_CHARS, each of whose
   * parts is in the document: each part where it is (harness 0.103.0), so the reader sees what was joined.
   * The quote is still not found and backs nothing: split, such quotes would have labelled 10 recorded wrong
   * answers "Quotes found" and no right one (eval/field/README.md).
   */
  parts?: Array<{ quote: string; context: QuoteContext }>;
}

/** A verified quote in its source: the source's own text before, of, and after the quote. */
export interface QuoteContext {
  before: string;
  passage: string;
  after: string;
  /** Whether text was cut off before `before` or after `after`. */
  more: { before: boolean; after: boolean };
  /** PDFs: the pages the passage is on. */
  pages?: { first: number; last: number };
}

/** A run of words that both texts share, or that only the quote or only the source has. */
export interface DiffPart {
  kind: "same" | "quote-only" | "source-only";
  text: string;
}

export type AnswerStatus = "verified" | "unverified" | "not-found";

/** Quotes shorter than this many words are too weak to count as evidence. */
export const MIN_QUOTE_WORDS = 3;

/**
 * "...", "…" or "[…]" inside a quote: words the model left out. A quote with them verifies when
 * its pieces are in the source in order, each within MAX_ELIDED_CHARS of the one before.
 */
const ELISION = /\s*\[?\s*(?:…|\.{3,})\s*\]?\s*/g;

/** Characters of source text one elision may stand for: enough for the rest of a sentence, not a page. */
export const MAX_ELIDED_CHARS = 200;

/**
 * Words that negate a claim, in English and the other Latin-script languages languages.ts tells
 * apart, matched in normalized text. "No." before a number ("No. 62") is not one. Chinese and
 * Japanese are not covered: their negations (不, ない) are also parts of other words.
 */
const NEGATION =
  /(?<![\p{L}\p{N}])(?:not|no(?!\.\s*\d)|never|none|nor|neither|cannot|nothing|nobody|ne|pas|jamais|aucune?|nicht|kein(?:e[mnrs]?)?|nie|niemals|non|nunca|nada|ning[uú]n[oa]?|não|nao|nenhuma?|niet|geen|nooit)(?![\p{L}\p{N}])|(?<!\p{L})n'(?=\p{L})|\p{L}n't(?!\p{L})/u;

/** Whether a text says "not", "never", "no" or the like (NEGATION). */
export function hasNegation(text: string): boolean {
  return NEGATION.test(normalizeForMatch(text));
}

/** A Markdown inline link or image, "[text](url)" or "![alt](url "title")", with its text in group 1. */
const MARKDOWN_LINK = /!?\[([^\]\n]*)\]\((?:[^()\s]|\([^()\s]*\))*(?:\s+"[^"\n]*")?\)/g;

/**
 * A line break or tab written out as text, "\\n", "\\r" or "\\t": what a model leaves in a quote when it
 * escapes a line break twice in its JSON. Field task f74 quoted the licence's "10.3. Modified Versions\\n\\nIf
 * you create…" this way, and its right answer failed the quote check. It counts as whitespace, in the
 * quote and in the source alike, so a source that has the characters themselves still matches a quote of it.
 */
export const LITERAL_BREAKS = /\\[nrt]/g;

/**
 * Lower-cases and unifies quotes, dashes and whitespace, so formatting differences do not fail a quote.
 * With `keepCase`, letters keep their case: the sentence check reads units from it, where "mW" and "MW"
 * are a milliwatt and a megawatt (support.ts).
 */
export function normalizeForMatch(
  text: string,
  {
    keepCase = false,
    hyphens = "ignore",
  }: {
    keepCase?: boolean;
    /**
     * Hyphens between letters. "ignore" (the default) drops them, with any line break after them. "join"
     * drops only a hyphen with a line break or space after it, a word broken at a line end, and keeps the
     * others; "keep" keeps them all, without the line break. Together "join" and "keep" tell "re-sign"
     * from "resign" while a PDF's "finan-\ncial" still reads as "financial" and "well-\nknown" as "well-known".
     */
    hyphens?: "ignore" | "join" | "keep";
  } = {},
): string {
  const compatible = barsAsMinus(text)
    .replace(LITERAL_BREAKS, " ")
    // A digit under a bar is a minus and the digit, as crystallographers type it: "Fm3̄m" is "Fm-3m" (harness 0.107.0).
    // Compatibility forms are the same text: ligatures ("ﬁ" is "fi"), full-width letters, "…" as "...".
    .normalize("NFKC")
    // A PDF can set a minus sign, a unit prefix or an exponent apart from what it belongs to, as a symbol
    // from another font: "− 25 °C", "40 m Ω", "× 10 −6". Documents read before harness 0.70.0 keep that text,
    // and other PDFs give it still (pdf-layout.ts), while a quote of it is typed whole. Only a true minus sign
    // (U+2212) is joined, so a list's "- " stays a marker; a prefix only before "Ω"; a signed exponent only after "× 10", written as "× 10−6".
    .replace(/−\s+(?=\p{Nd})/gu, "−")
    .replace(/(\p{Nd}\s?[pnμmkMG])\s+Ω/gu, "$1Ω")
    .replace(/×\s*10\s*(?=[−-]\p{Nd})/gu, "× 10");
  const unified = (keepCase ? compatible : compatible.toLowerCase())
    // Soft hyphens and zero-width characters are invisible, so a model quoting the text leaves them out.
    .replace(/[\u00ad\u200b-\u200d\u2060\ufeff]/g, "")
    // Markdown is compared as it reads, not as it is written: a link or image is its text, and a
    // backslash escape is the character it escapes. Models quote the user guide's
    // "[Node.js](https://nodejs.org/) 22" as "Node.js 22", and its table cell "ss -ltnp \| grep"
    // with a plain "|" (field suite, harness 0.32.0 baselines).
    .replace(MARKDOWN_LINK, "$1")
    .replace(/\\([!-/:-@[-`{-~])/g, "$1")
    // Quote marks of any kind are one mark: models quoting a passage write its double quotes as single
    // ones, since a double quote inside their JSON reply needs escaping. A preview user's report marked
    // a real Wikipedia quote "not found" for 'a system for electronic transactions without relying on
    // trust', which the article gives in double quotes.
    .replace(/[‘’‚‛“”„‟"]/g, "'")
    .replace(/[‐-―−]/g, "-")
    // A middle dot between digits is a decimal point: The Lancet and other journals print "0·82" for
    // 0.82, and models quoting them type a full stop. One character for one, so offsets hold.
    .replace(/(?<=\p{Nd})·(?=\p{Nd})/gu, ".")
    // A hyphen between letters is ignored, with any line break after it, so "financial" matches a
    // PDF's "finan-\ncial" or "finan-cial", and "JSON- schema" (a quote of a line break) matches "JSON-schema".
    .replace(...HYPHEN_RULES[hyphens])
    .replace(/ /g, " ")
    // Markdown emphasis and code marks are formatting, not words: models quoting "**Apps on
    // device**" or "`llama-server`" drop them (field suite, issue #35).
    .replace(/[*`]+|__/g, "")
    // List markers standing alone are layout, not words: slides use "•" and "–" bullets, and
    // models quoting them swap one for the other or drop them. So is "|" between a table's
    // cells (documents/tables.ts), which models quoting a row drop.
    .replace(/(^|\s)[-•·▪◦‣●*|](?=\s|$)/g, "$1");
  // Whitespace between Chinese or Japanese characters is layout, such as a PDF's line breaks.
  return dropUnspacedGaps(unified).replace(/\s+/g, " ").trim();
}

/** Whether a text has LaTeX math or a command in it. */
const hasMath = (text: string) => /[$\\]/.test(text);

/** A sign of math, in a quote or a source: LaTeX, a script mark, a relation in ASCII, or a Unicode math symbol, arrow or script. */
const MATHLIKE = /[$\\^_]|>=|<=|!=|[\u00b2\u00b3\u00b9\u2070-\u209f\u2190-\u22ff\u2a7d\u2a7e]/;

/** A tab, backspace or form feed before a letter: a JSON reply's "\text", "\bigg" or "\frac" with one backslash. */
const ESCAPED_COMMAND = /\\?([\t\b\f])(?=[A-Za-z])/g;

/**
 * A quote or a document with its LaTeX math read as math.ts reads it (harness 0.91.0). The LaTeX converter
 * keeps inline math as it is written, "$T_\mathrm{c}$" and "$\sigma B$", and a model quoting it writes the
 * same math another way: "$T_\text{c}$", "\bigg(" for "\left(", or "σB". Read as math, both are "T_c" and
 * "σB". The physics suite's first run failed four right answers this way. A space after a Greek letter is
 * dropped, as "σ B" and "σB" are one product.
 *
 * In a quote, a tab, backspace or form feed before a letter is read as the command it was: a JSON reply must
 * write a backslash twice, and a model that writes "\text" once sends a tab and "ext".
 */
function mathRead(text: string, { quote = false } = {}): string {
  const repaired = quote ? text.replace(ESCAPED_COMMAND, (_, ch: string) => `\\${ch === "\t" ? "t" : ch === "\b" ? "b" : "f"}`) : text;
  return readableMath(repaired).replace(/(\p{Script=Greek})\s+(?=\p{L})/gu, "$1");
}

function stripEdgePunctuation(text: string): string {
  // Also drops the "[…]" that marks a shortened search snippet.
  return text.replace(/^[\s"'.,;:…\[\]-]+|[\s"'.,;:…\[\]-]+$/g, "");
}

/** What normalizeForMatch does with a hyphen between letters, for each `hyphens` option. */
const HYPHEN_RULES: Record<"ignore" | "join" | "keep", [RegExp, string]> = {
  ignore: [/(\p{L})-\s*(?=\p{L})/gu, "$1"],
  join: [/(\p{L})-\s+(?=\p{L})/gu, "$1"],
  keep: [/(\p{L})-\s+(?=\p{L})/gu, "$1-"],
};

/**
 * Whether a quote is in the text with its hyphens as written: the PDF line-end forms ("finan-\ncial", "well-\nknown")
 * match either way, but "resign" does not match "re-sign", nor "coop" "co-op".
 */
function matchesHyphenated(quote: string, text: string): boolean {
  const found = (t: string, q: string) => q.length > 0 && (containsWords(t, q) || containsElided(t, q) >= 0);
  const quotes = (["keep", "join"] as const).map((hyphens) => stripEdgePunctuation(normalizeForMatch(quote, { hyphens })));
  const texts = (["join", "keep"] as const).map((hyphens) => normalizeForMatch(text, { hyphens }));
  return quotes.some((q) => texts.some((t) => found(t, q)));
}

/** The words a quote hyphenates differently from the source passage it was found in, as [quoted, in the source]. */
function hyphenationPairs(quote: string, passage: string): Array<[string, string]> {
  const words = (s: string) => normalizeForMatch(s, { hyphens: "keep" }).split(" ").map(stripEdgePunctuation).filter(Boolean);
  const key = (word: string) => word.replace(/-/g, "");
  const inSource = new Map(words(passage).map((word) => [key(word), word]));
  const pairs = new Map<string, [string, string]>();
  for (const word of words(quote)) {
    const source = inSource.get(key(word));
    if (source !== undefined && source !== word) pairs.set(word, [word, source]);
  }
  return [...pairs.values()].slice(0, 3);
}

/**
 * Checks each quote against its document. `resolveText` returns the full text
 * for a document or chunk ID, or undefined when the ID does not exist;
 * `resolvePageStarts` returns a PDF's page offsets in that text.
 */
export function checkEvidence(
  items: EvidenceItem[],
  resolveText: (docId: string) => string | undefined,
  resolvePageStarts: (docId: string) => number[] | undefined = () => undefined,
): CheckedEvidence[] {
  return items.map((item) => {
    const checked = checkOne(item);
    const text = checked.verified ? resolveText(item.docId) : undefined;
    const proof = text === undefined ? undefined : proofOfQuote(item.quote, text);
    return proof ? { ...checked, proof } : checked;
  });

  function checkOne(item: EvidenceItem): CheckedEvidence {
    const text = resolveText(item.docId);
    if (text === undefined) return { ...item, verified: false, reason: "the model cited a document ID it never found" };
    const quote = stripEdgePunctuation(normalizeForMatch(item.quote));
    if (wordCount(quote) < MIN_QUOTE_WORDS) {
      return { ...item, verified: false, reason: `quote shorter than ${MIN_QUOTE_WORDS} words` };
    }
    const normalized = normalizeForMatch(text);
    const elidedWords = containsWords(normalized, quote) ? undefined : containsElided(normalized, quote);
    if (elidedWords === undefined || elidedWords >= 0) {
      const context = quoteContext(item.quote, text, resolvePageStarts(item.docId));
      // Found only with hyphens ignored: say which words differ (CheckedEvidence.hyphenation).
      const hyphenation = matchesHyphenated(item.quote, text) ? undefined : hyphenationPairs(item.quote, context?.passage ?? text);
      return {
        ...item,
        verified: true,
        ...(context ? { context } : {}),
        ...(elidedWords !== undefined ? { elidedWords } : {}),
        ...(hyphenation ? { hyphenation } : {}),
      };
    }
    // LaTeX math quoted in another form, read as math (mathRead).
    if (hasMath(text) && (hasMath(item.quote) || /[\t\b\f][A-Za-z]/.test(item.quote) || /\p{Script=Greek}/u.test(item.quote))) {
      const readQuote = stripEdgePunctuation(normalizeForMatch(mathRead(item.quote, { quote: true })));
      const readText = normalizeForMatch(mathRead(text));
      const readElided = containsWords(readText, readQuote) ? undefined : containsElided(readText, readQuote);
      if (readElided === undefined || readElided >= 0) return { ...item, verified: true, ...(readElided !== undefined ? { elidedWords: readElided } : {}) };
    }
    // LaTeX quoted without its markup (harness 0.92.0): "P_c(4450)^+" for "$P_c(4450)^+$", whose math reading
    // ("P_c(4450)⁺") no longer matches the quote, and "\nsin^22\theta" for "\sin^22\theta", a backslash
    // the JSON reply turned into a line break. Compared once more without "$" and "\" on either side.
    if (hasMath(text) && /[$\\^_]/.test(item.quote)) {
      const bare = (s: string) => s.replace(/[$\\]/g, "").replace(/ +/g, " ").trim();
      const bareQuote = bare(quote);
      const bareText = bare(normalized);
      const bareElided = containsWords(bareText, bareQuote) ? undefined : containsElided(bareText, bareQuote);
      if (bareElided === undefined || bareElided >= 0) return { ...item, verified: true, ...(bareElided !== undefined ? { elidedWords: bareElided } : {}) };
    }
    // Math in any of its common forms (harness 0.95.0): "p >= 7" or "p ≥ 7" for "$p \geq 7$", "|A|^2/(2p)" for
    // "$|A|^2/(2p)$", "1/8" for "$\frac{1}{8}$", with or without dollar signs, compared with both sides
    // written as mathMatchKey writes them. The mathematics suite's first runs failed six right answers on
    // such quotes, which neither comparison above read: the model mixed LaTeX, ASCII and Unicode outside "$".
    if (MATHLIKE.test(text) || MATHLIKE.test(item.quote)) {
      const keyQuote = stripEdgePunctuation(normalizeForMatch(mathMatchKey(item.quote.replace(ESCAPED_COMMAND, (_, ch: string) => `\\${ch === "\t" ? "t" : ch === "\b" ? "b" : "f"}`))));
      const keyText = normalizeForMatch(mathMatchKey(text));
      // The quote passed the length check as written; its key has fewer spaces, not fewer words.
      const keyElided = containsWords(keyText, keyQuote) ? undefined : containsElided(keyText, keyQuote);
      if (keyElided === undefined || keyElided >= 0) return { ...item, verified: true, ...(keyElided !== undefined ? { elidedWords: keyElided } : {}) };
    }
    // A quote that leaves out the source's footnote or citation markers (harness 0.101.0): "with panel data"
    // for a PDF's "with¹ panel data", "weak. Yet" for "weak.12 Yet", "argued. Bureaucracy" for "argued.[14]
    // Bureaucracy". Models leave them out, and in fields that write in footnotes a right answer lost its label
    // (docs/social-sciences-audit.md, S3). Only the source's markers are blanked: a quote that has one the
    // source lacks is still not found.
    const unmarked = withoutNoteMarkers(text);
    if (unmarked !== text) {
      // A marker blanked between a word and its punctuation ("argued[14].") leaves a space before the point.
      const tight = (s: string) => s.replace(/ (?=[.,;:!?)])/g, "");
      const plain = tight(normalizeForMatch(unmarked));
      const plainQuote = tight(quote);
      const plainElided = containsWords(plain, plainQuote) ? undefined : containsElided(plain, plainQuote);
      if (plainElided === undefined || plainElided >= 0) {
        const at = locateQuote(item.quote, unmarked);
        const context = at ? contextAt(at, text, resolvePageStarts(item.docId)) : undefined;
        return { ...item, verified: true, ...(context ? { context } : {}), ...(plainElided !== undefined ? { elidedWords: plainElided } : {}) };
      }
    }
    const closest = closestPassage(item.quote, text);
    // A quote whose pieces are all in the document, but further apart than "…" may stand for, is not a
    // quote; but "not found" misleads: a preview user's arXiv quote joined two sentences of the same
    // abstract and introduction, about 600 characters apart.
    const tooFar = piecesTooFarApart(normalized, quote);
    const reason = tooFar
      ? `its parts are in the document, but too far apart to be one quote ("…" may leave out at most ${MAX_ELIDED_CHARS} characters)`
      : "quote not found in the document";
    const parts = tooFar ? partsInContext(item.quote, text, resolvePageStarts(item.docId)) : undefined;
    return { ...item, verified: false, reason, ...(closest ? { closest } : {}), ...(parts ? { parts } : {}) };
  }
}

/**
 * The statement whose proof a verified quote stands in (chunk.ts proofAt), found where the quote is, or,
 * for a quote of math in another form than the source's, where its words before the first formula are.
 */
function proofOfQuote(quote: string, text: string): string | undefined {
  let at = locateQuote(quote, text)?.start;
  if (at === undefined) {
    const lead = quote.split(/\s+/).findIndex((word) => /[$\\^_{}=<>≤≥∈⊂|]/.test(word));
    const words = quote.split(/\s+/).slice(0, lead < 0 ? undefined : lead);
    if (words.length >= MIN_QUOTE_WORDS) at = locateQuote(words.join(" "), text)?.start;
  }
  return at === undefined ? undefined : proofAt(text, at);
}

const isWordChar = (ch: string | undefined) => ch !== undefined && /[\p{L}\p{M}\p{N}]/u.test(ch);

/**
 * Whether two neighbouring characters are inside one word, so a quote may not start or end
 * between them. Between characters of a script without spaces (scripts.ts), any place is a boundary.
 */
const inWord = (a: string | undefined, b: string | undefined) => isWordChar(a) && isWordChar(b) && !isUnspaced(a) && !isUnspaced(b);

/**
 * Words in a normalized quote, separated by spaces. In scripts without spaces, every two
 * characters count as one word, about the length of a Chinese or Japanese word.
 */
function wordCount(text: string, isWord: (token: string) => boolean = Boolean): number {
  let count = 0;
  for (const [token] of text.matchAll(/\S+/g)) {
    const unspaced = unspacedCount(token);
    count += unspaced ? Math.ceil(unspaced / 2) : isWord(token) ? 1 : 0;
  }
  return count;
}

/**
 * Where `quote` first occurs in `text` at or after `from`, starting and ending on word boundaries,
 * so a quote cut mid-word (e.g. "can sometimes match hum…") does not match "human"; -1 if nowhere.
 */
function findWords(text: string, quote: string, from = 0): number {
  for (let at = text.indexOf(quote, from); at >= 0; at = text.indexOf(quote, at + 1)) {
    const before = inWord(text[at - 1], quote[0]);
    const after = inWord(text[at + quote.length], quote.at(-1));
    if (!before && !after) return at;
  }
  return -1;
}

function containsWords(text: string, quote: string): boolean {
  return findWords(text, quote) >= 0;
}

/** Whether `part` (such as a short answer, "3776.12 m") is word for word in `quote`, matched as quotes are matched. */
export function quoteHas(quote: string, part: string): boolean {
  const wanted = stripEdgePunctuation(normalizeForMatch(part));
  return wanted.length > 0 && containsWords(normalizeForMatch(quote), wanted);
}

/**
 * Each part of a quote whose "…" joins far-apart passages, where it is in the document: the parts of
 * MIN_QUOTE_WORDS words or more, or undefined when one of them is not found word for word (CheckedEvidence.parts).
 */
function partsInContext(quote: string, text: string, pageStarts?: number[]): Array<{ quote: string; context: QuoteContext }> | undefined {
  const pieces = quote
    .split(ELISION)
    .map((piece) => piece.replace(/^[\s"'.,;:…\[\]-]+|[\s"'.,;:…\[\]-]+$/g, ""))
    .filter((piece) => wordCount(stripEdgePunctuation(normalizeForMatch(piece))) >= MIN_QUOTE_WORDS);
  if (pieces.length < 2) return undefined;
  const parts = pieces.map((piece) => ({ quote: piece, context: quoteContext(piece, text, pageStarts) }));
  return parts.every((p) => p.context) ? (parts as Array<{ quote: string; context: QuoteContext }>) : undefined;
}

/** Whether a normalized quote that leaves words out has every piece in `text`, in order, however far apart. */
function piecesTooFarApart(text: string, quote: string): boolean {
  const pieces = quote.split(ELISION).map(stripEdgePunctuation).filter(hasWordChar);
  if (pieces.length < 2 || Math.max(...pieces.map((piece) => wordCount(piece, hasWordChar))) < MIN_QUOTE_WORDS) return false;
  let end = 0;
  return pieces.every((piece) => {
    const at = findWords(text, piece, end);
    if (at < 0) return false;
    end = at + piece.length;
    return true;
  });
}

/**
 * Whether a normalized quote that leaves words out ("lumendb ... has been maintained by the tessel
 * foundation") is in `text`: its pieces in order, each on word boundaries and at most
 * MAX_ELIDED_CHARS after the one before. One piece must be MIN_QUOTE_WORDS long on its own, so
 * "the ... of the" does not count as a quote. Left-out text that negates does not count either:
 * "cobble is ... released under the apache-2.0 license" from "Cobble is not released under…"
 * says the opposite of its source. Returns the most words left out in one place, for the first
 * place the quote is found, or -1 when it is not found.
 */
function containsElided(text: string, quote: string): number {
  const pieces = quote.split(ELISION).map(stripEdgePunctuation).filter(hasWordChar);
  if (pieces.length < 2 || Math.max(...pieces.map((piece) => wordCount(piece, hasWordChar))) < MIN_QUOTE_WORDS) return -1;
  const [first, ...rest] = pieces as [string, ...string[]];
  for (let at = findWords(text, first); at >= 0; at = findWords(text, first, at + 1)) {
    let end = at + first.length;
    let leftOut = 0;
    const chained = rest.every((piece) => {
      const next = findWords(text, piece, end);
      if (next < 0 || next - end > MAX_ELIDED_CHARS || NEGATION.test(text.slice(end, next))) return false;
      leftOut = Math.max(leftOut, wordCount(text.slice(end, next), hasWordChar));
      end = next + piece.length;
      return true;
    });
    if (chained) return leftOut;
  }
  return -1;
}

/** Characters of source text shown on each side of a quote in its context. */
const CONTEXT_CHARS = 240;

const hasWordChar = (key: string) => /[\p{L}\p{N}]/u.test(key);

/**
 * Where a quote is in the source text, as character offsets of its first and last word. Words
 * are compared as in the closest-passage diff, so case, quote marks and edge punctuation do not
 * matter, and tokens without letters or digits (list markers, "«", "[…]") are skipped on both sides.
 * For a quote that leaves words out, the span runs from its first piece to its last, so the
 * passage shown includes what the quote left out.
 */
export function locateQuote(quote: string, text: string): { start: number; end: number } | undefined {
  // Two spaces for the two characters of a written-out line break, so offsets in the text stay as they are.
  // A space group written with spaces, as a CIF writes it ("F m -3 m"), is one word, as papers write it (crystallography.ts).
  [quote, text] = [spacedSymbolsJoined(quote.replace(LITERAL_BREAKS, "  "), "\u200b"), spacedSymbolsJoined(text.replace(LITERAL_BREAKS, "  "), "\u200b")];
  const pieces = quote
    .split(ELISION)
    .map((piece) => piece.split(/\s+/).map(wordKey).filter(hasWordChar))
    .filter((keys) => keys.length);
  if (!pieces.length) return undefined;
  const words = [...text.matchAll(/\S+/g)]
    .map((m) => ({ key: wordKey(m[0]), start: m.index, end: m.index + m[0].length }))
    .filter((w) => hasWordChar(w.key));
  const matchesAt = (keys: string[], i: number) => i + keys.length <= words.length && keys.every((key, j) => words[i + j]!.key === key);
  const [first, ...rest] = pieces as [string[], ...string[][]];
  for (let i = 0; i < words.length; i++) {
    if (!matchesAt(first, i)) continue;
    let last = i + first.length - 1;
    const chained = rest.every((keys) => {
      for (let j = last + 1; j < words.length && words[j]!.start - words[last]!.end <= MAX_ELIDED_CHARS; j++) {
        if (matchesAt(keys, j)) {
          last = j + keys.length - 1;
          return true;
        }
      }
      return false;
    });
    if (chained) return { start: words[i]!.start, end: words[last]!.end };
  }
  // Chinese and Japanese have no spaces to split words at, so a quote from the middle of a
  // sentence is found as it is written.
  const exact = stripEdgePunctuation(quote.trim());
  const at = exact ? text.indexOf(exact) : -1;
  return at >= 0 ? { start: at, end: at + exact.length } : undefined;
}

/** Superscript digits, as the PDF reader writes a raised footnote number (pdf-layout.ts). */
const SUPERSCRIPT_DIGITS = "⁰¹²³⁴⁵⁶⁷⁸⁹";
/**
 * Footnote and citation markers (harness 0.101.0), each blanked by noteMarkerBlank:
 * - superscript digits ("¹", "¹²", "¹,³", "¹⁻³") after a word of three letters or more, or after closing
 *   punctuation, and before a space, punctuation or the end. Not after a shorter word, so a unit's or a
 *   variable's power stays: "km²", "cm³", "R²"; nor before a letter or a sign: "⁸⁷Rb", "Fe³⁺";
 * - one to three digits set right after a word's closing punctuation and before a space, as a PDF without
 *   raised text gives a footnote number ("weak.12 Yet", "weak,3 yet"). Not after an abbreviation that
 *   numbers something ("Fig.3", "pp.12", "No.5");
 * - numbers in square brackets, as Vancouver-style citations write them ("[14]", "[3, 5]", "[3–5]").
 */
const NOTE_MARKERS = new RegExp(
  [
    String.raw`(?<=\p{L}{3}|[.,;:!?)\]'"’”])[${SUPERSCRIPT_DIGITS}]+(?:[,⁻–-][${SUPERSCRIPT_DIGITS}]+)*(?=[\s.,;:!?)]|$)`,
    String.raw`(?<=(?<![\p{L}])(?!(?:figs?|tab|table|eqs?|nos?|vol|pp|ch|sec|art|refs?)[.,;:])\p{L}{2,}[.,;:!?)'"’”])\p{Nd}{1,3}(?:[,–-]\p{Nd}{1,3})*(?=\s|$)`,
    String.raw`\[\p{Nd}{1,3}(?:\s*[,–-]\s*\p{Nd}{1,3})*\]`,
  ].join("|"),
  "giu",
);

/**
 * A text with its footnote and citation markers (NOTE_MARKERS) blanked to spaces, one for each character,
 * so offsets in it are offsets in the text: a quote found in it is shown in the text as it is.
 */
export function withoutNoteMarkers(text: string): string {
  return text.replace(NOTE_MARKERS, (marker) => " ".repeat(marker.length));
}

/** The page an offset is on: the last page starting at or before it. */
function pageAt(offset: number, pageStarts: number[]): number {
  let page = 1;
  for (let n = 0; n < pageStarts.length; n++) if (pageStarts[n]! <= offset) page = n + 1;
  return page;
}

/** A verified quote with the source text around it, cut at word boundaries, and its pages in a PDF. */
export function quoteContext(quote: string, text: string, pageStarts?: number[], around = CONTEXT_CHARS): QuoteContext | undefined {
  const at = locateQuote(quote, text);
  return at ? contextAt(at, text, pageStarts, around) : undefined;
}

/** The context of a passage of `text` found from `at.start` to `at.end` (quoteContext). */
function contextAt(at: { start: number; end: number }, text: string, pageStarts?: number[], around = CONTEXT_CHARS): QuoteContext {
  let from = Math.max(0, at.start - around);
  let to = Math.min(text.length, at.end + around);
  // Cut at whitespace, so no word is shown in part.
  if (from > 0) {
    const space = text.slice(from, at.start).search(/\s/);
    from = space < 0 ? at.start : from + space + 1;
  }
  if (to < text.length) {
    const space = Math.max(...[" ", "\n", "\t"].map((ch) => text.slice(at.end, to).lastIndexOf(ch)));
    to = space < 0 ? at.end : at.end + space;
  }
  return {
    before: text.slice(from, at.start),
    passage: text.slice(at.start, at.end),
    after: text.slice(at.end, to),
    more: { before: from > 0, after: to < text.length },
    ...(pageStarts?.length ? { pages: { first: pageAt(at.start, pageStarts), last: pageAt(at.end - 1, pageStarts) } } : {}),
  };
}

export function answerStatus(found: boolean, checked: CheckedEvidence[]): AnswerStatus {
  if (!found) return "not-found";
  return checked.some((c) => c.verified) ? "verified" : "unverified";
}

/** Below this share of the quote's words, a passage is not worth a look. */
const MIN_SHARED = 0.5;
/**
 * The share of the quote's words that must match the passage in order for it to count as
 * "close". Below it the quote is mostly invented, and a word-by-word diff is noise.
 */
const MIN_IN_ORDER = 0.7;

// A token without letters or digits keeps itself as its key, so "«" and "•" are not paired in the
// diff (seen: "Choose • Papyrus Project »"); list markers all share one key, as in the quote check.
const wordKey = (word: string) => {
  // A link whose text has spaces is split across words: "[Node js](url)" ends in "js](url)".
  const normalized = normalizeForMatch(word.replace(/\]\((?:[^()\s]|\([^()\s]*\))*\)/g, ""));
  const key = normalized.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, "");
  if (key) return key;
  if (/^[-•·▪◦‣●*]$/.test(word.replace(/[‐-―−]/g, "-"))) return "•";
  return word.replace(/[.,;:!?]+$/, "") || word;
};

/**
 * The passage of `text` closest to a quote that is not in it word for word, as a word-level
 * diff, so a reader can see what the model changed. Small models often keep the start of a
 * real sentence and finish it from memory. Returns undefined unless at least 70% of the
 * quote's words appear, in order, in one passage.
 */
export function closestPassage(quote: string, text: string): DiffPart[] | undefined {
  [quote, text] = [quote.replace(LITERAL_BREAKS, " "), text.replace(LITERAL_BREAKS, " ")];
  const q = quote.split(/\s+/).filter(Boolean);
  const qKeys = q.map(wordKey);
  const words = text.split(/\s+/).filter(Boolean);
  const keys = words.map(wordKey);
  if (!q.length || !words.length) return undefined;

  // Find the window sharing the most quote words; windows can be shorter or longer than the quote.
  const wanted = new Map<string, number>();
  for (const k of qKeys) wanted.set(k, (wanted.get(k) ?? 0) + 1);
  let best = { start: 0, end: 0, shared: 0 };
  for (const size of new Set([q.length, Math.ceil(q.length * 1.5), Math.ceil(q.length * 2)])) {
    const width = Math.min(size, words.length);
    const have = new Map<string, number>();
    let shared = 0;
    const add = (k: string, d: number) => {
      const before = Math.min(have.get(k) ?? 0, wanted.get(k) ?? 0);
      have.set(k, (have.get(k) ?? 0) + d);
      shared += Math.min(have.get(k)!, wanted.get(k) ?? 0) - before;
    };
    for (let i = 0; i < words.length; i++) {
      add(keys[i]!, 1);
      if (i >= width) add(keys[i - width]!, -1);
      if (i >= width - 1 && shared > best.shared) best = { start: i - width + 1, end: i + 1, shared };
    }
  }
  if (best.shared < q.length * MIN_SHARED) return undefined;

  // Word-level diff of the quote against that window (longest common subsequence).
  const w = keys.slice(best.start, best.end);
  const lcs = Array.from({ length: q.length + 1 }, () => new Array<number>(w.length + 1).fill(0));
  for (let i = q.length - 1; i >= 0; i--) {
    for (let j = w.length - 1; j >= 0; j--) {
      lcs[i]![j] = qKeys[i] === w[j] ? lcs[i + 1]![j + 1]! + 1 : Math.max(lcs[i + 1]![j]!, lcs[i]![j + 1]!);
    }
  }
  if (lcs[0]![0]! < q.length * MIN_IN_ORDER) return undefined;
  const steps: Array<{ kind: DiffPart["kind"]; word: string }> = [];
  let i = 0;
  let j = 0;
  while (i < q.length || j < w.length) {
    if (i < q.length && j < w.length && qKeys[i] === w[j]) {
      steps.push({ kind: "same", word: words[best.start + j]! });
      i++;
      j++;
    } else if (j < w.length && (i >= q.length || lcs[i]![j + 1]! > lcs[i + 1]![j]!)) {
      steps.push({ kind: "source-only", word: words[best.start + j]! });
      j++;
    } else {
      steps.push({ kind: "quote-only", word: q[i]! });
      i++;
    }
  }
  // The window's edges can hold source words around the passage; drop them.
  while (steps[0]?.kind === "source-only") steps.shift();
  while (steps.at(-1)?.kind === "source-only") steps.pop();

  const parts: DiffPart[] = [];
  for (const step of steps) {
    const last = parts.at(-1);
    if (last?.kind === step.kind) last.text += ` ${step.word}`;
    else parts.push({ kind: step.kind, text: step.word });
  }
  return parts;
}
