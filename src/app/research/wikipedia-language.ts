// Which Wikipedia edition to search when the user leaves the language on "Match the question".
//
// The edition used to default to the browser's language. In the owner's pilot (issue #279), a
// Japanese browser made an English question search Japanese Wikipedia, which got a wrong refusal.
// Now the question's own language decides, and the browser's only breaks ties the question can't.

import { documentLanguage } from "../../documents/languages.ts";
import { mainScript } from "../../documents/scripts.ts";

/** The language picker's value for "Match the question". */
export const MATCH_QUESTION = "auto";

/** documentLanguage()'s names, as Wikipedia editions. */
const EDITIONS: Record<string, string> = {
  English: "en",
  French: "fr",
  German: "de",
  Spanish: "es",
  Italian: "it",
  Portuguese: "pt",
  Dutch: "nl",
  Japanese: "ja",
  Chinese: "zh",
  Korean: "ko",
};

/** For each non-Latin script, the editions written in it; the first is the one to use when the browser's isn't one of them. */
const SCRIPT_EDITIONS: Record<string, string[]> = {
  Cyrillic: ["ru", "uk", "bg", "sr", "be", "mk", "kk"],
  Greek: ["el"],
  Arabic: ["ar", "fa", "ur"],
  Hebrew: ["he", "yi"],
  Devanagari: ["hi", "mr", "ne"],
  Thai: ["th"],
};

/** Editions not written in the Latin script: a Latin-script question doesn't search these just because the browser is set to one. */
const NON_LATIN = new Set(["ja", "zh", "ko", ...Object.values(SCRIPT_EDITIONS).flat()]);

/** The browser's language as a Wikipedia edition code ("ja" for "ja-JP"), or undefined. */
const browserEdition = (browserLanguage: string | undefined) => browserLanguage?.toLowerCase().split("-")[0] || undefined;

/**
 * The Wikipedia edition a question searches: the language chosen, or with "Match the question", the
 * question's language. When the question's words can't tell (a short Latin-script query such as "Steem
 * blockchain", or Han characters without kana), the browser's language decides if it is written in the
 * same script, else English, Chinese or the script's main edition.
 */
export function resolveWikipediaLanguage(choice: string, question: string, browserLanguage: string | undefined): string {
  if (choice !== MATCH_QUESTION) return choice;
  const browser = browserEdition(browserLanguage);
  const script = mainScript(question)?.script;
  if (!script) return browser && /^[a-z]{2,3}$/.test(browser) ? browser : "en";
  const named = documentLanguage(question);
  if (script === "Latin") {
    if (named && EDITIONS[named]) return EDITIONS[named];
    return browser && /^[a-z]{2,3}$/.test(browser) && !NON_LATIN.has(browser) ? browser : "en";
  }
  // Han without kana reads as Chinese, but a kanji-only question ("量子力学") is Japanese as often, for a Japanese browser.
  if (named === "Chinese") return browser === "ja" ? "ja" : "zh";
  if (named && EDITIONS[named]) return EDITIONS[named];
  const editions = SCRIPT_EDITIONS[script];
  if (editions) return browser && editions.includes(browser) ? browser : editions[0]!;
  return "en";
}
