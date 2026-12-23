// The cheap checks the paper tried for wrong answers that pass every check (paper Section 6, Appendix B).
// Each one withholds the "Backed by quotes" label from an answer it flags. None is used by the app: on the
// recorded runs none removes much false reassurance on QASPER without costing right answers elsewhere.
// They were written on the 50 QASPER dev questions and Kovrune's own suites (R and S before any result was
// seen; S2 and the question-type rule after reading the dev answers), and are kept here unchanged so the
// paper's figures can be rebuilt. fixes.ts applies them to the main runs.

const STOP = new Set(
  (
    "a an the of in on at to for from by with and or but as is are was were be been being this that these those it its they their them he she we our you your which what who whom whose how why when where whether do does did done has have had not no nor so such than then there here into over under about between also only both each other some any all more most many much very can could may might will would should shall must used use uses using paper study authors author work approach method model models proposed propose specifically including include includes included such based via e.g. i.e. etc one two three four five six seven eight nine ten several various different"
  ).split(" "),
);
/** QASPER's markers for citations, tables, figures, sections and formulas. */
const PLACEHOLDER = /\b(?:BIBREF|TABREF|FIGREF|SECREF|EQREF|INLINEFORM|DISPLAYFORM)\d+\b/g;
const stem = (w: string) => w.toLowerCase().replace(/[’']s$/, "").replace(/(ies)$/, "y").replace(/(es|s)$/, "");
const words = (t: string) =>
  t.replace(PLACEHOLDER, " ").split(/[^\p{L}\p{N}\-.%°]+/u).map((w) => w.replace(/^[.\-]+|[.\-]+$/g, "")).filter(Boolean);

/** An answer that opens with yes or no: none of the lexical checks flags one. */
export const yesNo = (answer: string) => /^\W*(yes|no)\b/i.test(answer);

/** Check R: at most one content word of the answer is not in the question. */
export function restates(question: string, answer: string): boolean {
  const q = new Set(words(question).map(stem));
  const novel = words(answer).filter((w) => !STOP.has(w.toLowerCase()) && !q.has(stem(w)));
  return new Set(novel.map(stem)).size <= 1;
}

/** Check S: no specific term the question lacks (a digit, a capital past the first letter, or a capitalised word inside a sentence). */
export function nothingSpecific(question: string, answer: string): boolean {
  const q = new Set(words(question).map(stem));
  const ws = words(answer);
  return !ws.some(
    (w, i) => !q.has(stem(w)) && (/\p{N}/u.test(w) || /\p{Lu}/u.test(w.slice(1)) || (i > 0 && /^\p{Lu}/u.test(w) && !/[.!?]$/.test(ws[i - 1]!))),
  );
}

const COMMON_START = new Set(
  "the a an it they he she we you there this that these those in on at for from by with wait use using yes no local about at least more less only both all each".split(" "),
);
/** Check S2: S, only for which/what questions and answers with Latin letters; a capitalised first word that is not a common one counts as specific. */
export function nothingSpecificWhichWhat(question: string, answer: string): boolean {
  if (!/^\s*(which|what)\b/i.test(question) || !/\p{Script=Latin}/u.test(answer)) return false;
  const first = words(answer)[0] ?? "";
  if (/^\p{Lu}/u.test(first) && !COMMON_START.has(first.toLowerCase()) && !words(question).map(stem).includes(stem(first))) return false;
  return nothingSpecific(question, answer);
}

// The question-type rule keeps its own tokenising (brackets and underscores stay in a word) and stemming.
const AUX = new Set("do does did is are was were has have had can could will would should may might must".split(" "));
const CUT = new Set("of for in on from to with by that which used".split(" "));
const TYPE_START = new Set("the a an it its they their there this that these those he she we our you in on at for from by with each both all some several many most".split(" "));
const typeStem = (w: string) => w.toLowerCase().replace(/(ies)$/, "y").replace(/(es|s)$/, "");
const typeWords = (t: string) =>
  t.replace(PLACEHOLDER, " ").split(/[^\p{L}\p{N}\-.%°()_]+/u).map((w) => w.replace(/^[.\-()]+|[.\-()]+$/g, "")).filter(Boolean);

/** The noun a which/what question asks for: "What levels of document preprocessing are looked at?" gives "levels". */
export function headNoun(question: string): string | undefined {
  const ws = typeWords(question.toLowerCase());
  if (ws[0] !== "which" && ws[0] !== "what") return undefined;
  let np = ws.slice(1);
  if (["kind", "type", "sort", "kinds", "types"].includes(np[0] ?? "") && np[1] === "of") np = np.slice(2);
  const end = np.findIndex((w) => AUX.has(w) || CUT.has(w));
  np = end < 0 ? np : np.slice(0, end);
  return np.length ? np[np.length - 1] : undefined;
}

/** A name, identifier or number the question lacks. */
function namesSomething(answer: string, question: string): boolean {
  const q = new Set(typeWords(question).map(typeStem));
  return typeWords(answer).some((w, i) => {
    if (q.has(typeStem(w))) return false;
    if (/\p{N}/u.test(w) || /\p{Lu}/u.test(w.slice(1)) || /[()_]/.test(w)) return true;
    if (!/^\p{Lu}/u.test(w)) return false;
    return i === 0 ? !TYPE_START.has(w.toLowerCase()) : true;
  });
}

/** The question-type rule: a which/what X question answered by repeating X without naming any instance of it. */
export function echoesWithoutNaming(question: string, answer: string): boolean {
  if (/\bor\b/i.test(question) || !/\p{Script=Latin}/u.test(answer)) return false;
  const head = headNoun(question);
  if (!head) return false;
  return typeWords(answer).some((w) => typeStem(w) === typeStem(head)) && !namesSomething(answer, question);
}

/** The checks as the paper names them, each true when it would withhold the label. */
export const FIX_CHECKS: Record<string, (question: string, answer: string) => boolean> = {
  "R: adds at most one word": (q, a) => !yesNo(a) && restates(q, a),
  "S: no new name or number": (q, a) => !yesNo(a) && nothingSpecific(q, a),
  "S2: S, which/what only": (q, a) => !yesNo(a) && nothingSpecificWhichWhat(q, a),
  "Question type": (q, a) => echoesWithoutNaming(q, a),
};
