import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { CallRecord } from "../src/agent/agent.ts";
import { documentId, formatBytes } from "../src/app/research/library.ts";
import { describeCall, describeNoAnswer, describeStatus } from "../src/app/research/trace.ts";
import { withoutPartLabels } from "../src/agent/research.ts";
import { MATCH_QUESTION, resolveWikipediaLanguage } from "../src/app/research/wikipedia-language.ts";
import { anyOpenSource, defaultLanguage, wikipediaLanguageName, MORE_SOURCES, moreSourcesTicked, openSourceNames, openSourcesFor, parseSourcePrefs, patentsReady } from "../src/app/research/sources.ts";

const call = (fields: Partial<CallRecord>): CallRecord => ({
  valid: true,
  promptTokens: 0,
  completionTokens: 0,
  estimatedTokens: false,
  ttftMs: 0,
  totalMs: 0,
  ...fields,
});

describe("research screen helpers", () => {
  it("folds away every source but Wikipedia and OpenAlex until one of them is ticked", () => {
    const none = parseSourcePrefs(null, "en");
    assert.equal(moreSourcesTicked(none), false, "a first visit shows three choices");
    assert.equal(moreSourcesTicked({ ...none, wikipedia: true, openalex: true }), false);
    for (const key of ["arxiv", "datacite", "europepmc", "inspire", "pubchem", "alexandria", "chemrxiv", "patents"] as const) {
      assert.equal(moreSourcesTicked({ ...none, [key]: true }), true, key);
    }
    // Every source the screen can name is either always shown or listed under More sources.
    const all = parseSourcePrefs(JSON.stringify({ wikipedia: true, openalex: true, arxiv: true, datacite: true, europepmc: true, inspire: true, pubchem: true, alexandria: true, chemrxiv: true, patents: true, epoKey: "k", epoSecret: "s" }));
    assert.deepEqual(openSourceNames(all).filter((n) => n !== "Wikipedia" && n !== "OpenAlex"), [...MORE_SOURCES]);
  });

  it("makes short, unique document IDs from file names", () => {
    const taken = new Set<string>();
    const first = documentId("Annual Report 2024 (final).pdf", taken);
    assert.equal(first, "annual-report-2024-final");
    taken.add(first);
    assert.equal(documentId("annual report 2024 final.txt", taken), "annual-report-2024-final-2");
    assert.equal(documentId("報告.pdf", taken), "document");
  });

  it("formats file sizes", () => {
    assert.deepEqual([formatBytes(900), formatBytes(20_480), formatBytes(3_250_000)], ["900 B", "20 KB", "3.1 MB"]);
  });

  it("describes each agent step in plain language", () => {
    const title = (id: string) => (id === "report#2" ? "Report" : undefined);
    assert.equal(describeCall(call({ tool: "search", args: { query: "income" } }), title), "Searching your documents for “income”");
    assert.equal(describeCall(call({ tool: "read", args: { docId: "report#2" } }), title), "Reading Report");
    assert.equal(describeCall(call({ tool: "read", args: { docId: "x" } }), title), "Reading x");
    assert.match(describeCall(call({ tool: "final_answer", args: { found: false } }), title), /don't answer/);
    assert.match(describeCall(call({ valid: false, error: "no JSON object found" }), title), /not a valid action \(no JSON object found\); asking again/);
    assert.equal(describeCall(call({ valid: false, cutOff: true }), title), "The model's reply was cut off at the length limit; asking again with more room.");
  });

  it("shows how many results a search found once it has run", () => {
    // Class 1 preview check: "Searching Wikipedia for “activity diagram”" looked the same whether it
    // found five articles or none, so the owner could not tell why the answer used only the PDF.
    const search = (tool: string, resultCount?: number) => describeCall(call({ tool, args: { query: "activity diagram" }, resultCount }), () => undefined);
    assert.equal(search("search_wikipedia"), "Searching Wikipedia for “activity diagram”", "while running");
    assert.equal(search("search_wikipedia", 5), "Searching Wikipedia for “activity diagram”: 5 results");
    assert.equal(search("search_openalex", 1), "Searching OpenAlex for “activity diagram”: 1 result");
    assert.equal(search("search_openalex", 0), "Searching OpenAlex for “activity diagram”: nothing found");
    assert.equal(search("search", 1), "Searching your documents for “activity diagram”: 1 document");
    // The step used to stop mid-sentence when OpenAlex answered HTTP 429; the reason is in the warning.
    assert.equal(describeCall(call({ tool: "search_openalex", args: { query: "x" }, failed: true }), () => undefined), "Searching OpenAlex for “x”: failed");
  });

  it("explains runs that end without an answer", () => {
    assert.match(describeNoAnswer("max-calls"), /all its steps/);
    assert.match(describeNoAnswer("error", "fetch failed"), /fetch failed/);
  });
});

describe("answer status and cleanup", () => {
  it("says only what the quote check proves", () => {
    const ok = { verified: true };
    const bad = { verified: false };
    assert.equal(describeStatus("verified", [ok, ok]).label, "Quotes found");
    assert.match(describeStatus("verified", [ok]).detail, /Check that the quotes support the whole answer/);
    // The "How does LLM think?" live check: one of three quotes failed, and the label said "Every quote".
    const partial = describeStatus("verified", [bad, ok, ok]);
    assert.equal(partial.label, "Some quotes not found (2 of 3 found)");
    assert.equal(partial.tone, "unverified");
    assert.equal(describeStatus("unverified", [bad, bad]).label, "Quotes not found");
    assert.equal(describeStatus("unverified", []).label, "No quotes");
    assert.equal(describeStatus("not-found", []).label, "Not found in your sources");
  });

  it("gives the labels where nothing backs the answer their own look", () => {
    // UX audit: "Quotes not found" and "No quotes" were shown in the same yellow as "answer too short
    // to check", so the riskiest answers looked like the mildest warning.
    const ok = { verified: true };
    const bad = { verified: false };
    const severity = (...args: Parameters<typeof describeStatus>) => describeStatus(...args).severity;
    assert.equal(severity("verified", [ok, ok]), "found");
    assert.equal(severity("verified", [ok], { judged: 0, backed: 0 }), "check", "too short to check");
    assert.equal(severity("verified", [ok], { judged: 5, backed: 3 }), "check", "some sentences not backed");
    assert.equal(severity("verified", [bad, ok]), "danger", "some quotes not found");
    assert.equal(severity("unverified", [bad]), "danger", "quotes not found");
    assert.equal(severity("unverified", []), "danger", "no quotes");
    assert.equal(severity("not-found", []), "none");
  });

  it("removes internal part labels from answers", () => {
    assert.equal(
      withoutPartLabels("As the tutorial (part 1 of 10) says, select the perspective."),
      "As the tutorial says, select the perspective.",
    );
    assert.equal(withoutPartLabels("Version 2 (part of the 3.x line)"), "Version 2 (part of the 3.x line)");
  });

  it("never ends a document ID with a hyphen after shortening", () => {
    assert.equal(documentId("PapyrusTutorial_OnActivityDiagrams_v0.2_d20110719.pdf", new Set()), "papyrustutorial-onactivitydiagrams-v0-2");
  });
});

describe("open source preferences", () => {
  it("are off by default, with Wikipedia matching the question's language", () => {
    assert.deepEqual(parseSourcePrefs(null, "ja-JP"), { wikipedia: false, language: MATCH_QUESTION, openalex: false, arxiv: false, datacite: false, europepmc: false, openalexKey: "" });
    assert.equal(parseSourcePrefs(null, undefined).language, MATCH_QUESTION);
    assert.equal(defaultLanguage("zh-Hant-TW"), "zh");
  });

  it("turn a saved browser-language default into Match the question, and keep a chosen language", () => {
    // Until #279 the browser's language was the default, and it was saved with every other choice.
    assert.equal(parseSourcePrefs('{"wikipedia":true,"language":"ja"}', "ja-JP").language, MATCH_QUESTION, "the old default");
    assert.equal(parseSourcePrefs('{"wikipedia":true,"language":"en"}', "ja-JP").language, "en", "chosen: not the browser's");
    assert.equal(parseSourcePrefs('{"wikipedia":true,"language":"de"}', "en-US").language, "de");
    assert.equal(parseSourcePrefs('{"wikipedia":true,"language":"auto"}', "en-US").language, MATCH_QUESTION);
  });

  it("ignore malformed or unsafe stored values", () => {
    assert.deepEqual(parseSourcePrefs('{"wikipedia":"yes","language":"evil.com/x","openalex":true,"arxiv":1,"openalexKey":42}', "en-US"), {
      wikipedia: false,
      language: MATCH_QUESTION,
      openalex: true,
      arxiv: false,
      datacite: false,
      europepmc: false,
      openalexKey: "",
    });
    assert.equal(parseSourcePrefs('{"arxiv":true,"openalexKey":" abc "}', "en").openalexKey, "abc", "a key is kept, trimmed");
    assert.equal(parseSourcePrefs("{not json", "en").wikipedia, false);
  });

  it("searches the Wikipedia edition of the question's language with Match the question", () => {
    const r = (question: string, browser?: string) => resolveWikipediaLanguage(MATCH_QUESTION, question, browser);
    // The pilot (#279): an English question on a Japanese browser searched Japanese Wikipedia.
    assert.equal(r("What is the Steem blockchain?", "ja-JP"), "en");
    assert.equal(r("Steem blockchain", "ja-JP"), "en", "too short to tell: not the browser's non-Latin edition");
    assert.equal(r("Steem blockchain", "de-DE"), "de", "too short to tell: the browser's Latin-script edition");
    assert.equal(r("Steemブロックチェーンとは何ですか", "en-US"), "ja");
    assert.equal(r("量子力学", "ja-JP"), "ja", "kanji only: Japanese on a Japanese browser");
    assert.equal(r("量子力学是什么", "en-US"), "zh");
    assert.equal(r("양자역학이란 무엇인가", "en-US"), "ko");
    assert.equal(r("Qu'est-ce que la mécanique quantique et comment est-elle née ?", "en-US"), "fr");
    assert.equal(r("Что такое квантовая механика?", "uk-UA"), "uk", "Cyrillic: the browser's Cyrillic edition");
    assert.equal(r("Что такое квантовая механика?", "en-US"), "ru");
    assert.equal(r("1987", "ko-KR"), "ko", "no letters: the browser's");
    assert.equal(r("1987"), "en");
    assert.equal(resolveWikipediaLanguage("ja", "What is the Steem blockchain?", "en-US"), "ja", "a chosen language is kept");
  });

  it("create only the chosen sources", () => {
    const none = { wikipedia: false, language: "en", openalex: false, arxiv: false, datacite: false, europepmc: false, openalexKey: "" };
    assert.deepEqual(openSourcesFor({ ...none, wikipedia: true, language: "ja" }).map((s) => s.label), ["Wikipedia (ja)"]);
    assert.deepEqual(openSourcesFor({ ...none, wikipedia: true, language: MATCH_QUESTION }).map((s) => s.label), ["Wikipedia"], "unresolved: English");
    assert.deepEqual(openSourcesFor({ ...none, openalex: true }).map((s) => s.name), ["openalex"]);
    assert.deepEqual(openSourcesFor({ ...none, arxiv: true }).map((s) => s.label), ["arXiv"]);
    assert.deepEqual(openSourcesFor({ ...none, wikipedia: true, openalex: true, arxiv: true }).map((s) => s.name), ["wikipedia", "openalex", "arxiv"]);
    assert.deepEqual(openSourcesFor({ ...none, datacite: true }).map((s) => s.label), ["DataCite"]);
    assert.deepEqual(openSourcesFor({ ...none, europepmc: true }).map((s) => s.label), ["Europe PMC"]);
    assert.deepEqual(openSourcesFor(none), []);
  });

  it("search patents only when ticked with both the EPO key and secret", () => {
    const none = { wikipedia: false, language: MATCH_QUESTION, openalex: false, arxiv: false, datacite: false, europepmc: false, openalexKey: "" };
    const ready = { ...none, patents: true, epoKey: "k", epoSecret: "s" };
    assert.deepEqual(openSourcesFor(ready).map((s) => s.name), ["patents"]);
    assert.deepEqual(openSourceNames(ready), ["EPO patents"]);
    assert.equal(anyOpenSource(ready), true);
    for (const missing of [{ ...ready, epoSecret: undefined }, { ...ready, epoKey: "" }, { ...ready, patents: false }]) {
      assert.equal(patentsReady(missing), false);
      assert.deepEqual(openSourcesFor(missing), []);
      assert.equal(anyOpenSource(missing), false);
    }
    assert.deepEqual(
      parseSourcePrefs('{"patents":true,"epoKey":" k ","epoSecret":"s"}', "en"),
      { ...none, patents: true, epoKey: "k", epoSecret: "s" },
      "the key and secret are kept, trimmed",
    );
    assert.equal(parseSourcePrefs('{"patents":"yes","epoKey":42}', "en").patents, undefined);
    assert.equal(describeCall(call({ tool: "search_patents", args: { query: "totem pole" } }), () => undefined), "Searching EPO patents for “totem pole”");
    assert.equal(describeCall(call({ tool: "read", args: { docId: "patents:EP4560905A1#2" } }), () => undefined), "Reading patent EP4560905A1 (part 2)");
  });

  it("names the Wikipedia edition in the search line", () => {
    // Owner's pilot (issue #279): a Japanese browser made an English question search Japanese Wikipedia,
    // and nothing on screen said so.
    const search = (language?: string, resultCount?: number) =>
      describeCall(call({ tool: "search_wikipedia", args: { query: "Steem blockchain" }, resultCount }), () => undefined, language);
    assert.equal(search("日本語", 4), "Searching Wikipedia (日本語) for “Steem blockchain”: 4 results");
    assert.equal(search("English"), "Searching Wikipedia (English) for “Steem blockchain”", "while running");
    assert.equal(search(), "Searching Wikipedia for “Steem blockchain”", "no edition given");
    assert.equal(wikipediaLanguageName("ja"), "日本語");
    assert.equal(wikipediaLanguageName("en"), "English");
    assert.equal(wikipediaLanguageName("eo"), "eo", "an edition typed in, not in the list");
  });

  it("describe open-source steps in the trace", () => {
    assert.equal(describeCall(call({ tool: "search_wikipedia", args: { query: "Ada" } }), () => undefined), "Searching Wikipedia for “Ada”");
    assert.equal(describeCall(call({ tool: "read", args: { docId: "wikipedia:Ada_Lovelace#3" } }), () => undefined), "Reading Wikipedia: Ada Lovelace (part 3)");
    // The part a read gave, once it has run: the same article read three times showed as three like lines.
    assert.equal(describeCall(call({ tool: "read", args: { docId: "wikipedia:Paracetamol" }, shown: "part 4 of 9" }), () => undefined), "Reading Wikipedia: Paracetamol (part 4 of 9)");
    assert.equal(describeCall(call({ tool: "read", args: { docId: "wikipedia:Paracetamol" } }), () => undefined), "Reading Wikipedia: Paracetamol", "while it runs");
    assert.equal(describeCall(call({ tool: "read", args: { docId: "openalex:W123" } }), () => undefined), "Reading OpenAlex work W123");
    assert.equal(describeCall(call({ tool: "search_datacite", args: { query: "RAG" } }), () => undefined), "Searching DataCite for “RAG”");
    assert.equal(
      describeCall(call({ tool: "read", args: { docId: "datacite:10.5281/zenodo.15310522#2" } }), () => undefined),
      "Reading DataCite work 10.5281/zenodo.15310522 (part 2)",
    );
    assert.equal(describeCall(call({ tool: "search_europepmc", args: { query: "IPTp" } }), () => undefined), "Searching Europe PMC for “IPTp”");
    assert.equal(describeCall(call({ tool: "read", args: { docId: "europepmc:MED/38012345#4" } }), () => undefined), "Reading Europe PMC work MED/38012345 (part 4)");
  });
});
