// Sentence support (issue #31): the evidence check proves a quote is in its source, not
// that it backs the answer. Small models add claims from memory next to real quotes, so
// each answer sentence is compared with the verified quotes, and sentences that share
// few words with them are marked. This is a word-overlap heuristic, not a proof.

import { words } from "../documents/scripts.ts";
import { chemistryBacked, chemistryBacking } from "./chemistry.ts";
import { propertiesBacked, propertyBacking } from "./properties.ts";
import { formulaOffQuestion, mathBacked, mathBacking, proofOffQuestion } from "./mathematics.ts";
import { DOWN, interviewerQuote, restatesComparison, socialBacked, socialBacking, UP } from "./socialscience.ts";
import { readableMath } from "../documents/math.ts";
import { stem } from "../tools/search.ts";
import { hasNegation, LITERAL_BREAKS, normalizeForMatch, quoteHas, type AnswerStatus, type CheckedEvidence } from "./evidence.ts";
import type { Completeness } from "./completeness.ts";
import type { CrossCheck } from "./crosscheck.ts";
import type { ReviewVerdict } from "./review.ts";

export interface AnswerSentence {
  /** The sentence as written, with the whitespace after it, so the sentences join back into the answer. */
  text: string;
  /** Whether a verified quote backs the sentence; undefined for fragments too short to judge, such as "Steps:". */
  backed?: boolean;
  /**
   * Claim-by-claim provenance: verified quotes that lexically match each clause, one source at a time.
   * This is an inspection aid, not a semantic proof; the normal sentence checks still determine backed.
   */
  claims?: Array<{ text: string; evidence: Array<{ docId: string; quote: string }> }>;
  /**
   * For a sentence no quote backs: a passage of a document the model read that would back it, had it been
   * quoted (inSourceSupport). The sentence is still not backed, and is labelled as before; the passage only
   * tells the reader where to check it, instead of "it may come from the model's memory".
   */
  inSource?: { docId: string; title?: string; passage: string };
  /**
   * For a sentence no quote backs and that is not nearly word for word in a source (inSource): the passages of
   * the documents the model read that share the most of its words, to check it against (closestPassages,
   * harness 0.102.0). Only a pointer: the sentence is still not backed, and a passage may say otherwise.
   */
  closest?: Array<{ docId: string; title?: string; passage: string }>;
}

export interface SentenceSupport {
  sentences: AnswerSentence[];
  /** Sentences long enough to judge. */
  judged: number;
  backed: number;
  /**
   * True for an answer too short to judge that is backed another way: it is word for word in a
   * verified quote, and that quote, with its document's title, shares most of the question's words.
   */
  answerInQuote?: boolean;
  /**
   * A sentence of a document the model read that answers the question and denies what the answer says
   * (contradictedSupport, harness 0.76.0). Absent when there is none, which is the usual case.
   */
  contradicted?: { docId: string; title?: string; passage: string };
  /**
   * A formula the question names that neither the answer nor any verified quote has (mathematics.ts
   * formulaOffQuestion, harness 0.96.0): the answer may be about another formula than the one asked about.
   * Absent when the question names none, or each is there.
   */
  offQuestion?: string;
  /**
   * When the question asks about the proof of a statement and every verified quote stands inside the
   * proof of another (mathematics.ts proofOffQuestion, harness 0.100.0): the two statements. Absent otherwise.
   */
  otherProof?: { asked: string; quoted: string };
  /**
   * The model's own check (review.ts), asked of answers the word checks would label "Quotes found"
   * and of answers too short for them to judge (reviewAsked): whether the quoted passages state what
   * the answer says. "unclear" when the check gave no readable reply; absent when not asked.
   */
  review?: ReviewVerdict;
  /**
   * The cross-check (crosscheck.ts), asked when the review says yes, for models it is measured for: the
   * answer the model read in the passages without seeing this one, and whether this one agrees with it.
   * Absent when not asked.
   */
  crossCheck?: CrossCheck;
  /**
   * The completeness check (completeness.ts), asked when the other checks confirm the answer, for models
   * it is measured for: the parts the question asks for, and whether the answer gives each. Absent when
   * not asked.
   */
  completeness?: Completeness;
  /**
   * For the models whose answers the completeness check is asked about (completeness.ts
   * checksCompleteness), when the question asks for more than one thing (asksSeveralParts, harness
   * 0.128.0): such an answer is not labelled "Quotes found", as these models' checks pass answers that
   * give one part, or one part wrongly. Absent otherwise.
   */
  severalParts?: true;
}

/** Sentences with fewer content words than this are not judged. */
const MIN_JUDGED_WORDS = 3;
/** The share of a sentence's content words that must appear in the verified quotes for it to count as backed. */
export const MIN_BACKED_SHARE = 0.5;
/**
 * For an answer too short to judge, found in a quote: the share of the question's content words
 * that quote and its title must exceed. A bare answer ("2013年") makes no claim of its own, so
 * the question supplies the claim and the quote must cover it nearly all. In the 12 recorded
 * reports from harness 0.6.0 to 0.21.0, this labels 59 of the 162 right short answers and none
 * of the 74 wrong ones; at one half, 19 of the 143 answers it labelled were wrong. The nearest
 * miss: "Cobble", from a quote naming Harrow Labs, for "Who is the CEO of Harrow Labs?", covers
 * exactly two thirds.
 */
export const SHORT_ANSWER_QUESTION_SHARE = 2 / 3;
/**
 * The most words a quote may leave out in one place ("...") and still back a sentence. Leaving out an
 * aside ("Cobble, which ... never loses data") keeps the claim; leaving out more can join a subject to
 * another claim: "Cobble is released under ... the Apache-2.0 license" verifies against "Cobble is
 * released under the Business Source License 1.1, and each release converts to the Apache-2.0
 * license" (docs/ai-ml-audit.md, N3). Such a quote is still found and shown with the words it leaves
 * out, but backs no sentence.
 */
export const MAX_BACKING_ELIDED_WORDS = 5;

// Wider than the search's stop words: pronouns and auxiliaries say nothing about whether a quote backs a claim.
const STOP_WORDS = new Set(
  (
    "a about after all also an and any are as at be been before being but by can could did do does each for from had has have he her " +
    "here him his how i if in into is it its may me might more most must my no not of on one only or other our out over own she " +
    "should so some such than that the their them then there these they this those through to too under up us very was we were " +
    "what when where which while who whom why will with would you your"
  ).split(" "),
);

/** Words, without stop words, stemmed. In Chinese or Japanese, the pairs of neighbouring characters (scripts.ts). */
export function contentWords(text: string): string[] {
  return [...new Set(words(text.replace(LITERAL_BREAKS, " ")).filter((t) => t.length > 1 && !STOP_WORDS.has(t)).map(stem))];
}

/**
 * A number as written, in one form: without thousands separators ("4,096" and "21,196.18" are "4096"
 * and "21196.18"), and with a decimal comma as a point ("1,5", as French, German and other languages
 * write 1.5, is "1.5", so it does not pass for 15). A comma is a thousands separator when every group
 * after it has three digits, and a decimal comma when it is the only one and the number has no point.
 */
export function plainNumber(written: string): string {
  const groups = written.split(",");
  if (groups.length === 1 || groups.slice(1).every((group) => /^\p{Nd}{3}(?:\.\p{Nd}+)?$/u.test(group))) return groups.join("");
  return groups.length === 2 && !written.includes(".") ? groups.join(".") : groups.join("");
}

/** Superscript digits and signs, as papers print an exponent ("10⁻³"). */
const SUPERSCRIPTS: Record<string, string> = { "⁰": "0", "¹": "1", "²": "2", "³": "3", "⁴": "4", "⁵": "5", "⁶": "6", "⁷": "7", "⁸": "8", "⁹": "9", "⁻": "-", "⁺": "+" };

/** A number as numberText writes it: an optional sign, digits with "." or "," marks, and an exponent only in the form numberText gives. */
const NUMBER = String.raw`(?:(?<![^\s(\[{=≈<>~:;/])([-+±]))?(\p{Nd}+(?:[.,]\p{Nd}+)*(?:e[-+]\p{Nd}+)?)`;

/** A number written in powers of ten, as one plain number: "1.2e-3" and "1.2 × 10^-3" are both "0.0012". */
function powerOfTen(mantissa: string, exponent: string): string {
  const value = Number(`${plainNumber(mantissa)}e${exponent.replace(/\s+/g, "")}`);
  return Number.isFinite(value) ? String(value) : `${mantissa}e${exponent}`;
}

/**
 * A concise uncertainty written out (harness 0.91.0): "1.50(5)" is "1.50 ± 0.05", "13.5(4)" is
 * "13.5 ± 0.4" and "125(3)" is "125 ± 3", as physics papers and siunitx write a value with the uncertainty
 * of its last digits in parentheses. Only digits right before the parentheses count, so "Eq. (3)",
 * "Fig. 1(b)" and "2020 (3)" are left alone.
 */
function concise(text: string): string {
  return text.replace(/(?<![\p{L}\p{Nd}.,])(\p{Nd}+)(?:\.(\p{Nd}+))?\((\p{Nd}{1,2})\)/gu, (all, whole: string, decimals: string | undefined, digits: string) => {
    const places = decimals?.length ?? 0;
    const value = `${whole}${decimals !== undefined ? `.${decimals}` : ""}`;
    return `${value} ± ${(Number(digits) / 10 ** places).toFixed(places)}`;
  });
}

/**
 * A text made ready for reading its numbers and units (harness 0.67.0), as normalizeForMatch makes it
 * but with letters in their case, since "mW" is not "MW":
 * - a superscript exponent stays an exponent: "10⁻³" is 10^-3, where compatibility forms alone give
 *   "10-3", and "10⁶" gives "106";
 * - a minus sign standing apart from its number is joined to it: pdf.js gives "− 25 °C" for "−25 °C";
 * - powers of ten are written out, so "1.2 × 10^-3", "1.2×10⁻³", "1.2e-3" and "0.0012" are one number,
 *   and "10^-3" is not 10^3. A power after "×" needs "^" or a sign, so "4 × 10 mm" stays a size;
 * - a prefix the PDF set apart from its unit symbol is joined to it: "40 m Ω" is "40 mΩ", "° C" is "°C";
 * - since harness 0.91.0, LaTeX math is read as math.ts reads it, so "$1.2\times10^{-3}$" is "1.2×10⁻³",
 *   and a concise uncertainty is written out (concise);
 * - since harness 0.107.0, a thermal expansion in "ppm K−1" or "ppm/°C" is written in powers of ten, "8.6 ppm K−1" as
 *   "8.6 × 10^-6 K^-1", as papers give it both ways (docs/materials-science-audit.md, MS3);
 * - since harness 0.101.0, a number written without its leading zero is given one, keeping its sign:
 *   "p < .05" is 0.05 and "r = −.34" is −0.34, as APA style writes p, r, α and standardized β. Read as
 *   digits after a point, ".34" was 34, so "r = −.34" backed "r = .34" and "34%", and "d = 0.45" was not
 *   backed by "d = .45" (docs/social-sciences-audit.md, S1). Only a point with no letter, digit, point or
 *   comma before it, so "v.2", "3.5", "..." and "1,.5" are left alone.
 */
function numberText(text: string): string {
  const raised = concise(text.includes("$") || text.includes("\\") ? readableMath(text) : text)
    .replace(/(\p{Nd})([⁺⁻]?[⁰¹²³⁴⁵⁶⁷⁸⁹]+)/gu, (_, digit: string, power: string) => `${digit}^${[...power].map((c) => SUPERSCRIPTS[c]).join("")}`)
    .replace(/−\s+(?=\p{Nd})/gu, "−");
  return normalizeForMatch(raised, { keepCase: true })
    .replace(/^\d+[.)]\s+/, "")
    .replace(/(?<![\p{L}\p{Nd}.,])([-+±]?)\.(?=\p{Nd})/gu, (_, sign: string) => `${sign}0.`)
    .replace(/(?<![\p{L}\p{Nd}.,])(\p{Nd}+(?:\.\p{Nd}+)?)\s?ppm\s?(?:\/\s?|·\s?|\s)(K|°C)(?!\p{L})(?:\s?\^?-1(?!\p{Nd}))?/gu, "$1 × 10^-6 $2^-1")
    .replace(/(?<![\p{L}\p{Nd}.,])(\p{Nd}+(?:[.,]\p{Nd}+)?)\s*[×x*]\s*10\s*(?:\^\s*([-+]?\s?\p{Nd}+)|([-+]\s?\p{Nd}+))(?![\p{Nd}.])/gu, (_, m: string, a?: string, b?: string) => powerOfTen(m, (a ?? b)!))
    .replace(/(?<![\p{L}\p{Nd}.,^])10\s*\^\s*([-+]?\p{Nd}+)(?![\p{Nd}.])/gu, (_, e: string) => powerOfTen("1", e))
    .replace(/(?<![\p{L}\p{Nd}.,])(\p{Nd}+(?:\.\p{Nd}+)?)[eE]([-+]?\p{Nd}+)(?![\p{L}\p{Nd}])/gu, (_, m: string, e: string) => powerOfTen(m, e))
    .replace(/(\p{Nd}) ?([pnμmkMG]) (Ω)/gu, "$1 $2$3")
    .replace(/(\p{Nd})\s*[×x]\s*g(?![\p{L}\p{Nd}])/gu, "$1 xg")
    .replace(/° ([CF])(?!\p{L})/gu, "°$1")
    .replace(/(\p{Nd})\s?(mol|wt|vol|at)\.?\s?%/gu, "$1 $2pct");
}

/** A signed number in one form: "-40" for "−40", "40" for "+40" and "±40", and plainNumber's digits. */
function signed(sign: string | undefined, digits: string): string {
  const plain = digits.includes("e") ? digits : plainNumber(digits);
  return sign === "-" && Number(plain) !== 0 ? `-${plain}` : plain;
}

/**
 * The numbers in a text (plainNumber), with their signs and powers of ten (numberText): "−40 °C" gives
 * "-40", which a sentence giving "40 °C" does not have, and "1.2 × 10^-3" gives "0.0012". A "-" after
 * a letter or a digit is a hyphen, not a sign: "LSA-2024-07", "61000-4-2" and "20-30" have none. A list
 * item's own number ("1. Open the perspective") is not one of them.
 */
export function numbers(text: string): string[] {
  const found: string[] = [];
  const rest = withoutUnitPowers(numberText(text)).replace(LOCANTS, (all, list: string) => (found.push(`${list.replace(/[′’]/g, "'")}-`), " ".repeat(all.length)));
  return [...found, ...[...rest.matchAll(new RegExp(NUMBER, "gu"))].map(([, sign, digits]) => signed(sign, digits!))];
}

/**
 * Locants (harness 0.99.0): the positions in a chemical name, "2,4-" in "2,4-dinitrophenol" and "2,4-D",
 * "1,3,5-" in "1,3,5-triazine", "2,2'-" in "2,2'-bipyridine". Read as numbers, "2,4" was 2.4 and "1,3,5" was
 * 135, so a quote naming 2,4-D backed "2.4 mg" and one naming 1,3,5-triazine backed "135 °C". They are kept
 * whole, as "2,4-", which only the same positions match: "2,6-dinitrophenol" is still not "2,4-dinitrophenol".
 * A locant list has two or more positions of one or two digits, each with optional primes ("4,4'-"), and a
 * hyphen before a letter or bracket; "1,5-fold" and "1,000-fold" are numbers. Positions with a letter
 * ("4a,8a-") are not read: the text the check reads has lost the hyphen after a letter.
 */
const LOCANTS = /(?<![\p{L}\p{Nd}.,'′’])(\p{Nd}{1,2}['′’]*(?:,\p{Nd}{1,2}['′’]*)+)-(?=[\p{L}(\[])(?!fold\b)/gu;

/**
 * The numbers of a text that are quantities (harness 0.91.0): not digits written right after a letter,
 * which belong to a name or a formula, "CsKa3Sb5", "sample S1" or "H2O". The physics suite's answer "an
 * uncertainty of 4 nm", for 13.5(4) nm, was backed as 5 − 1, from its paper's title and its sample's name.
 */
function quantities(text: string): string[] {
  return numbers(text.replace(/(?<=\p{L})\p{Nd}+/gu, (digits) => "x".repeat(digits.length)));
}

/**
 * Words saying a value went down, so a sentence may give the size of a change the quotes give as a
 * negative number: "efficiency fell by 3.2%" from "a change of −3.2%". Without one, "40 °C" is not
 * backed by "−40 °C". Only words for a change count: "the lowest temperature is 40 °C" is not "−40 °C".
 */
const FALL = /^(?:decrease[sd]?|decreasing|reduc(?:e[sd]?|ing|tions?)|lowered|fell|fall(?:s|ing)?|drop(?:s|ped|ping)?|declin(?:e[sd]?|ing)|loss(?:es)?|lost|minus|negative|cooled)$/;

/**
 * Words of electrochemistry, where "reduction" names a reaction, not a fall (harness 0.93.0): "the reduction
 * potential is +1.25 V vs SCE" was backed by "−1.25 V vs SCE", its sign taken for the size of a fall.
 */
const ELECTROCHEMISTRY = /\bpotentials?\b|\bvs\.?\s*(?:SCE|RHE|NHE|SHE|Fc|Ag\/Ag|Li\/Li|Hg\/Hg)|\bE1\/2\b|\bE°|\bredox\b|voltammetr|\bonset\b/i;

/** Whether a text says something went down (FALL). */
export function saysFall(text: string): boolean {
  const redox = ELECTROCHEMISTRY.test(text);
  return words(normalizeForMatch(text)).some((w) => FALL.test(w) && !(redox && /^reduc/.test(w)));
}

/**
 * Whether a number is among others up to its sign, where the sign was left out for the size of a fall:
 * a positive number from a text that says the value fell ("fell by 3.2"), whose negative the others
 * have (−3.2); or a negative number whose size the others have, when their text says the value fell.
 * `ownFalls` and `othersFall` say whether the number's own text and the others' text say a fall (saysFall).
 */
export function signDropped(n: string, others: Set<string>, ownFalls: boolean, othersFall: boolean): boolean {
  if (n.startsWith("-")) return othersFall && others.has(n.slice(1));
  return ownFalls && others.has(`-${n}`);
}

/**
 * Whether a number in an answer sentence is backed: it is in a verified quote or a cited title,
 * or it restates the question's own number ("In Quillstate 2.0, …"), or it is the sum or the
 * difference of two quoted numbers, as answers to "by how much" give ("by 30,000" from 180,000
 * and 150,000). Only numbers within a factor of ten of each other are compared quantities, so
 * "2021" does not pass as 2024 minus version 3.0. Signs count (numbers), but a sentence saying a value
 * fell may give the size of a negative quoted number (signDropped). Only `quantities` are added and
 * subtracted: since harness 0.91.0, not the digits of a name or formula (quantities).
 */
function numberCheck(quoted: string[], asked: string[], quotesFall: boolean, quantities: string[] = quoted): (n: string, sentenceFalls: boolean) => boolean {
  const known = new Set([...quoted, ...asked]);
  const values = [...new Set(quantities.map(Number).filter((v) => v > 0))];
  const comparable = (a: number, b: number) => a !== b && Math.max(a, b) <= 10 * Math.min(a, b);
  const derived = new Set(values.flatMap((a) => values.filter((b) => comparable(a, b)).flatMap((b) => [a + b, Math.abs(a - b)])));
  return (n, sentenceFalls) => known.has(n) || derived.has(Number(n)) || signDropped(n, known, sentenceFalls, quotesFall);
}

/** Month names and their usual short forms, by month number. */
const MONTHS: Array<[number, RegExp]> = [
  "jan(?:uary)?", "feb(?:ruary)?", "mar(?:ch)?", "apr(?:il)?", "may", "june?", "july?", "aug(?:ust)?", "sep(?:t(?:ember)?)?", "oct(?:ober)?", "nov(?:ember)?", "dec(?:ember)?",
].map((name, i) => [i + 1, new RegExp(`^${name}\\.?$`)]);

/**
 * The months a text names in a date: a month name next to a number, as in "March 2024", "3 May" or
 * "May 3, 2024", or a year and month in digits, as in "2024-07" (the advisory "LSA-2024-07"). A month
 * name alone is not counted: "may" is mostly a verb, "march" can be one.
 */
function datedMonths(text: string): number[] {
  const normalized = normalizeForMatch(text);
  const tokens = normalized.split(/[\s,]+/);
  const found = new Set<number>();
  for (const [, month] of normalized.matchAll(/(?<!\d)(?:19|20)\d{2}[-/.](0?[1-9]|1[0-2])(?!\d)/g)) found.add(Number(month));
  tokens.forEach((token, i) => {
    const month = MONTHS.find(([, pattern]) => pattern.test(token))?.[0];
    const nearNumber = [tokens[i - 1], tokens[i + 1]].some((t) => t !== undefined && /^\d{1,4}(?:st|nd|rd|th)?\.?$/.test(t));
    if (month && nearNumber) found.add(month);
  });
  return [...found];
}

/**
 * Engineering units (harness 0.67.0), where a wrong prefix or unit is a wrong value by a factor of a
 * thousand or more: "276 GPa" is not backed by "276 MPa", nor "600 kV" by "600 V", "15 W" by "15 mW",
 * "100 µF" by "100 nF", "20 dB" by "20 dBm", or "350 K" by "350 °C". Symbols are compared in their case,
 * since the prefix "m" is a thousandth and "M" a million ("mW", "MW"; "mPa·s" is a viscosity, "MPa" a
 * stress); a symbol in another case is not read as a unit at all, so it is left to the other checks.
 * Some symbols are left out because they are also common words or other units: "F" (farad or
 * Fahrenheit), "H" (henry, or hours as the "h" below), "S" (siemens or seconds), "T" (tesla), "us".
 * Only a unit's first word is compared, so "N·m" is "N" and "K/W" is "K".
 */
const ENGINEERING_UNITS: Array<[string, RegExp]> = [
  ["Pa", /^(?:Pa|pascals?)$/],
  ["hPa", /^hPa$/],
  ["kPa", /^(?:kPa|kilopascals?)$/],
  ["MPa", /^(?:MPa|megapascals?)$/],
  ["GPa", /^(?:GPa|gigapascals?)$/],
  ["mPa", /^mPa$/],
  ["bar", /^bar$/],
  ["mbar", /^mbar$/],
  ["psi", /^psi[ag]?$/],
  ["ksi", /^ksi$/],
  ["atm", /^atm$/],
  ["N", /^(?:N|newtons?)$/],
  ["kN", /^(?:kN|KN|kilonewtons?)$/],
  ["MN", /^(?:MN|meganewtons?)$/],
  ["N·m", /^Nm$/],
  ["lbf", /^lbf$/],
  ["V", /^(?:V|volts?)$/],
  ["mV", /^(?:mV|millivolts?)$/],
  ["μV", /^(?:μV|uV|microvolts?)$/],
  ["kV", /^(?:kV|KV|kilovolts?)$/],
  ["MV", /^(?:MV|megavolts?)$/],
  ["A", /^(?:A|amps?|amperes?)$/],
  ["mA", /^(?:mA|milliamps?|milliamperes?)$/],
  ["μA", /^(?:μA|uA|microamps?|microamperes?)$/],
  ["nA", /^(?:nA|nanoamps?|nanoamperes?)$/],
  ["kA", /^(?:kA|kiloamps?|kiloamperes?)$/],
  ["Ah", /^Ah$/],
  ["mAh", /^mAh$/],
  ["W", /^(?:W|watts?)$/],
  ["μW", /^(?:μW|uW|microwatts?)$/],
  ["mW", /^(?:mW|milliwatts?)$/],
  ["kW", /^(?:kW|KW|kilowatts?)$/],
  ["MW", /^(?:MW|megawatts?)$/],
  ["GW", /^(?:GW|gigawatts?)$/],
  ["Wh", /^Wh$/],
  ["kWh", /^(?:kWh|KWh)$/],
  ["MWh", /^MWh$/],
  ["GWh", /^GWh$/],
  ["J", /^(?:J|joules?)$/],
  ["mJ", /^(?:mJ|millijoules?)$/],
  ["kJ", /^(?:kJ|kilojoules?)$/],
  ["MJ", /^(?:MJ|megajoules?)$/],
  ["eV", /^eV$/],
  ["keV", /^keV$/],
  ["MeV", /^MeV$/],
  ["GeV", /^GeV$/],
  ["Hz", /^(?:Hz|hertz)$/],
  ["kHz", /^(?:kHz|KHz|khz|kilohertz)$/],
  ["MHz", /^(?:MHz|megahertz)$/],
  ["GHz", /^(?:GHz|ghz|gigahertz)$/],
  ["THz", /^(?:THz|terahertz)$/],
  ["rpm", /^(?:rpm|RPM)$/],
  ["Ω", /^(?:Ω|ohms?)$/],
  ["mΩ", /^(?:mΩ|milliohms?)$/],
  ["kΩ", /^(?:kΩ|KΩ|kilohms?|kiloohms?)$/],
  ["MΩ", /^(?:MΩ|megohms?|megaohms?)$/],
  ["pF", /^(?:pF|picofarads?)$/],
  ["nF", /^(?:nF|nanofarads?)$/],
  ["μF", /^(?:μF|uF|microfarads?)$/],
  ["mF", /^(?:mF|millifarads?)$/],
  ["nH", /^(?:nH|nanohenr(?:y|ies|ys))$/],
  ["μH", /^(?:μH|uH|microhenr(?:y|ies|ys))$/],
  ["mH", /^(?:mH|millihenr(?:y|ies|ys))$/],
  ["°C", /^(?:°C|celsius|Celsius)$/],
  ["°F", /^(?:°F|fahrenheit|Fahrenheit)$/],
  ["K", /^(?:K|kelvins?)$/],
  ["dB", /^(?:dB|db|decibels?)$/],
  ["dBm", /^(?:dBm|dbm)$/],
  ["dBi", /^(?:dBi|dbi)$/],
  ["dBc", /^(?:dBc|dbc)$/],
  ["dBA", /^dBA$/],
  ["dBW", /^dBW$/],
  ["dBV", /^dBV$/],
  ["μm", /^(?:μm|um|microns?|micromet(?:re|er)s?)$/],
  ["nm", /^(?:nm|nanomet(?:re|er)s?)$/],
  ["ns", /^(?:ns|nanoseconds?)$/],
  ["μs", /^(?:μs|microseconds?)$/],
  // Laboratory units (harness 0.71.0), read in their case like the others: "10 mM" is millimolar, not
  // millimetres, and "10 μM" is not "10 mM", a thousandfold error in a protocol. "M" alone is molar
  // only after a number ("1 M NaCl"). A centrifuge speed in "× g" (numberText writes it "xg") is not one
  // in rpm. "kD" is a kilodalton, as many papers write it.
  ["M", /^(?:M|molar)$/],
  ["mM", /^(?:mM|millimolar)$/],
  ["μM", /^(?:μM|uM|micromolar)$/],
  ["nM", /^(?:nM|nanomolar)$/],
  ["pM", /^(?:pM|picomolar)$/],
  ["fM", /^(?:fM|femtomolar)$/],
  ["Da", /^(?:Da|daltons?)$/],
  ["kDa", /^(?:kDa|kD|kilodaltons?)$/],
  ["MDa", /^(?:MDa|megadaltons?)$/],
  ["×g", /^xg$/],
  ["U", /^U$/],
  ["mU", /^mU$/],
  // Physics units (harness 0.90.0), where a prefix is a factor of a thousand or more, read in their case like
  // the others: "1.5 meV" is not "1.5 MeV" (a factor of 10⁹), nor "20 mK" "20 K", "9 T" "9 mT", "16 Mpc"
  // "16 kpc", "3.9 Å" "3.9 nm", or "139 fb⁻¹" "139 pb⁻¹" (a luminosity reads by its first part, "fb").
  // "T" is a tesla only after a number ("9 T"); "CD8 T cells" names its "8" the same way in a quote and an
  // answer, so it is backed as before. Left out: "G" (gauss, or giga-anything), "pm" (picometre, or the time
  // of day), "as" (attosecond, or the word), "mb" (millibarn, or megabytes), "ab" (attobarn).
  ["μeV", /^(?:μeV|ueV)$/],
  ["meV", /^meV$/],
  ["TeV", /^TeV$/],
  ["PeV", /^PeV$/],
  ["EeV", /^EeV$/],
  ["mK", /^(?:mK|millikelvins?)$/],
  ["μK", /^(?:μK|uK|microkelvins?)$/],
  ["nK", /^(?:nK|nanokelvins?)$/],
  ["T", /^(?:T|teslas?)$/],
  ["mT", /^(?:mT|milliteslas?)$/],
  ["μT", /^(?:μT|uT|microteslas?)$/],
  ["nT", /^(?:nT|nanoteslas?)$/],
  ["Oe", /^(?:Oe|oersteds?)$/],
  ["kOe", /^kOe$/],
  ["fm", /^(?:fm|femtomet(?:re|er)s?|fermis?)$/],
  ["pm", /^picomet(?:re|er)s?$/],
  ["Å", /^(?:Å|angstroms?|Angstroms?|ångströms?|Ångströms?)$/],
  ["ps", /^(?:ps|picoseconds?)$/],
  ["fs", /^(?:fs|femtoseconds?)$/],
  ["as", /^attoseconds?$/],
  ["mHz", /^(?:mHz|millihertz)$/],
  ["PHz", /^(?:PHz|petahertz)$/],
  ["rad", /^(?:rad|radians?)$/],
  ["mrad", /^(?:mrad|milliradians?)$/],
  ["μrad", /^(?:μrad|urad|microradians?)$/],
  ["b", /^barns?$/],
  ["nb", /^(?:nb|nanobarns?)$/],
  ["μb", /^(?:μb|ub|microbarns?)$/],
  ["pb", /^(?:pb|picobarns?)$/],
  ["fb", /^(?:fb|femtobarns?)$/],
  ["pc", /^(?:pc|parsecs?)$/],
  ["kpc", /^(?:kpc|kiloparsecs?)$/],
  ["Mpc", /^(?:Mpc|megaparsecs?)$/],
  ["Gpc", /^(?:Gpc|gigaparsecs?)$/],
  ["ly", /^(?:ly|lightyears?)$/],
  ["au", /^(?:au|AU)$/],
  ["kyr", /^kyr$/],
  ["Myr", /^Myr$/],
  ["Gyr", /^Gyr$/],
  ["M☉", /^(?:M☉|M⊙|Msun|Msol)$/],
  ["Jy", /^(?:Jy|janskys?)$/],
  ["mJy", /^mJy$/],
  ["μJy", /^(?:μJy|uJy)$/],
  ["Torr", /^(?:Torr|torr)$/],
  ["mTorr", /^mTorr$/],
  ["Gy", /^(?:Gy|grays?)$/],
  ["mGy", /^mGy$/],
  ["Sv", /^(?:Sv|sieverts?)$/],
  ["mSv", /^(?:mSv|millisieverts?)$/],
  ["μSv", /^(?:μSv|uSv|microsieverts?)$/],
  ["Bq", /^(?:Bq|becquerels?)$/],
  ["kBq", /^kBq$/],
  ["MBq", /^MBq$/],
  ["GBq", /^GBq$/],
  ["Ci", /^(?:Ci|curies?)$/],
  ["mCi", /^mCi$/],
  ["μCi", /^(?:μCi|uCi)$/],
  // Materials units (harness 0.107.0, docs/materials-science-audit.md, MS3), read in their case: a hardness scale is
  // its own unit ("320 HV" is not "320 HB"), a microohm is not a milliohm, and "mS" is a millisiemens, not the
  // millisecond "ms" it was read as. A siemens alone ("S") is read only with a length after it ("1.2 S cm−1"; measures).
  ["μΩ", /^(?:μΩ|uΩ|microohms?|micro-ohms?)$/],
  ["mS", /^(?:mS|millisiemens)$/],
  ["μS", /^(?:μS|uS|microsiemens)$/],
  ["HV", /^HV$/],
  ["HB", /^(?:HB|HBW|HBS)$/],
  ["HRC", /^HRC$/],
  ["HRB", /^HRB$/],
  ["HK", /^HK$/],
  ["μB", /^(?:μB|uB|muB)$/],
];

/** Units, each with the spellings that mean it. Binary and decimal sizes are one unit: models write "4 KB" for "4 KiB". */
const UNITS: Array<[string, RegExp]> = [
  // A kilobase and a kilobyte share a symbol and a scale, so "kb" is one unit for both: "300 kb" is not
  // backed by "300 bp" (harness 0.71.0), and "4 KB" is still backed by "4 KiB".
  ["KB", /^(?:kb|kib|kbp|kilobytes?|kilobases?)$/],
  ["MB", /^(?:mb|mib|mbp|megabytes?|megabases?)$/],
  ["GB", /^(?:gb|gib|gigabytes?)$/],
  ["TB", /^(?:tb|tib|terabytes?)$/],
  ["ms", /^(?:ms|milliseconds?)$/],
  ["s", /^(?:s|secs?|seconds?)$/],
  ["min", /^(?:mins?|minutes?)$/],
  ["h", /^(?:h|hrs?|hours?)$/],
  ["day", /^days?$/],
  ["week", /^weeks?$/],
  ["month", /^months?$/],
  ["year", /^(?:years?|yrs?)$/],
  ["%", /^(?:%|percent|per\s?cent)$/],
  ["km", /^(?:km|kilometres?|kilometers?)$/],
  ["m", /^(?:m|metres?|meters?)$/],
  ["token", /^tokens?$/],
  // Clinical units (harness 0.59.0), where a swapped unit is a wrong dose or a wrong reading: "500 mg"
  // is not backed by "500 µg", nor "7.2 mg/dL" by "7.2 mmol/L". Only the unit's first word is compared,
  // so "mg/kg" and "mg/day" are one unit here. "µ" is "μ" after normalizing (NFKC). Millimetres of
  // mercury are millimetres: sources write "120 mm Hg" and "120 mmHg" alike.
  ["mg", /^(?:mg|milligrams?)$/],
  ["μg", /^(?:μg|ug|mcg|micrograms?)$/],
  ["ng", /^(?:ng|nanograms?)$/],
  ["g", /^(?:g|grams?)$/],
  ["kg", /^(?:kg|kilograms?)$/],
  ["mL", /^(?:ml|millilit(?:re|er)s?)$/],
  ["L", /^(?:l|lit(?:re|er)s?)$/],
  ["mmol", /^(?:mmol|millimoles?)$/],
  ["μmol", /^(?:μmol|umol|micromoles?)$/],
  ["nmol", /^(?:nmol|nanomoles?)$/],
  ["mEq", /^meq$/],
  ["IU", /^(?:iu|ui)$/],
  ["mm", /^(?:mm|mmhg|millimet(?:re|er)s?)$/],
  ["cm", /^(?:cm|centimet(?:re|er)s?)$/],
  ["kcal", /^(?:kcal|kilocalories?)$/],
  // Laboratory volumes, lengths of DNA, RNA and protein, and counts of live bacteria and viruses (harness 0.71.0).
  ["μL", /^(?:μl|ul|microlit(?:re|er)s?)$/],
  ["nL", /^(?:nl|nanolit(?:re|er)s?)$/],
  ["bp", /^(?:bp|basepairs?)$/],
  ["nt", /^(?:nt|nucleotides?)$/],
  ["aa", /^(?:aa|residues?)$/],
  ["CFU", /^cfus?$/],
  ["PFU", /^pfus?$/],
  // A significance in standard deviations (harness 0.91.0): "5.9σ", "5.9 sigma" and "5.9 standard deviations"
  // are one unit, so a significance is not backed by the same number in GeV.
  ["σ", /^(?:σ|sigma|standard)$/],
  // Chemistry units (harness 0.93.0): "12 ppm" of palladium is not "12 ppb", a loading of "2 mol%" is not "2 wt%"
  // nor "2 equiv", and "1.0 mmol" is not "1.0 mol". numberText writes "mol%" as "molpct", so it is a unit of its
  // own; a "%" that says what it is a share of is read in measures ("92% ee" is not "92% yield").
  ["ppm", /^ppm[vw]?$/],
  ["ppb", /^ppb[vw]?$/],
  ["ppt", /^ppt[vw]?$/],
  ["mol", /^(?:mol|moles?)$/],
  ["equiv", /^(?:equiv|eq|equivs|equivalents?)$/],
  ["mol%", /^molpct$/],
  ["wt%", /^wtpct$/],
  ["vol%", /^volpct$/],
  ["at%", /^atpct$/],
  // Materials units (harness 0.107.0): radiation damage in displacements per atom is not a dose in grays, and a
  // magnetization in emu is no other unit.
  ["dpa", /^dpa$/],
  ["emu", /^emu$/],
];

/** The unit a word after a number names: an engineering symbol in its own case, or another unit in any case. */
function unitOf(word: string): string | undefined {
  return ENGINEERING_UNITS.find(([, pattern]) => pattern.test(word))?.[0] ?? UNITS.find(([, pattern]) => pattern.test(word.toLowerCase()))?.[0];
}

/**
 * Compound units (harness 0.107.0, docs/materials-science-audit.md, MS3). A unit is read with the units and powers
 * after it, "185 mAh g−1" as mAh·g⁻¹ and "4.5 MPa·m^1/2" as MPa·m^½, where only its first word was read before:
 * a gravimetric capacity then backed an areal one ("mAh cm−2"), and a fracture toughness a strength ("4.5 MPa").
 * And the powers are not numbers: the "1" of "g−1" backed "at 1C" for a quote's "at 0.1C", and the "2" of "cm−2"
 * had to be quoted for a sentence to be backed.
 *
 * After a unit, each further unit is joined by "·", "*", "/", "per" or a space, and has an optional power ("−1",
 * "^-1", "2", "1/2", "0.5", "√" before it, "square" or "cubic" before it). One joined by a space alone must have a
 * power, so "450 °C for 2 h" or "5 mL water" read no further than their unit. "/" and "per" make the powers after them
 * negative, over a bracket too ("W/(m·K)").
 */
const UNIT_POWER = /^(?:\^\s?)?\(?([-+]?)(\p{Nd}{1,2})(?:[/⁄](\p{Nd})|\.(5))?\)?(?![\p{L}\p{Nd}]|[.,]\p{Nd})/u;
const UNIT_JOIN = /^(?:\s*([·•⋅∙*/])\s*|\s+(per)\s+|(\s+)|(?=√))/u;
const UNIT_WORD = /^[\p{L}°Ω]+/u;
/** Units that are seldom written alone after a number, but follow another unit: "mV dec−1" (a Tafel slope), "S cm−1", "F g−1". */
const TAIL_UNITS: Record<string, string> = { dec: "dec", decade: "dec", decades: "dec", S: "S", F: "F", sr: "sr" };
/** Units of time, by unitOf's names: a temperature per unit of time is a rate, where a kelvin and a degree Celsius are the same step. */
const TIME_UNITS = new Set(["ms", "s", "min", "h", "day", "week", "month", "year", "μs", "ns"]);

interface UnitTail {
  /** The power of the first unit: 2 for "cm2", −1 for "cm−1", 1 when none is written. */
  power: number;
  /** The units after it, with their powers. */
  factors: Array<[string, number]>;
  /** Where the powers are written in the text, to be read as no number. */
  powers: Array<[number, number]>;
}

/** A power written at `at`, as a number (−1, 2, 0.5), and its length. */
function unitPower(text: string, at: number): { value: number; length: number } | undefined {
  const m = UNIT_POWER.exec(text.slice(at));
  if (!m) return undefined;
  const [, sign, whole, over, half] = m;
  const size = over ? Number(whole) / Number(over) : half ? Number(`${whole}.5`) : Number(whole);
  return { value: sign === "-" ? -size : size, length: m[0].length };
}

/** A unit written after another, as unitOf names it, or a unit that only follows another (TAIL_UNITS). */
function tailUnit(word: string): string | undefined {
  return TAIL_UNITS[word] ?? unitOf(word);
}

/** Units whose digits after them are a test's load or scale, not a power: "320 HV0.5", "HV10". */
const NO_POWER = new Set(["HV", "HB", "HK", "HRC", "HRB"]);

/** The powers and units after a unit that ends at `at` (see UNIT_POWER). */
function unitTail(text: string, at: number, unit?: string): UnitTail {
  const tail: UnitTail = { power: 1, factors: [], powers: [] };
  if (unit && NO_POWER.has(unit)) return tail;
  const own = unitPower(text, at);
  let i = at;
  if (own) {
    tail.power = own.value;
    tail.powers.push([i, i + own.length]);
    i += own.length;
  }
  // One unit with its power at `from`, `sign` −1 after "/" or "per"; its end, or undefined when there is none.
  const factor = (from: number, sign: number, spaced: boolean): number | undefined => {
    let j = from;
    let scale = 1;
    const word = /^(square|cubic)\s+/.exec(text.slice(j));
    if (word) (scale = word[1] === "square" ? 2 : 3), (j += word[0].length);
    if (text[j] === "√") (scale *= 0.5), j++;
    const name = UNIT_WORD.exec(text.slice(j))?.[0];
    const unit = name && tailUnit(name);
    if (!unit) return undefined;
    j += name.length;
    const power = unitPower(text, j);
    if (spaced && !power && scale === 1) return undefined;
    tail.factors.push([unit, sign * scale * (power?.value ?? 1)]);
    if (power) tail.powers.push([j, j + power.length]), (j += power.length);
    return j;
  };
  for (;;) {
    const join = UNIT_JOIN.exec(text.slice(i));
    if (!join) break;
    const sign = join[1] === "/" || join[2] ? -1 : 1;
    let j = i + join[0].length;
    if (sign < 0 && text[j] === "(") {
      // A bracket after "/": every unit in it is divided by, "W/(m·K)".
      const before = tail.factors.length;
      let k: number | undefined = j + 1;
      while (k !== undefined && text[k] !== ")") {
        k = factor(k, -1, false);
        if (k !== undefined) k += /^\s*[·•⋅∙*]?\s*/.exec(text.slice(k))![0].length;
      }
      if (k === undefined) {
        tail.factors.length = before;
        break;
      }
      i = k + 1;
      continue;
    }
    const end = factor(j, sign, Boolean(join[3]));
    if (end === undefined) break;
    i = end;
  }
  return tail;
}

/** The unit a word after a number names, as unitOf, and "S" (siemens) when a length follows it ("1.2 S cm−1"). */
function headUnit(word: string, text: string, end: number): string | undefined {
  const unit = unitOf(word);
  if (unit || word !== "S") return unit;
  return unitTail(text, end).factors.some(([u, p]) => p < 0 && /^(?:cm|m|mm|μm|nm)$/.test(u)) ? "S" : undefined;
}

/**
 * A compound unit as one key, "mAh·g^-1", "MPa·m^0.5", "K·min^-1": the first unit with its power, then the others
 * by name. A temperature per unit of time, or per degree, reads the same in kelvins and degrees Celsius
 * ("5 °C min−1" is "5 K min−1", "per °C" is "per K"), as a step of one is a step of the other.
 */
function unitKey(unit: string, tail: UnitTail): string {
  const powers = new Map<string, number>();
  for (const [u, p] of tail.factors) powers.set(u, (powers.get(u) ?? 0) + p);
  const rate = [...powers].some(([u, p]) => p < 0 && TIME_UNITS.has(u));
  const kelvin = (u: string, p: number) => (u === "°C" && (rate || p < 0) ? "K" : u);
  const head = kelvin(unit, tail.power) + (tail.power === 1 ? "" : `^${tail.power}`);
  const rest = [...powers].filter(([, p]) => p !== 0).map(([u, p]) => `${kelvin(u, p)}^${p}`).sort();
  return [head, ...rest].join("·");
}

/**
 * Whether two compound units (unitKey) are one: the same, or the same but for what one leaves out of the other
 * when that is only a "per" unit. "185 mAh" is backed by "185 mAh g−1", since a sentence may leave the "per gram"
 * unsaid, but not "185 mAh cm−2" by it, nor "4.5 MPa" by "4.5 MPa·m^1/2" (a power above zero is no "per"), nor
 * "45 mV" by "45 mV dec−1" (a decade is part of what a Tafel slope is).
 */
function sameUnit(a: string, b: string): boolean {
  if (a === b) return true;
  const [headA, ...restA] = a.split("·");
  const [headB, ...restB] = b.split("·");
  if (headA !== headB) return false;
  const leftOut = (more: string[], less: string[]) => less.every((f) => more.includes(f)) && more.filter((f) => !less.includes(f)).every((f) => /\^-/.test(f) && !f.startsWith("dec^"));
  return leftOut(restA, restB) || leftOut(restB, restA);
}

/**
 * A text with the powers of its compound units (unitTail) blanked, one space for each character, so they are read
 * as no number and offsets hold: "185 mAh g−1" gives the number 185 and no 1.
 */
function withoutUnitPowers(written: string): string {
  const blanks: Array<[number, number]> = [];
  for (const match of written.matchAll(new RegExp(`${NUMBER}\\s?(°?[\\p{L}Ω]+)`, "gu"))) {
    const end = match.index + match[0].length;
    const unit = headUnit(match[3]!, written, end);
    if (unit) blanks.push(...unitTail(written, end, unit).powers);
  }
  if (!blanks.length) return written;
  let out = "";
  let at = 0;
  for (const [start, end] of blanks.sort((x, y) => x[0] - y[0])) {
    if (start < at) continue;
    out += written.slice(at, start) + " ".repeat(end - start);
    at = end;
  }
  return out + written.slice(at);
}

/** Words that end what a negation before them reaches: "no change in A, but a significant fall in B". */
const CLAUSE_BREAK = /^(?:but|while|whereas|although|however|yet)$/;
/** Words that negate a statement of significance before it: "not significant", "did not reach statistical significance". */
const SIGNIFICANCE_NEGATOR = /^(?:not|no|never|neither|nor|without|cannot|fail\p{L}*|\p{L}+n't)$/u;
/** How many words before "significant" a negation may stand: "no statistically significant", "not differ significantly". */
const SIGNIFICANCE_REACH = 4;

/**
 * How a text speaks of statistical significance: whether it says something was significant
 * ("asserted"), and whether it says something was not ("negated": "no significant difference", "not
 * statistically significant", "nonsignificant", "did not reach significance"). A text can do both.
 */
export function significance(text: string): { asserted: boolean; negated: boolean } {
  const raw = normalizeForMatch(text).split(" ");
  const tokens = raw.map((t) => t.replace(/^[^\p{L}\p{N}']+|[^\p{L}\p{N}']+$/gu, ""));
  let asserted = false;
  let negated = false;
  tokens.forEach((token, i) => {
    if (!/significan/.test(token)) return;
    let isNegated = /^(?:non|in)significan/.test(token);
    for (let j = i - 1; !isNegated && j >= Math.max(0, i - SIGNIFICANCE_REACH); j--) {
      if (CLAUSE_BREAK.test(tokens[j]!) || /[,;:]$/.test(raw[j]!)) break;
      if (SIGNIFICANCE_NEGATOR.test(tokens[j]!)) isNegated = true;
    }
    if (isNegated) negated = true;
    else asserted = true;
  });
  return { asserted, negated };
}

/**
 * Words that state a direction, in pairs of opposites. A sentence that says one side is not backed by
 * quotes that say only the other: "mortality was higher" is not backed by "mortality was lower", which
 * shares every other word. A sentence the quotes say neither side of is left to the other checks, so
 * "lower risk" may still paraphrase "hazard ratio 0.82". A correct answer that turns a comparison round
 * ("higher in the control group" for "lower in the treated group") is marked too: it asks the reader to
 * check, which is the cheaper mistake.
 */
const OPPOSITES: Array<[string[], string[]]> = [
  [["higher", "highest"], ["lower", "lowest"]],
  // Since harness 0.105.0 with the verbs social-science papers use for a change: "rose", "grew", "declined", "fell".
  [
    ["increase", "increased", "increases", "increasing", "rise", "rises", "rose", "risen", "rising", "grew", "grow", "grows", "growing"],
    ["decrease", "decreased", "decreases", "decreasing", "reduce", "reduced", "reduces", "reducing", "reduction", "reductions", "decline", "declined", "declines", "declining", "fell", "fall", "falls", "fallen", "falling", "dropped"],
  ],
  [["improve", "improved", "improves", "improving", "improvement", "improvements"], ["worsen", "worsened", "worsens", "worsening", "worse", "deteriorated", "deterioration"]],
  [["greater", "greatest", "larger", "largest"], ["smaller", "smallest"]],
  [["longer", "longest"], ["shorter", "shortest"]],
  [["gain", "gained", "gains"], ["loss", "losses", "lost"]],
  [["present"], ["absent"]],
  [["positive"], ["negative"]],
  [["superior"], ["inferior"]],
  [["above", "exceed", "exceeds", "exceeded", "exceeding"], ["below"]],
  // Engineering opposites (harness 0.67.0): a limit, a load, a flow or a test result read the wrong way round.
  [["maximum", "maxima"], ["minimum", "minima"]],
  [["tensile", "tension"], ["compressive", "compression"]],
  [["inlet"], ["outlet"]],
  [["upstream"], ["downstream"]],
  [["heating", "heated"], ["cooling", "cooled"]],
  [["charge", "charged", "charging"], ["discharge", "discharged", "discharging"]],
  [["leading"], ["lagging"]],
  [["faster", "fastest"], ["slower", "slowest"]],
  [["stronger", "strongest"], ["weaker", "weakest"]],
  [["pass", "passed", "passes"], ["fail", "failed", "fails"]],
  [["accepted"], ["rejected"]],
  // Laboratory opposites (harness 0.71.0): what a gene, a drug or an experiment did, read the wrong way round.
  [
    ["upregulate", "upregulated", "upregulates", "upregulating", "upregulation", "up-regulate", "up-regulated", "up-regulates", "up-regulation"],
    ["downregulate", "downregulated", "downregulates", "downregulating", "downregulation", "down-regulate", "down-regulated", "down-regulates", "down-regulation"],
  ],
  [
    ["activate", "activated", "activates", "activating", "activation", "activator", "activators"],
    ["inhibit", "inhibited", "inhibits", "inhibiting", "inhibition", "inhibitor", "inhibitors", "inhibitory"],
  ],
  [["agonist", "agonists", "agonistic"], ["antagonist", "antagonists", "antagonistic"]],
  [
    ["overexpression", "overexpressed", "overexpressing", "overexpress", "overexpresses"],
    ["knockdown", "knock-down", "knocked-down", "knockout", "knock-out", "knocked-out", "silenced", "silencing"],
  ],
  [["enriched", "enrichment"], ["depleted", "depletion"]],
  [["resistant"], ["sensitive", "susceptible"]],
  [["wild-type", "wildtype"], ["mutant", "mutants"]],
  [["male", "males"], ["female", "females"]],
  [["vitro"], ["vivo"]],
  [["dominant"], ["recessive"]],
  [["induce", "induced", "induces", "inducing", "induction"], ["repress", "repressed", "represses", "repressing", "repression"]],
  [["hypermethylated", "hypermethylation"], ["hypomethylated", "hypomethylation"]],
  [["phosphorylated", "phosphorylation", "phosphorylates"], ["dephosphorylated", "dephosphorylation", "dephosphorylates"]],
  [["gain-of-function"], ["loss-of-function"]],
  // Social-science opposites (harness 0.105.0, docs/social-sciences-audit.md, S2): which group, which way a share or a
  // gap went, which side people took. "more" and "less" compare groups ("50% less likely", "spend 26% less"), as
  // "higher" and "lower" compare values; a sentence saying both ("more educated, less likely") is not judged.
  [["more"], ["less", "fewer"]],
  [["widen", "widened", "widening", "widens", "widest"], ["narrow", "narrowed", "narrowing", "narrows", "narrowest"]],
  [["majority"], ["minority"]],
  [["supported", "supporting", "supporters", "favour", "favoured", "favor", "favored"], ["opposed", "opposing", "opponents", "opposition", "oppose", "opposes"]],
  [["trust", "trusted", "trusting"], ["distrust", "mistrust", "distrusted", "mistrusted"]],
  [["agree", "agreed", "agrees", "agreement"], ["disagree", "disagreed", "disagrees", "disagreement"]],
  [["aligned"], ["unaligned", "misaligned", "nonaligned"]],
  [["employed"], ["unemployed"]],
  [["approve", "approved", "approval"], ["disapprove", "disapproved", "disapproval"]],
  [["rural"], ["urban"]],
  [["richest", "wealthiest"], ["poorest"]],
  [["liberal", "liberals"], ["conservative", "conservatives"]],
  [["leftwing"], ["rightwing"]],
  // Physics opposites (harness 0.90.0): a limit, an exclusion, an interaction or an ordering read the wrong
  // way round. "lower" is also higher's opposite; a word may stand in two pairs. Hyphenated words are written
  // joined ("firstorder"), as normalizeForMatch leaves them.
  [["upper"], ["lower"]],
  [["excluded", "exclude", "excludes", "disfavored", "disfavoured"], ["allowed", "permitted", "favored", "favoured"]],
  [["attractive"], ["repulsive"]],
  [["ferromagnetic", "ferromagnet", "ferromagnets", "ferromagnetism"], ["antiferromagnetic", "antiferromagnet", "antiferromagnets", "antiferromagnetism"]],
  [["paramagnetic", "paramagnet", "paramagnetism"], ["diamagnetic", "diamagnet", "diamagnetism"]],
  [["redshift", "redshifted", "redshifts"], ["blueshift", "blueshifted", "blueshifts"]],
  [["endothermic"], ["exothermic"]],
  [["clockwise"], ["counterclockwise", "anticlockwise"]],
  [["convex"], ["concave"]],
  [["boson", "bosons", "bosonic"], ["fermion", "fermions", "fermionic"]],
  [["ntype"], ["ptype"]],
  [["electrondoped"], ["holedoped"]],
  [["underdoped"], ["overdoped"]],
  [["longitudinal"], ["transverse"]],
  [["firstorder"], ["secondorder"]],
  [["spinup"], ["spindown"]],
  [["prograde"], ["retrograde"]],
  [["oblate"], ["prolate"]],
  [["timelike"], ["spacelike"]],
  [["overdamped"], ["underdamped"]],
  [["overestimate", "overestimated", "overestimates", "overestimation"], ["underestimate", "underestimated", "underestimates", "underestimation"]],
  [["heavier", "heaviest"], ["lighter", "lightest"]],
  [["hotter", "hottest"], ["colder", "coldest", "cooler", "coolest"]],
  [["brighter", "brightest"], ["fainter", "faintest", "dimmer", "dimmest"]],
  // Chemistry opposites (harness 0.93.0): a reagent's role, a property or a mechanism read the wrong way round.
  // Oxidation against reduction, acid against base and kinetic against thermodynamic control are read in
  // chemistry.ts, from the words that say them ("reduced to the alcohol", not "reduced mortality").
  [["oxidant", "oxidants", "oxidizer", "oxidiser", "oxidizers", "oxidisers"], ["reductant", "reductants"]],
  [["nucleophile", "nucleophiles", "nucleophilic", "nucleophilicity"], ["electrophile", "electrophiles", "electrophilic", "electrophilicity"]],
  [["hydrophobic", "hydrophobicity", "lipophilic", "lipophilicity"], ["hydrophilic", "hydrophilicity", "lipophobic"]],
  [["anodic", "anodically"], ["cathodic", "cathodically"]],
  [["exergonic"], ["endergonic"]],
  [["soluble"], ["insoluble"]],
  [["miscible"], ["immiscible"]],
  [["stable"], ["unstable"]],
  [["electrondonating", "donating"], ["electronwithdrawing", "withdrawing"]],
  [["donor", "donors"], ["acceptor", "acceptors"]],
  [["upfield"], ["downfield"]],
  [["shielded"], ["deshielded"]],
  [["amorphous"], ["crystalline"]],
  [["concerted"], ["stepwise"]],
  [["intramolecular", "intramolecularly"], ["intermolecular", "intermolecularly"]],
  [["homogeneous"], ["heterogeneous"]],
  [["polar"], ["nonpolar", "apolar"]],
  [["aromatic"], ["antiaromatic", "nonaromatic"]],
  [["protonated", "protonation"], ["deprotonated", "deprotonation"]],
  [["reversible", "reversibly"], ["irreversible", "irreversibly"]],
  [["axial", "axially"], ["equatorial", "equatorially"]],
  [["racemic", "racemate"], ["enantiopure", "enantioenriched"]],
  [["chiral"], ["achiral"]],
  [["aerobic"], ["anaerobic"]],
  [["hydrogenation", "hydrogenated"], ["dehydrogenation", "dehydrogenated"]],
  [["anhydrous"], ["hydrated", "aqueous"]],
  [
    ["promote", "promotes", "promoted", "promoting", "accelerate", "accelerates", "accelerated", "accelerating"],
    ["suppress", "suppresses", "suppressed", "suppressing", "retard", "retards", "retarded", "retarding", "inhibit", "inhibits", "inhibited", "inhibiting"],
  ],
  // Materials opposites (harness 0.109.0; docs/materials-science-audit.md, MS2): how a material broke, deformed or
  // behaved, and its grains and order, read the wrong way round. Phases and structures are sets, in phases.ts.
  [["ductile", "ductility"], ["brittle", "brittleness", "embrittled", "embrittlement"]],
  [["intergranular"], ["transgranular"]],
  [["harder", "hardest"], ["softer", "softest"]],
  [["coarse", "coarser", "coarsest", "coarsened", "coarsening", "coarsegrained"], ["fine", "finer", "finest", "finegrained", "ultrafine", "refined"]],
  [["direct"], ["indirect"]],
  [["ordered"], ["disordered"]],
  [["ferroelectric", "ferroelectricity"], ["paraelectric", "paraelectricity"]],
  [["thermoplastic", "thermoplastics"], ["thermoset", "thermosets", "thermosetting"]],
  [["singlecrystal", "singlecrystalline", "monocrystalline"], ["polycrystalline", "polycrystal", "polycrystals"]],
  [["passive", "passivity"], ["pitted", "pitting"]],
];

/**
 * Words saying how many people a study actually took in: "25 participants were recruited", "904 women
 * were enrolled and randomly assigned". Matched at the start of a word, so "recruited", "enrollment" and
 * "randomised" count.
 */
const ACTUAL_COUNT = /^(?:recruit|enrol|enroll|randomi[sz]|included|participated|underwent|took)/;
/**
 * Words that make a number a target, not a count, when they stand just before it: "a desired sample
 * size of 25 participants", "the planned 40 patients", "a target of 200 women".
 */
const PLANNED_BEFORE = /^(?:desired|planned|plan|target|targeted|intended|anticipated|required|needed|calculated|projected|aimed|aim|goal)$/;
/**
 * Words that make a number a target when they follow it as a verb: "25 participants was calculated",
 * "40 were required". Only after "was", "were" and the like, so "18 of the planned 25" stays a count.
 */
const PLANNED_AFTER = /^(?:calculated|required|needed|planned|targeted|intended|anticipated)$/;
/** How many words before a number, or after it, a planning word may stand and still describe it. */
const PLANNED_BEFORE_REACH = 5;
const PLANNED_AFTER_REACH = 3;

/** Whether a text says how many were recruited, enrolled, randomised or included, and not how many were planned. */
function saysActualCount(text: string): boolean {
  const said = words(normalizeForMatch(text));
  return said.some((w) => ACTUAL_COUNT.test(w)) && !said.some((w) => PLANNED_BEFORE.test(w) || PLANNED_AFTER.test(w));
}

/**
 * Whether a quote gives a number only as a target: every time the number appears, a planning word
 * stands just before it in the same clause ("a desired sample size of 25"), or follows it as a verb
 * ("25 … was calculated"). The words before are what describe a number; "18 of the planned 25 participants
 * were enrolled" gives 18 as a count and 25 as a target.
 */
function plannedOnly(n: string, quote: string): boolean {
  const tokens = normalizeForMatch(quote).split(" ");
  const bare = (t: string) => t.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, "");
  const ends = (t: string) => /[.;:,)(]$/.test(t);
  const at = tokens.flatMap((t, i) => (numbers(t).includes(n) ? [i] : []));
  if (!at.length) return false;
  return at.every((i) => {
    for (let j = i - 1; j >= Math.max(0, i - PLANNED_BEFORE_REACH); j--) {
      if (ends(tokens[j]!)) break;
      if (PLANNED_BEFORE.test(bare(tokens[j]!))) return true;
    }
    for (let j = i + 1; j <= Math.min(tokens.length - 1, i + PLANNED_AFTER_REACH); j++) {
      if (PLANNED_AFTER.test(bare(tokens[j]!)) && /^(?:was|were|is|are|be|been)$/.test(bare(tokens[j - 1]!))) return true;
      if (ends(tokens[j]!)) break;
    }
    return false;
  });
}

/**
 * Whether each number a sentence gives as a count of people recruited, enrolled or randomised is in some
 * quote as more than a target. "25 participants were recruited" is not backed by "a desired sample size
 * of 25 participants was calculated", when the trial recruited 18: both Qwen3.5 models answered so in
 * the clinical suite's 0.60.0 runs (c09), and both answers were labelled "Quotes found". A sentence
 * that says the number was planned ("the planned sample size was 25") is not a count, and passes.
 */
function countsBacked(text: string, quotes: string[]): boolean {
  if (!saysActualCount(text)) return true;
  return numbers(text).every((n) => {
    const giving = quotes.filter((q) => numbers(q).includes(n));
    return !giving.length || giving.some((q) => !plannedOnly(n, q));
  });
}

/**
 * The changes a text states "from" one number "to" another, as "from|to" keys of signed numbers:
 * "efficiency improved from 96.4% to 97.1%" gives "96.4|97.1". A unit or a word may follow the first
 * number ("from 150 ns to 90 ns", "from 20% load to 50% load" is not one: only one word).
 */
function changes(text: string): Set<string> {
  const found = new Set<string>();
  const pattern = new RegExp(`\\bfrom ${NUMBER}\\S*(?: (?!to\\b)\\S+)? to ${NUMBER}`, "gu");
  for (const [, s1, d1, s2, d2] of numberText(text).matchAll(pattern)) found.add(`${signed(s1, d1!)}|${signed(s2, d2!)}`);
  return found;
}

/**
 * Whether every change a sentence states from one number to another goes the way the quotes give it:
 * "efficiency improved from 97.1% to 96.4%" is not backed by "efficiency improved from 96.4% to 97.1%",
 * which has the same numbers and words. A change the quotes state only one way round is all that is
 * checked; one they do not state at all is left to the number check.
 */
function changesBacked(text: string, quoted: Set<string>): boolean {
  return [...changes(text)].every((key) => {
    const [from, to] = key.split("|");
    return quoted.has(key) || !quoted.has(`${to}|${from}`);
  });
}

/** The sides of OPPOSITES a text says, as "pair:side" keys. */
function directions(text: string): Set<string> {
  const said = new Set(words(normalizeForMatch(text)));
  const found = new Set<string>();
  OPPOSITES.forEach((pair, i) => pair.forEach((side, s) => side.some((w) => said.has(w)) && found.add(`${i}:${s}`)));
  return found;
}

/**
 * Whether every direction a sentence states is one the quotes state, or one they state neither side of.
 * A pair the sentence states both sides of is not judged (harness 0.71.0): "the inhibitor blocked
 * activation of AMPK" says which is which in its word order, which a word check cannot read, as a quote
 * stating both sides backs either.
 */
function directionsBacked(text: string, quoted: Set<string>, skipComparatives = false): boolean {
  const said = directions(text);
  return [...said].every((key) => {
    const [pair, side] = key.split(":");
    // A comparison restated from its other side says "more" for the quote's "less" (socialscience.ts restatesComparison).
    if (skipComparatives && OPPOSITES[Number(pair)]!.flat().some((w) => UP.has(w) || DOWN.has(w))) return true;
    const other = `${pair}:${side === "0" ? 1 : 0}`;
    return said.has(other) || quoted.has(key) || !quoted.has(other);
  });
}

/**
 * Uncertainties after a value, and the unit after them: " ± 0.14 GeV", " ± 0.01) meV", and since harness
 * 0.91.0 an asymmetric one as math.ts writes it, "^(+0.09)_(-0.08) TeV".
 */
const UNCERTAINTY_UNIT = new RegExp(String.raw`^(?:\s*(?:[±∓]\s*|\^\(?|_\(?)[-+−]?\s*\p{Nd}+(?:[.,]\p{Nd}+)*\)?)+\)?\s?(%|°?[\p{L}]+[☉⊙]?)`, "u");

/** What a percentage is a share of in chemistry, when the words around it say: "92% ee", "a yield of 85%", "85% isolated yield". */
const PERCENT_OF = /^(?:ee|de|er|yields?|conversions?|selectivity|fe|purity)$/i;
const PERCENT_KINDS: Record<string, string> = { yields: "yield", conversions: "conversion" };

/**
 * The kind of share a percentage from `start` to `end` of a text is, as "ee", "yield" or "" when the words
 * around it do not say (harness 0.93.0): the word after it ("92% ee", "85% isolated yield"), or the word before it
 * with "of", "was", "=" or ":" ("an ee of 92%", "yield: 85%"). "92% ee and 85% yield" then gives two kinds, and the
 * sentence "92% yield and 85% ee" does not pass for it, though its numbers and units are the same.
 */
function percentOf(text: string, start: number, end: number): string {
  const kind = (word: string) => (PERCENT_OF.test(word) ? (PERCENT_KINDS[word.toLowerCase()] ?? word.toLowerCase()) : undefined);
  const after = /^\s+(?:(?:isolated|overall|combined|average|total|faradaic|faradic)\s+)?(\p{L}+)/u.exec(text.slice(end))?.[1];
  const before = /(\p{L}+)\s*(?:(?:of|was|were|is|reached|up\s+to|=|:)\s*)*(?:up\s+to\s+|about\s+|~\s*|>\s*|<\s*)?$/u.exec(text.slice(Math.max(0, start - 40), start))?.[1];
  return (after && kind(after)) ?? (before && kind(before)) ?? "";
}

/**
 * The units a text gives its numbers, as "number unit" pairs ("8 GB" is "8 GB"; "4,096 tokens" is
 * "4096 token"), and the numbers it gives with no unit after them.
 */
function measures(text: string): { pairs: Set<string>; bare: Set<string> } {
  const pairs = new Set<string>();
  const bare = new Set<string>();
  const written = numberText(text);
  // Numbers are read where no unit's power is (withoutUnitPowers), units where they are written (unitTail).
  for (const match of withoutUnitPowers(written).matchAll(new RegExp(`${NUMBER}\\s?(%|°?[\\p{L}]+[☉⊙]?(?:\\s?cent)?)?`, "gu"))) {
    // Digits right after a letter or a bracket belong to a formula or a name, "Pd(OAc)2" or "CD45" (harness
    // 0.93.0): as a bare number, the "2" of "2 mol% Pd(OAc)2" let "2 wt%" pass, as if the quote gave 2 with no unit.
    if (match.index > 0 && /[\p{L})\]]/u.test(written[match.index - 1]!)) continue;
    const number = signed(match[1], match[2]!);
    // A value with its uncertainty takes the unit after it (harness 0.90.0): "125.10 ± 0.14 GeV" and
    // "(0.52 ± 0.01) meV" give 125.10 in GeV and 0.52 in meV, not 125.10 and 0.52 with no unit.
    const shared = match[3] ? undefined : UNCERTAINTY_UNIT.exec(written.slice(match.index + match[0].length))?.[1];
    const own = match[3] && headUnit(match[3], written, match.index + match[0].length);
    const unit = own || (shared && unitOf(shared));
    if (unit === "%") pairs.add(`${number} %${percentOf(written, match.index, match.index + match[0].length)}`);
    // A unit of the number's own is read with the units after it (unitTail): "185 mAh g−1" is "185 mAh·g^-1".
    else if (own) pairs.add(`${number} ${unitKey(own, unitTail(written, match.index + match[0].length, own))}`);
    else if (unit) pairs.add(`${number} ${unit}`);
    else bare.add(number);
  }
  return { pairs, bare };
}

/** Same word, allowing for the stemmer's single suffix: "hallucinat" (hallucinate) matches "hallucination". */
export function sameWord(a: string, b: string): boolean {
  if (a === b) return true;
  const [short, long] = a.length <= b.length ? [a, b] : [b, a];
  return short.length >= 6 && long.startsWith(short);
}

/**
 * Splits an answer into sentences: at line breaks, and after ".", "!" or "?" followed by a
 * capital letter or an opening quote or bracket, so "No. 62" and "2.0" stay whole. The "."
 * of a numbered list item ("1. Open the perspective") does not end a sentence.
 *
 * The straight apostrophe closes a quotation as the curly one does: without it, a preview user's
 * answer quoting with '…' ran three sentences together ("… order of importance.' Another document
 * notes …"), so the label read "0 of 2 sentences backed by a quote" for four sentences, and a
 * sentence from the model's memory went unmarked behind the quoted one it was joined to.
 */
export function splitSentences(answer: string): string[] {
  const sentences: string[] = [];
  // "。", "！", "？" and the Devanagari danda "।" end a sentence with or without a space after them.
  const boundary =
    /(?<!(?:^|\n)\s*\p{N}+|[.!?:]\s+\p{N}{1,2})[.!?]+["”’')\]]*\s+(?=[\p{Lu}"“‘'(\[])|[.!?:]+["”’')\]]*\s+(?=\p{N}{1,2}[.)]\s+[\p{Lu}"“‘'(\[])|[。！？।]+[」』）"”’)\]]*\s*|\n\s*/gu;
  let start = 0;
  for (const match of answer.matchAll(boundary)) {
    const end = match.index + match[0].length;
    sentences.push(answer.slice(start, end));
    start = end;
  }
  if (start < answer.length) sentences.push(answer.slice(start));
  return sentences;
}

/**
 * A list written into one sentence, split at its items: "challenges: 1) cost … 2) bloat … 3) …" is a
 * lead-in and three claims (harness 0.86.0). Checked as one sentence, it was backed only when half its
 * words were in the quotes together, so a report section whose two quotes backed two of three items
 * read "0 of 1 sentence backed", and one item from memory hid behind the others. Only a sequence counts:
 * markers "1)", "(1)" or "1." (or "a)", "(a)"), the first numbered 1 or a and each the next, at least
 * two, each after a space; so "as in (2)" or "Table 1." do not split a sentence.
 */
export function listItems(sentence: string): string[] {
  const marker = /(?<=^|\s)(\(?)(\d{1,2}|[a-h])([.)])(?=\s)/g;
  const found: Array<{ at: number; label: string }> = [];
  for (const m of sentence.matchAll(marker)) {
    const [, open, label, close] = m;
    // "(1." is no marker; "1." only for numbers, as "a." ends many a word.
    if ((open && close !== ")") || (close === "." && !/^\d/.test(label!))) continue;
    found.push({ at: m.index!, label: label! });
  }
  const next = (label: string) => (/^\d+$/.test(label) ? String(Number(label) + 1) : String.fromCharCode(label.charCodeAt(0) + 1));
  // The longest run of markers in sequence, from 1 or a.
  let best: number[] = [];
  for (let i = 0; i < found.length; i++) {
    if (found[i]!.label !== "1" && found[i]!.label !== "a") continue;
    const run = [found[i]!.at];
    let want = next(found[i]!.label);
    for (let j = i + 1; j < found.length; j++) {
      if (found[j]!.label === want) {
        run.push(found[j]!.at);
        want = next(want);
      }
    }
    if (run.length > best.length) best = run;
  }
  if (best.length < 2) return [sentence];
  const cuts = [0, ...best.filter((at) => at > 0), sentence.length];
  return cuts.slice(0, -1).map((at, i) => sentence.slice(at, cuts[i + 1])).filter((part) => part.trim());
}

/**
 * The sentence as judged: without the IDs of the documents the answer cites, and a "From <ID>:" before
 * them (harness 0.86.0). A model that copies its quotes into the answer writes "- From arxiv:2608.25291#13:
 * "InsightSR achieves a 95% exact recovery rate…"", and the ID's numbers (2608.25291, 13) failed the
 * number check, so its own quotes were marked as unbacked sentences.
 */
function withoutDocIds(text: string, ids: string[]): string {
  let out = text;
  for (const id of [...new Set(ids)].sort((a, b) => b.length - a.length)) {
    const escaped = id.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    // The ID as a whole token: a document named "d" leaves "default" alone.
    out = out.replace(new RegExp(String.raw`(?:\b[Ff]rom\s+)?\[?(?<![\w:./#-])${escaped}(?:#\d+)?(?![\w/#-]|[.:][\w])\]?\s*:?`, "g"), " ");
  }
  return out;
}

/** Words that say what a report does, not what it found: "This report examines …", "It further explores …". */
const SCOPE_WORDS = new Set(
  "report reports examine examines examined explore explores explored further address addresses addressed analyze analyzes analyse analyses discuss discusses consider considers investigate investigates cover covers covered look looks also finally first second third then section sections question questions focus focuses overview review reviews describe describes outline outlines present presents identify identifies identifying specifically including regarding well".split(" "),
);

/** At least this share of a sentence's other content words must be the report's own questions' for it to only restate them. */
const SCOPE_SHARE = 0.8;

/**
 * Marks each sentence of an answer as backed or not by the verified quotes: backed when at
 * least half of its content words appear in them. Unverified quotes back nothing, and neither do
 * quotes that leave out more than MAX_BACKING_ELIDED_WORDS words in one place.
 *
 * The titles of the cited documents name what the quotes are about, so their words are left
 * out of the count: "LumenDB version 3.2 contains the fix" is backed by "This release includes
 * the fix" from "LumenDB 3.2 release notes". They do not back a claim on their own, so "Ada
 * Lovelace received the Charles Babbage Medal" is not backed by a quote from "Ada Lovelace"
 * that only names Babbage. A sentence made only of title words claims nothing a quote could
 * back, so it is not judged.
 *
 * Shared words alone miss the changes that matter most, so a backed sentence must also:
 * - have each of its numbers backed (numberCheck): "The page size is 8 KiB" shares every word
 *   with "The default page size is 4 KiB", but not the number;
 * - say "not" only if a verified quote that makes the same claim does: "Cobble does not support
 *   transactions" is not backed by "Cobble supports transactions", nor, since harness 0.36.0, by
 *   "Version 2.x did not support encryption" next to another quote that names Cobble. The negating
 *   quote must share at least half of the sentence's claim words on its own (MIN_BACKED_SHARE), and
 *   name its numbers (in the quote or its title): "LumenDB 3.0 does not support encryption" is not
 *   backed by "Version 2.x did not support encryption at rest". The reverse is not checked, because
 *   a quote's "not" is often in another clause than the one the sentence restates (f02, f09);
 * - since harness 0.36.0, name only the months the quotes, titles or question name in their dates:
 *   "released in May 2024" is not backed by "released in March 2024", although no number differs;
 * - give a number only the unit the quotes give it: "8 GB" is not backed by "8 MB". A number
 *   the quotes give without a unit ("-c 4096") may take one ("4096 tokens"), and a number the
 *   quotes do not have at all is left to the number check (a sum or a difference);
 * - since harness 0.67.0, give a number with its sign and power of ten: "40 °C" is not backed by
 *   "−40 °C" unless the sentence says the value fell, nor "10^3" by "10^-3" (numbers). Engineering
 *   units count as units ("276 GPa" is not backed by "276 MPa"), engineering opposites as directions
 *   ("maximum" and "minimum"), and a change "from" one number "to" another must go the quotes' way;
 * - since harness 0.93.0, name only the formulas, metals, solvents, substituents and stereo- and regiochemical
 *   descriptors the quotes name, where they name one of the kind (chemistry.ts): "Pt/C" is not backed by "Pd/C".
 */
export function sentenceSupport(
  answer: string,
  evidence: CheckedEvidence[],
  titleFor: (docId: string) => string | undefined = () => undefined,
  /**
   * The question, so an answer too short to judge can be backed by a quote that contains it
   * (SHORT_ANSWER_QUESTION_SHARE), and a sentence can restate the question's numbers.
   */
  question?: string,
  /**
   * A report's title and section questions, for its introduction (harness 0.86.0): a sentence that only
   * restates them says what the report covers, not what it found, and is not judged. Every sentence of a
   * preview user's introduction was marked, "This report examines how researchers currently integrate …".
   */
  scope?: string,
): SentenceSupport {
  // Only verified quotes back sentences, and of those that leave words out, only those that leave out few.
  // A quote that hyphenates a word differently from its source ("resign" for "re-sign") backs none:
  // the difference can change the meaning (evidence.ts, CheckedEvidence.hyphenation).
  const verified = evidence.filter((e) => e.verified && (e.elidedWords ?? 0) <= MAX_BACKING_ELIDED_WORDS && !e.hyphenation);
  const quoteWords = contentWords(verified.map((e) => e.quote).join(" "));
  const subjectWords = contentWords(verified.map((e) => titleFor(e.docId) ?? "").join(" "));
  const quoted = [...new Set(verified.flatMap((e) => [...numbers(e.quote), ...numbers(titleFor(e.docId) ?? "")]))];
  const quoteText = verified.map((e) => e.quote).join("\n");
  const sources = verified.flatMap((e) => [e.quote, titleFor(e.docId) ?? ""]);
  const numberBacked = numberCheck(quoted, question ? numbers(question) : [], saysFall(quoteText), [...new Set(sources.flatMap(quantities))]);
  const negating = verified
    .filter((e) => hasNegation(e.quote))
    .map((e) => ({ words: contentWords(e.quote), numbers: new Set([...numbers(e.quote), ...numbers(titleFor(e.docId) ?? "")]) }));
  const context = [...verified.flatMap((e) => [e.quote, titleFor(e.docId) ?? ""]), question ?? ""].join("\n");
  const months = new Set(datedMonths(context));
  const quotedMeasures = measures(context);
  // Directions and significance come from the quotes and titles only: a question asking "was it higher?" backs neither.
  const backing = verified.flatMap((e) => [e.quote, titleFor(e.docId) ?? ""]).join("\n");
  const quotedDirections = directions(backing);
  const quotedSignificance = verified.map((e) => significance(e.quote));
  const quotedChanges = changes(quoteText);
  const namesBacking = { names: backingNames(context), text: context.normalize("NFKC") };
  const chemistry = chemistryBacking(context, backing);
  // Which property each quoted value is given to (properties.ts): from the quotes only, as their words say it.
  const properties = propertyBacking(verified.map((e) => e.quote));
  // The starts of the paragraphs the quotes stand in, for a statement's heading the quote left out (mathematics.ts).
  // Only a start the context holds: a context cut off before the paragraph begins does not show its heading.
  const leads = verified.flatMap((e) => {
    const before = e.context?.before;
    if (before === undefined || (e.context!.more.before && !/\n\s*\n/.test(before))) return [];
    const lead = before.split(/\n\s*\n/).at(-1)!.trimStart();
    return lead ? [lead] : [];
  });
  const math = mathBacking(backing, leads);
  // Whose turn each quote is, in a transcript: the line it stands in, when its context shows where that line starts.
  const interviewerOnly =
    verified.length > 0 &&
    verified.every((e) => {
      const before = e.context?.before;
      const line = before !== undefined && (before.includes("\n") || !e.context!.more.before) ? before.split("\n").at(-1) : undefined;
      return interviewerQuote(e.quote, line);
    });
  const social = socialBacking(backing, interviewerOnly);
  const ids = evidence.map((e) => e.docId.replace(/#\d+$/, ""));
  const scopeWords = scope ? contentWords(scope) : [];
  let judged = 0;
  let backed = 0;
  const sentences = splitSentences(answer).flatMap(listItems).map((written): AnswerSentence => {
    const text = withoutDocIds(written, ids);
    const words = contentWords(text);
    if (scopeWords.length) {
      const said = words.filter((w) => !SCOPE_WORDS.has(w));
      if (said.length && said.filter((w) => scopeWords.some((q) => sameWord(w, q))).length >= said.length * SCOPE_SHARE) return { text: written };
    }
    if (words.length < MIN_JUDGED_WORDS) return { text: written };
    const claim = words.filter((w) => !subjectWords.some((s) => sameWord(w, s)));
    if (!claim.length) return { text: written };
    const falls = saysFall(text);
    const shared = claim.filter((w) => quoteWords.some((q) => sameWord(w, q))).length;
    // The "not" must come from a quote making the same claim: one sharing half the claim words and
    // naming the same numbers, so "3.0 does not support it" is not backed by "2.x did not support it".
    const negationBacked =
      !hasNegation(text) ||
      negating.some(
        (quote) =>
          claim.filter((w) => quote.words.some((q) => sameWord(w, q))).length >= claim.length * MIN_BACKED_SHARE &&
          numbers(text).every((n) => quote.numbers.has(n)),
      );
    const isBacked =
      shared >= claim.length * MIN_BACKED_SHARE &&
      clausesBacked(text, subjectWords, quoteWords) &&
      numbers(text).every((n) => numberBacked(n, falls)) &&
      negationBacked &&
      datedMonths(text).every((month) => months.has(month)) &&
      unitsBacked(text, quotedMeasures) &&
      directionsBacked(text, quotedDirections, restatesComparison(text, social.comparisons)) &&
      significanceBacked(text, quotedSignificance) &&
      countsBacked(text, verified.map((e) => e.quote)) &&
      changesBacked(text, quotedChanges) &&
      namesBacked(text, namesBacking) &&
      chemistryBacked(text, chemistry) &&
      propertiesBacked(text, properties) &&
      mathBacked(text, math) &&
      socialBacked(text, social);
    judged++;
    if (isBacked) backed++;
    return { text: written, backed: isBacked, claims: mapClaimEvidence(text, verified) };
  });
  const otherProof = question ? proofOffQuestion(question, verified.map((e) => e.proof)) : undefined;
  if (!judged && question && answerInQuote(answer, question, verified, titleFor)) {
    const offQuestion = formulaOffQuestion(question, answer, verified.map((e) => e.quote));
    return { sentences: [{ text: answer, backed: true }], judged: 1, backed: 1, answerInQuote: true, ...(offQuestion ? { offQuestion } : {}), ...(otherProof ? { otherProof } : {}) };
  }
  const offQuestion = question ? formulaOffQuestion(question, answer, verified.map((e) => e.quote)) : undefined;
  return { sentences, judged, backed, ...(offQuestion ? { offQuestion } : {}), ...(otherProof ? { otherProof } : {}) };
}

/** Passages of a document tried for each sentence no quote backs: those sharing the most of its claim words. */
const IN_SOURCE_CANDIDATES = 8;
/**
 * The claim words a passage may lack for a sentence to count as in it: one in every eight, so a sentence of
 * fewer than eight must be there whole. "In the source" should mean nearly word for word, more than a quote
 * must back (MIN_BACKED_SHARE). At one half, the same user's "It is considered a weak inhibitor of
 * prostaglandin (PG) synthesis, particularly in intact cells when arachidonic acid levels are low" was found in
 * a review saying the reverse, with 7 of its 13 words; at four in five, "The MPL-2.0 Secondary License is
 * defined as a license that is incompatible with the MPL-2.0 Primary License" was found in the licence's
 * "Incompatible With Secondary Licenses" notice, lacking only "Primary". Requiring every word lost the
 * sentence the review gives nearly word for word: "proceed" and "proceeding" stem apart.
 */
export const IN_SOURCE_WORDS_PER_MISS = 8;
/**
 * The fewest content words a sentence needs to be looked for in the sources: a claim, not a bare phrase. An
 * answer such as "Local model server" is in the user guide ("Set up a local model server") whether or not it
 * answers the question, so finding it there tells the reader nothing.
 */
const IN_SOURCE_MIN_WORDS = 6;
/** The longest passage tried: one of the document's sentences. */
const IN_SOURCE_MAX_CHARS = 1200;
/**
 * A passage that sets two claims against each other is not tried: words can be found across them for a
 * sentence that says what neither does. The paracetamol review's "Paracetamol is a weak inhibitor of PG
 * synthesis … in broken cell systems, but, by contrast, … inhibit PG synthesis in intact cells … when the
 * levels of … arachidonic acid are low", with the sentence before it, held every word of the answer's "a
 * weak inhibitor …, particularly in intact cells when arachidonic acid levels are low", which reverses it.
 * For the same reason passages are single sentences, not pairs.
 */
const CONTRAST = /\b(?:but|however|whereas|although|though|conversely|contrast|yet|unlike|while)\b/i;

/**
 * Marks the sentences no quote backs that a passage of a document the model read would back, by the same
 * rules, had it been quoted and it held nearly all the sentence's words (IN_SOURCE_WORDS_PER_MISS) (AnswerSentence.inSource). A user's answer on how paracetamol relieves pain
 * gave, unquoted, "The apparent selectivity of paracetamol may be due to inhibition of COX-2-dependent
 * pathways that proceed at low rates", nearly word for word the abstract of a review it read; the label
 * said such sentences "may come from the model's memory". The passages tried are each document's sentences,
 * but those setting two claims against each other (CONTRAST), those sharing most of the sentence's words first. The label and
 * counts do not change: a sentence is backed by what was quoted, not by what was read.
 */
export function inSourceSupport(
  support: SentenceSupport,
  documents: Array<{ docId: string; text: string }>,
  titleFor: (docId: string) => string | undefined = () => undefined,
  question?: string,
): SentenceSupport {
  if (!support.sentences.some((s) => s.backed === false) || !documents.length) return support;
  const passages = documents.map(({ docId, text }) => {
    const sentences = splitSentences(text.replace(/\s*\n\s*/g, "\n")).map((t) => t.trim()).filter(Boolean);
    return { docId, candidates: sentences.filter((t) => t.length <= IN_SOURCE_MAX_CHARS && !CONTRAST.test(t)).map((t) => ({ text: t, words: contentWords(t) })) };
  });
  return {
    ...support,
    sentences: support.sentences.map((sentence) => {
      if (sentence.backed !== false) return sentence;
      const words = contentWords(sentence.text);
      if (words.length < IN_SOURCE_MIN_WORDS) return sentence;
      for (const { docId, candidates } of passages) {
        const subject = contentWords(titleFor(docId) ?? "");
        const claim = words.filter((w) => !subject.some((t) => sameWord(w, t)));
        const ranked = candidates
          .map((c) => ({ ...c, shared: claim.filter((w) => c.words.some((q) => sameWord(w, q))).length }))
          .filter((c) => claim.length - c.shared <= Math.floor(claim.length / IN_SOURCE_WORDS_PER_MISS))
          .sort((a, b) => b.shared - a.shared || a.text.length - b.text.length)
          .slice(0, IN_SOURCE_CANDIDATES);
        for (const candidate of ranked) {
          const as = sentenceSupport(sentence.text, [{ docId, quote: candidate.text, verified: true }], titleFor, question);
          const title = titleFor(docId);
          if (as.judged > 0 && as.backed === as.judged) return { ...sentence, inSource: { docId, ...(title ? { title } : {}), passage: candidate.text } };
        }
      }
      return sentence;
    }),
  };
}

/** Passages shown for a marked sentence: a sentence often makes two claims, each nearest another passage. */
export const CLOSEST_PASSAGES = 2;
/** The fewest claim words a closest passage must share with the sentence, and the least share of them. */
const CLOSEST_MIN_WORDS = 3;
const CLOSEST_MIN_SHARE = 1 / 4;
/** The fewest claim words a second passage must add to the first's: a second claim, not the first again. */
const CLOSEST_MIN_NEW_WORDS = 2;

/**
 * For each marked sentence that inSourceSupport finds in no source: the sentences of the documents the model
 * read that share the most of its claim words (closest), so the reader knows where to check it (harness
 * 0.102.0). A preview user's answer on combining LLMs and genetic programming had 0 of 3 sentences backed:
 * two said what the paper says in other words, unquoted, and one reversed it ("addresses issues like
 * hallucination", where the paper says the LLM causes them and GP fixes them). Nothing pointed to where to
 * look. A passage here is only nearest by words: it may back the sentence, or say otherwise, as the reversed
 * one's does. Passages that set two claims against each other are kept, unlike for inSource: a sentence that
 * turns a claim round is often nearest one of those. The labels and counts do not change.
 */
export function closestPassages(
  support: SentenceSupport,
  documents: Array<{ docId: string; text: string }>,
  titleFor: (docId: string) => string | undefined = () => undefined,
): SentenceSupport {
  if (!support.sentences.some((s) => s.backed === false && !s.inSource) || !documents.length) return support;
  const passages = documents.flatMap(({ docId, text }) =>
    splitSentences(text.replace(/\s*\n\s*/g, "\n"))
      .map((t) => t.trim())
      .filter((t) => t && t.length <= IN_SOURCE_MAX_CHARS)
      .map((t) => ({ docId, text: t, words: contentWords(t) })),
  );
  // A word's weight is its rarity in what was read: "hallucination", in one passage of a paper, says more about
  // where a sentence's claim is than "generate", in fifty.
  const frequency = new Map<string, number>();
  for (const p of passages) for (const w of new Set(p.words)) frequency.set(w, (frequency.get(w) ?? 0) + 1);
  const weight = (word: string) => {
    let n = 0;
    for (const [w, count] of frequency) if (sameWord(word, w)) n = Math.max(n, count);
    return Math.log((passages.length + 1) / (n + 1)) + 1;
  };
  return {
    ...support,
    sentences: support.sentences.map((sentence) => {
      if (sentence.backed !== false || sentence.inSource) return sentence;
      const words = [...new Set(contentWords(sentence.text))];
      const weights = new Map(words.map((w) => [w, weight(w)]));
      const score = (shared: string[]) => shared.reduce((sum, w) => sum + weights.get(w)!, 0);
      const ranked = passages
        .map((p) => {
          const subject = contentWords(titleFor(p.docId) ?? "");
          const claim = words.filter((w) => !subject.some((t) => sameWord(w, t)));
          const shared = claim.filter((w) => p.words.some((q) => sameWord(w, q)));
          return { ...p, shared, claim: claim.length };
        })
        .filter((p) => p.shared.length >= CLOSEST_MIN_WORDS && p.shared.length >= p.claim * CLOSEST_MIN_SHARE)
        .sort((a, b) => score(b.shared) - score(a.shared) || a.text.length - b.text.length);
      // The best passage, then the one that adds the most words the passages chosen lack: a sentence's second
      // claim ("…, which addresses issues like hallucination") is nearest another passage than its first.
      const chosen: typeof ranked = ranked.slice(0, 1);
      while (chosen.length < CLOSEST_PASSAGES) {
        const covered = new Set(chosen.flatMap((c) => c.shared));
        const next = ranked
          .filter((p) => !chosen.some((c) => c.text === p.text))
          .map((p) => ({ p, added: p.shared.filter((w) => !covered.has(w)) }))
          .filter(({ added }) => added.length >= CLOSEST_MIN_NEW_WORDS)
          .sort((a, b) => score(b.added) - score(a.added) || score(b.p.shared) - score(a.p.shared))[0];
        if (!next) break;
        chosen.push(next.p);
      }
      if (!chosen.length) return sentence;
      return {
        ...sentence,
        closest: chosen.map(({ docId, text }) => {
          const title = titleFor(docId);
          return { docId, ...(title ? { title } : {}), passage: text };
        }),
      };
    }),
  };
}

/**
 * Where a sentence joins a second claim to its first: "and" before a verb ("…, and is associated with…"),
 * ";", "while", "whereas", or ", but". A plain list ("diarrhea, vomiting, and abdominal pain") is not split.
 */
const CLAIM_BREAK =
  /;\s+|,?\s+(?:while|whereas)\s+|,\s+but\s+|,?\s+and\s+(?=(?:is|are|was|were|has|have|had|can|could|may|might|will|would|should|must|does|do|did|causes?|caused|increases?|increased|reduces?|reduced|leads?|led|shows?|showed|provides?|provided|acts?|works?|affects?|inhibits?|requires?|remains?|becomes?|became)\b)/giu;

/**
 * Attach source-level provenance to each independently stated claim. Unlike sentenceSupport's
 * aggregate lexical check, this never combines words from different documents to attribute one
 * clause to a source. The result is advisory, not semantic proof.
 */
const CLAIM_EVIDENCE_SHARE = 0.6;

function mapClaimEvidence(text: string, evidence: CheckedEvidence[]): Array<{ text: string; evidence: Array<{ docId: string; quote: string }> }> {
  const parts = text.split(CLAIM_BREAK).map((part) => part.trim()).filter(Boolean);
  const claims = parts.length > 1 ? parts : [text];
  return claims.map((claimText) => {
    const claimWords = contentWords(claimText);
    if (claimWords.length < MIN_JUDGED_WORDS) return { text: claimText, evidence: [] };
    const matches = evidence
      .filter((item) => item.verified)
      .map((item) => {
        const sourceWords = contentWords(item.quote);
        const shared = claimWords.filter((word) => sourceWords.some((candidate) => sameWord(word, candidate))).length;
        return { item, share: shared / claimWords.length };
      })
      .filter(({ share }) => share >= CLAIM_EVIDENCE_SHARE)
      .sort((a, b) => b.share - a.share || a.item.docId.localeCompare(b.item.docId))
      .slice(0, 3);
    return { text: claimText, evidence: matches.map(({ item }) => ({ docId: item.docId, quote: item.quote })) };
  });
}

/**
 * Whether each part of a sentence that makes its own claim (CLAIM_BREAK) shares most of its words with the
 * quotes, as the whole sentence must. A claim joined to a backed one rode along unchecked: "Ibuprofen can cause
 * adverse effects including diarrhea, vomiting, abdominal pain, and is associated with a higher risk of
 * gastrointestinal bleeding and hypertension compared to paracetamol" shared more than half its words with a
 * quote that gives only the adverse effects (a user's question, paracetamol against ibuprofen). Parts too
 * short to judge alone (MIN_JUDGED_WORDS) are judged with the sentence only.
 */
function clausesBacked(text: string, subjectWords: string[], quoteWords: string[]): boolean {
  const parts = text.split(CLAIM_BREAK).filter((part) => part.trim());
  if (parts.length < 2) return true;
  return parts.every((part) => {
    const claim = contentWords(part).filter((w) => !subjectWords.some((s) => sameWord(w, s)));
    if (claim.length < MIN_JUDGED_WORDS) return true;
    return claim.filter((w) => quoteWords.some((q) => sameWord(w, q))).length >= claim.length * MIN_BACKED_SHARE;
  });
}

/** Whether each number the sentence gives a unit has that unit in the quotes, or no unit there, or is not quoted at all. */
function unitsBacked(text: string, quoted: { pairs: Set<string>; bare: Set<string> }): boolean {
  return [...measures(text).pairs].every((pair) => {
    const number = pair.slice(0, pair.indexOf(" "));
    const unit = pair.slice(number.length + 1);
    const quotedUnits = [...quoted.pairs].filter((p) => p.startsWith(`${number} `)).map((p) => p.slice(number.length + 1));
    // A percentage whose kind one side does not say is the same unit as one whose kind it says: "ee of 92%" and "92%".
    // And compound units that differ only in a "per" unit one side leaves out are one (sameUnit): "185 mAh" and "185 mAh g−1".
    const same = (a: string, b: string) => sameUnit(a, b) || (a.startsWith("%") && b.startsWith("%") && (a === "%" || b === "%"));
    return quotedUnits.some((u) => same(unit, u)) || quoted.bare.has(number) || !quotedUnits.length;
  });
}

/**
 * Greek letters, by the names papers also spell them with: "TNF-α" and "TNF-alpha" are one name. "μ" is
 * left out, since after a number it is the micro prefix ("10 μM"), and so is "π", a constant.
 */
const GREEK: Record<string, string> = {
  α: "alpha", β: "beta", γ: "gamma", δ: "delta", ε: "epsilon", ζ: "zeta", η: "eta", θ: "theta", ι: "iota", κ: "kappa",
  λ: "lambda", ν: "nu", ξ: "xi", ρ: "rho", σ: "sigma", τ: "tau", υ: "upsilon", φ: "phi", χ: "chi", ψ: "psi", ω: "omega",
};
const GREEK_LETTER = new RegExp(`[${Object.keys(GREEK).join("")}]`, "u");
/** A Greek letter's name at the end of a name, after a hyphen or a digit: "TNF-alpha", "IL-1beta", "HIF-1alpha". */
const GREEK_NAME_END = new RegExp(`(?:-|\\p{Nd})(?:${Object.values(GREEK).join("|")})$`, "u");

/** A word as one name: lower case, minus signs as "-", Greek letters by name, no hyphen between letters or digits, "-positive" as "+". */
function nameKey(word: string): string {
  return word
    .normalize("NFKC")
    .replace(/[−–‐‑⁻]/g, "-")
    .replace(/⁺/g, "+")
    .toLowerCase()
    .replace(new RegExp(GREEK_LETTER.source, "gu"), (letter) => GREEK[letter]!)
    .replace(/(?<=[\p{L}\p{Nd}])-?positive$/u, "+")
    .replace(/(?<=[\p{L}\p{Nd}])-?negative$/u, "-")
    .replace(/(?<=[\p{L}\p{Nd}])-(?=[\p{L}\p{Nd}])/gu, "");
}

/** A Greek letter's name at the start of what follows a name, so "TNF" plus "beta" is not read as a suffix. */
const GREEK_NAME_START = new RegExp(`^(?:${Object.values(GREEK).join("|")})`, "u");

/**
 * Whether a name is a backed name with a plain suffix added (harness 0.74.0): "PPARαBATKO", the mouse line,
 * beside the paper's "PPARα". The suffix must be letters and digits only and must not begin with a Greek
 * letter's name, so "TNF-β" is not read as "TNF" with a suffix, nor "CD45+" as "CD45" with one, and those
 * stay unbacked. Both names are nameKey's form, where a Greek letter is its name and a sign is kept.
 *
 * This narrows the rule: a suffix can change what a name refers to, as a gene's name and its mouse line
 * differ, and the quotes may speak only of the gene. The sentence must still share most of its words with
 * the quotes. The fuller fix is to look for the name in the documents the model read, as inSourceSupport
 * looks for sentences; that needs the read documents here, and its own measurement.
 */
function plainSuffix(name: string, backing: string): boolean {
  if (name === backing || !name.startsWith(backing) || !backing) return false;
  const rest = name.slice(backing.length);
  return /^[\p{L}\p{Nd}]+$/u.test(rest) && !GREEK_NAME_START.test(rest);
}

/** A text's words, with the signs that end a cell marker or a genotype ("CD45+", "Tlr4−/−") kept, and other punctuation around them taken off. */
function nameWords(text: string): string[] {
  return text
    .normalize("NFKC")
    .split(/[\s,;:()[\]{}"“”‘’]+/u)
    .map((w) => w.replace(/^[^\p{L}\p{Nd}+−⁻-]+/u, "").replace(/[^\p{L}\p{Nd}+−⁻⁺\-/]+$/u, "").replace(/\.$/, ""))
    .filter(Boolean);
}

/**
 * The names in a sentence that one character tells apart from another (harness 0.71.0), which the share of
 * shared words cannot see, since the rest of the sentence matches:
 * - a name with a Greek letter: TNF-α and TNF-β, ERα and ERβ, IL-1β, written with the letter or its name;
 * - a cell marker with its sign: CD45+ and CD45−. A plain "-" counts only after a name with a capital and a
 *   digit ("CD8-"), since "pre-" in "pre- and post-treatment" is a hyphen;
 * - a genotype: Tlr4−/− and Tlr4+/+, "+/−".
 * They are given as nameKey writes them.
 */
function distinguishingNames(text: string): string[] {
  return nameWords(text).flatMap((word) => {
    const key = nameKey(word);
    // A number and a Greek letter is a quantity, "5.9σ", not a name (harness 0.91.0).
    if (/^[\p{Nd}.,]+\p{Script=Greek}$/u.test(word.normalize("NFKC"))) return [];
    const greek = GREEK_LETTER.test(word) || GREEK_NAME_END.test(key);
    const genotype = /[+-]\/[+-]$/.test(key);
    const marker = /[\p{L}\p{Nd}][+]+$/u.test(key) || /[\p{L}\p{Nd}][−⁻]$/u.test(word.normalize("NFKC")) || (/\p{Lu}/u.test(word) && /\p{Nd}-$/u.test(word));
    return greek || genotype || marker ? [key] : [];
  });
}

/** Every name a backing text gives, as nameKey writes it, and each two words run together, so "TNF α" and "CD45 positive" read as one. */
function backingNames(text: string): string[] {
  const keys = nameWords(text).map(nameKey);
  return [...keys, ...keys.slice(1).map((key, i) => nameKey(`${keys[i]}${key}`))];
}

/** Species written with the genus as its initial: "S. aureus", "E. coli", as genus initial and species ("s aureus"). */
function abbreviatedSpecies(text: string): Array<[string, string]> {
  return [...text.normalize("NFKC").matchAll(/(?<![\p{L}.])(\p{Lu})\.\s?(\p{Ll}{3,})\b/gu)].map(([, genus, species]) => [genus!, species!]);
}

/**
 * Whether each name a sentence tells apart by one character (distinguishingNames), and each species it
 * gives by its genus's initial, is one the quotes, the cited titles or the question give (harness 0.71.0).
 * "TNF-β levels rose after treatment" is not backed by "TNF-α levels rose after treatment", nor "CD45−
 * cells expanded" by "CD45+ cells expanded", nor "S. epidermidis" by "S. aureus", though every other word
 * is shared. A name inside a longer one counts ("TNF-α-induced"), a backed name with a plain suffix added
 * counts ("PPARαBATKO" beside "PPARα", plainSuffix), and "S. aureus" is backed by "Staphylococcus aureus".
 */
function namesBacked(text: string, backing: { names: string[]; text: string }): boolean {
  return (
    distinguishingNames(text).every((name) => backing.names.some((b) => b.includes(name) || plainSuffix(name, b))) &&
    abbreviatedSpecies(text).every(([genus, species]) => new RegExp(`(?<!\\p{L})${genus}(?:\\.|\\p{Ll}+)\\s?${species}\\b`, "u").test(backing.text))
  );
}

/**
 * Whether a sentence that says something was significant may: unless the quotes speak of significance
 * only to deny it. "There was a significant difference" is not backed by "There was no significant
 * difference", which the "not" rule does not catch, since that rule checks a "not" the sentence adds,
 * not one it drops. A sentence the quotes say nothing of significance for is left to the other checks.
 */
function significanceBacked(text: string, quoted: Array<{ asserted: boolean; negated: boolean }>): boolean {
  if (!significance(text).asserted) return true;
  return quoted.some((q) => q.asserted) || !quoted.some((q) => q.negated);
}

/** Whether a short answer is word for word in a verified quote that, with its title, covers most of the question. */
function answerInQuote(
  answer: string,
  question: string,
  verified: CheckedEvidence[],
  titleFor: (docId: string) => string | undefined,
): boolean {
  const asked = contentWords(question);
  if (!asked.length) return false;
  // A bare count ("25") answers a question about how many were recruited only from a quote that gives
  // it as more than a target (countsBacked).
  const count = saysActualCount(question);
  return verified.some((e) => {
    if (!quoteHas(e.quote, answer)) return false;
    if (count && numbers(answer).some((n) => plannedOnly(n, e.quote))) return false;
    const covered = contentWords(`${e.quote} ${titleFor(e.docId) ?? ""}`);
    return asked.filter((w) => covered.some((c) => sameWord(w, c))).length > asked.length * SHORT_ANSWER_QUESTION_SHARE;
  });
}

/**
 * Whether a cross-check counts against the answer: it read an answer in the passages, or found none, and
 * that is not the answer given. A reply that could not be read, or a call that failed, is no check at all,
 * and does not: a user's right answer about paracetamol, with five right quotes, lost its label so in the
 * browser build of Qwen3.5-4B. The other checks decide its label, which then says this one could not be
 * completed (app/research/trace.ts). Here, not in crosscheck.ts, which reads this module.
 */
/**
 * The share of the question's content words a sentence of a source must cover to count as answering it
 * (contradictedSupport). Set from the one recorded instance, where the denial covers 78% of the question
 * ("Neither the heterozygous IL10 knockout nor a homozygous IL10 enhancer mutation had a major effect on
 * pathogen clearance or inflammation", against a question naming the heterozygous knockout, pathogen
 * clearance and inflammation), so the threshold is fitted to a single example and the change is judged by
 * what it costs over every recorded answer, not by that example.
 */
export const CONTRADICTION_QUESTION_SHARE = 3 / 4;
/** Questions with fewer content words than this are not used: a short question is covered by chance. */
const CONTRADICTION_MIN_ASKED = 5;
/** A sentence of a source longer than this is not weighed: it covers a question's words by length alone. */
const CONTRADICTION_MAX_CHARS = 400;

/**
 * A sentence of a document the model read that answers the question and denies it, where the answer does
 * not (harness 0.76.0). The lab suite's first 4B run kept a green label for a wrong answer: asked what the
 * heterozygous IL10 knockout did, the model answered from the introduction's sentence about reduced IL10
 * expression, which it quoted word for word, while the paper's own sentence about the heterozygote says
 * neither it nor the enhancer mutation had a major effect. Every word check passed, the model's review
 * said yes, and the cross-check read the same answer out of the passage (eval/lab/README.md, l03).
 *
 * The answer and that sentence share only two words in five, so no comparison between them can see it.
 * What marks it is the **question**: the paper's sentence covers nearly all of what was asked and denies
 * it. So a sentence is taken as a contradiction when it covers CONTRADICTION_QUESTION_SHARE of the
 * question's content words, speaks with a negation or denies significance, and the answer itself does
 * neither. A sentence inside a verified quote is left out, so an answer that quotes the denial and says
 * so is not accused of contradicting it.
 *
 * This cannot see a denial phrased without a negation, and it fires on a document that answers the
 * question both ways in different conditions ("did not differ at 12 weeks", "differed at 24 weeks"); what
 * that costs over the recorded runs is measured in the write-up.
 */
export function contradictedSupport(
  support: SentenceSupport,
  documents: Array<{ docId: string; text: string }>,
  verified: Array<{ quote: string }> = [],
  titleFor: (docId: string) => string | undefined = () => undefined,
  question?: string,
): SentenceSupport {
  if (!question || !documents.length || support.contradicted) return support;
  const judged = support.sentences.filter((s) => s.backed !== undefined);
  if (!judged.length || judged.some((s) => !s.backed)) return support;
  const answer = support.sentences.map((s) => s.text).join("");
  // An answer that denies something itself is not contradicted by a denial: both say no.
  if (hasNegation(answer) || significance(answer).negated) return support;
  const asked = contentWords(question);
  if (asked.length < CONTRADICTION_MIN_ASKED) return support;
  const needed = Math.ceil(asked.length * CONTRADICTION_QUESTION_SHARE);
  const quoted = verified.map((e) => normalizeForMatch(e.quote));
  for (const { docId, text } of documents) {
    for (const raw of splitSentences(text.replace(/\s*\n\s*/g, "\n"))) {
      const passage = raw.trim();
      if (!passage || passage.length > CONTRADICTION_MAX_CHARS) continue;
      if (!hasNegation(passage) && !significance(passage).negated) continue;
      const normalized = normalizeForMatch(passage);
      if (quoted.some((q) => q.includes(normalized) || normalized.includes(q))) continue;
      const words = contentWords(passage);
      if (asked.filter((w) => words.some((q) => sameWord(w, q))).length < needed) continue;
      return { ...support, contradicted: { docId, ...(titleFor(docId) ? { title: titleFor(docId)! } : {}), passage } };
    }
  }
  return support;
}

export function crossCheckRejects(check: CrossCheck | undefined): boolean {
  return check?.agrees === false && check.extracted !== undefined;
}

/** Whether a cross-check was asked but gave nothing to compare: its reply could not be read, or the call failed. */
export function crossCheckIncomplete(check: CrossCheck | undefined): boolean {
  return check !== undefined && check.extracted === undefined;
}

/**
 * Whether the app labels an answer "Quotes found": a quote checked out, every quote is in its
 * source, and at least one sentence was judged and every judged sentence is backed. This is the
 * label a reader is most likely to take as "the answer is right", so the share of such answers
 * that are wrong is tracked as the false reassurance rate (docs/design.md §1.6).
 *
 * An answer too short to judge, such as "LumenDB 3.2" or "40", does not get the label from the
 * word checks: nothing compared it with the quotes. In the harness 0.15.0 reports (Qwen3.5-2B and
 * 4B), such answers were 13 of the 16 wrong answers labelled "Quotes found", and 13 of the 38 so
 * labelled were wrong. Since harness 0.34.0 the model's own check is asked about them too
 * (reviewAsked), for models whose check is measured for it (review.ts reviewsShortAnswers; since
 * 0.35.0 only Qwen3.5-4B), and one it confirms with "yes" is labelled.
 *
 * Since harness 0.28.0 the model is also asked whether the quotes back the answer (review.ts), and
 * an answer it does not confirm with "yes" is not labelled. Since 0.34.0 that includes a check
 * that gave no readable verdict ("unclear"): a failed check does not read like a passed one.
 * Answers saved before sentence support have no `support`, and answers saved before the check
 * have no `review`; both keep the rule they had.
 *
 * Since harness 0.40.0, for Qwen3.5-4B, an answer the check confirms is also cross-checked
 * (crosscheck.ts), and one whose cross-check reads a different answer in the passages is not labelled.
 * Answers saved before have no `crossCheck`, and keep their label. Since 0.67.0, a cross-check whose reply
 * could not be read, or whose call failed, does not count against the answer (crossCheckRejects).
 *
 * Since harness 0.48.0, for Qwen3.5-2B, an answer the checks confirm is also asked whether it gives
 * every part of what the question asks (completeness.ts), and one that leaves a part out is not
 * labelled. Answers saved before have no `completeness`, and keep their label.
 */
export function labelledQuotesFound(
  status: AnswerStatus | "no-answer",
  evidence: Array<{ verified: boolean }>,
  support?: { judged: number; backed: number; review?: ReviewVerdict; crossCheck?: CrossCheck; completeness?: Completeness; contradicted?: { passage: string }; offQuestion?: string; otherProof?: { asked: string; quoted: string }; severalParts?: true },
): boolean {
  if (support?.contradicted || support?.offQuestion || support?.otherProof || support?.severalParts) return false;
  if (support?.review) {
    return support.review === "yes" && !crossCheckRejects(support.crossCheck) && support.completeness?.complete !== false && reviewAsked(status, evidence, support);
  }
  return wordChecksPass(status, evidence, support);
}

/** Whether the quote and sentence checks alone would label the answer "Quotes found". */
export function wordChecksPass(
  status: AnswerStatus | "no-answer",
  evidence: Array<{ verified: boolean }>,
  support?: { judged: number; backed: number; contradicted?: { passage: string }; offQuestion?: string; otherProof?: { asked: string; quoted: string } },
): boolean {
  if (support?.contradicted || support?.offQuestion || support?.otherProof) return false;
  return status === "verified" && evidence.every((e) => e.verified) && (!support || (support.judged > 0 && support.backed === support.judged));
}

/**
 * Whether the model's own check may be asked about an answer (review.ts): every quote is in its
 * source, and either the word checks pass, or the answer is too short for them to judge (no sentence
 * long enough), so that the check is all that can tell a right short answer from a wrong one. Short
 * answers are asked about only for some models (review.ts reviewsShortAnswers, research.ts).
 */
export function reviewAsked(
  status: AnswerStatus | "no-answer",
  evidence: Array<{ verified: boolean }>,
  support: { judged: number; backed: number },
): boolean {
  return status === "verified" && evidence.every((e) => e.verified) && (support.judged === 0 || support.backed === support.judged);
}
