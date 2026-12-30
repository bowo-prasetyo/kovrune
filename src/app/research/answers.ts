// Past answers (issue #34): what the result view needs to show an answer again after a
// reload, and its export as Markdown or, for scholarly works, BibTeX.

import { formatDateTime } from "../locale.ts";
import type { CheckedEvidence } from "../../agent/evidence.ts";
import type { ResearchLibrary, ResearchResult } from "../../agent/research.ts";
import type { SentenceSupport } from "../../agent/support.ts";
import type { Synthesis, SynthesisPart } from "../../agent/synthesis.ts";
import { detectKind, pageUnit } from "../../documents/extract.ts";
import type { Citation } from "../../sources/session.ts";
import { referenceLine, type DocumentWork } from "../../documents/references.ts";
import { describeReportLabels } from "./report.ts";
import { describeNoAnswer, describePages, describeStatus, labelTier, type LabelSeverity } from "./trace.ts";

export interface SavedAnswer {
  id: string;
  question: string;
  /** ISO time the question was asked. */
  askedAt: string;
  /** The model and where it ran, e.g. "Qwen3.5-4B on llama.cpp server". */
  model: string;
  status: ResearchResult["status"];
  answer?: string;
  evidence: CheckedEvidence[];
  support?: SentenceSupport;
  citations: Record<string, Citation>;
  /** Names of cited documents from the user's library, so the answer reads the same after a document is removed. */
  titles: Record<string, string>;
  /** Paper details of cited documents from the user's library that have them (documents/references.ts), by the same IDs as `titles`. */
  works?: Record<string, DocumentWork>;
  sourceErrors: string[];
  /** Why there is no answer, for status "no-answer". */
  noAnswer?: string;
  /** The research steps, as the trace showed them. */
  steps: string[];
  /**
   * A report (docs/report-mode.md): its sections, each a saved answer to one question of the plan. The
   * record's own question is the report's title, and its status sums up the sections (reportStatus).
   */
  report?: SavedReport;
}

export interface SavedReport {
  title: string;
  /** What the user asked for. */
  request: string;
  /** The questions of the plan, in order; `sections` holds the answers to the first of them. */
  plan: string[];
  sections: SavedAnswer[];
  /** True while the sections are being written, and when the page closed before they were all done. */
  unfinished?: boolean;
  /** True when the user stopped it before every section was written. */
  stopped?: boolean;
  /**
   * The introduction and conclusion, written by the model from the sections (slice 5), with their
   * sentences checked against the sections' quotes; absent when not asked for or not written.
   */
  synthesis?: Synthesis;
}

export function toSavedAnswer(options: {
  question: string;
  result: ResearchResult;
  steps: string[];
  library: ResearchLibrary;
  model: string;
  now?: Date;
  /** A library document's paper details, by its ID. */
  workOf?: (documentId: string) => DocumentWork | undefined;
}): SavedAnswer {
  const { question, result, steps, library, model, now = new Date(), workOf } = options;
  const titles: Record<string, string> = {};
  const works: Record<string, DocumentWork> = {};
  for (const { docId } of result.evidence) {
    const doc = library.documentFor(docId);
    if (doc?.title) titles[docId] = doc.title;
    const work = doc && workOf?.(doc.id);
    if (work) works[docId] = work;
  }
  return {
    id: `${now.getTime().toString(36)}-${Math.random().toString(36).slice(2, 8)}`,
    question,
    askedAt: now.toISOString(),
    model,
    status: result.status,
    ...(result.final ? { answer: result.final.answer } : {}),
    evidence: result.evidence,
    ...(result.support ? { support: result.support } : {}),
    citations: result.citations,
    titles,
    ...(Object.keys(works).length ? { works } : {}),
    sourceErrors: result.sourceErrors,
    ...(result.status === "no-answer" ? { noAnswer: describeNoAnswer(result.agent.stopReason, result.agent.error) } : {}),
    steps: [...steps],
  };
}

/** Sentence marks apply only when a quote checked out; otherwise the label already says nothing backs the answer. */
export function shownSupport(answer: SavedAnswer): SentenceSupport | undefined {
  return answer.status === "verified" ? answer.support : undefined;
}

/** A cited document's name: the open-source title, or the user's document as it was named. */
export function sourceTitle(answer: SavedAnswer, docId: string): string {
  return answer.citations[docId]?.title ?? answer.titles[docId] ?? docId;
}

/**
 * Labels of sources that hold the same documents, so a failure of one is not a failure of the other's
 * quotes: a DataCite work's full text is read from Zenodo, and both labels stand for the one source.
 */
const SAME_SOURCE = [["DataCite", "Zenodo"]];

/** True when `message`, which opens with a source's label, is about the source `label` names. */
function aboutSource(message: string, label: string | undefined): boolean {
  if (!label) return false;
  const names = SAME_SOURCE.find((group) => group.includes(label)) ?? [label];
  return names.some((name) => message.startsWith(`${name} `));
}

/**
 * A source failure as it is shown to the user: the message, and then what it means for the answer. A
 * request that failed does not mean the source gave nothing, because a source can be searched and read
 * before it stops answering: a preview user's answer to "How does brain think?" quoted two OpenAlex works
 * it had read, and was shown under "OpenAlex could not be reached … The answer is based on the other
 * sources only", which its own evidence contradicted. The claim is made only when no verified quote comes
 * from the source that failed; when one does, what failed cost the answer results, not the source.
 */
export function sourceErrorNote(
  message: string,
  answer: Pick<SavedAnswer, "evidence" | "citations">,
  /** "The answer", or "This section" in a report. */
  subject: string,
): string {
  const quoted = answer.evidence.some((e) => e.verified && aboutSource(message, answer.citations[e.docId]?.source));
  return quoted ? `${message} Some of its results may be missing.` : `${message} ${subject} is based on the other sources only.`;
}

/**
 * Where a quote is in its document, "p. 4" or "slide 4", or undefined when its document has no pages.
 * The user's documents are titled with their file names, which tell a presentation's slides from pages,
 * in answers saved before presentations could be read too.
 */
export function quotePages(answer: SavedAnswer, item: SavedAnswer["evidence"][number]): string | undefined {
  if (!item.context?.pages) return undefined;
  const fileName = answer.citations[item.docId] ? "" : sourceTitle(answer, item.docId).replace(/ \(part \d+ of \d+\)$/, "");
  return describePages(item.context.pages, pageUnit(detectKind(fileName)));
}

export const formatTime = formatDateTime;

/** A cited library document as a reference: its paper details where it has them, then its file name. */
export function libraryReference(answer: SavedAnswer, docId: string): string {
  const name = sourceTitle(answer, docId).replace(/ \(part \d+ of \d+\)$/, "");
  const work = answer.works?.[docId];
  return work ? `${referenceLine(work, name)} (${name})` : name;
}

const oneLine = (text: string) => text.replace(/\s+/g, " ").trim();

/** The answer as a Markdown document: question, label, answer, evidence and steps. A report has its own (reportToMarkdown). */
export function answerToMarkdown(answer: SavedAnswer): string {
  if (answer.report) return reportToMarkdown(answer, answer.report);
  const lines = [`# ${oneLine(answer.question)}`, "", `Asked ${formatTime(answer.askedAt)} with ${answer.model}.`, ""];
  for (const error of answer.sourceErrors) lines.push(`> ${sourceErrorNote(error, answer, "The answer")}`, "");
  if (answer.status === "no-answer") {
    lines.push(answer.noAnswer ?? "The model did not give an answer.", "");
  } else {
    const support = shownSupport(answer);
    const status = describeStatus(answer.status, answer.evidence, support);
    const tier = labelTier(status);
    lines.push(`**${tier.headline}.** ${tier.summary}`, "");
    if (tier.precise) lines.push(`Why: **${status.label}.** ${status.detail}`, "");
    if (answer.answer) {
      const unbacked = support?.sentences.some((s) => s.backed === false);
      lines.push(markedAnswer(answer), "");
      if (unbacked) lines.push("⚠ marks sentences that share few words with the quotes that were found, or have a number, unit, month, \"not\", direction such as \"higher\", or \"significant\" that the quotes don't back.", "");
      lines.push(...closestLines(answer));
    }
    if (answer.evidence.length) {
      lines.push("## Evidence", "");
      answer.evidence.forEach((item, i) => {
        const citation = answer.citations[item.docId];
        const where = citation
          ? `[${citation.title}](${citation.url}) (${citation.source}, retrieved ${citation.retrievedAt.slice(0, 10)})`
          : `${libraryReference(answer, item.docId)}${item.context?.pages ? `, ${quotePages(answer, item)}` : ""}`;
        lines.push(`${i + 1}. ${item.verified ? "✓" : "✗"} ${where}`, "", `   > ${oneLine(item.quote)}`, "");
      if (item.verified && item.hyphenation?.length) {
        lines.push(`   Note: the source hyphenates differently: ${item.hyphenation.map(([q, s]) => `"${q}" is "${s}" in the source`).join("; ")}.`, "");
      }
        if (!item.verified && item.reason) lines.push(`   Problem: ${item.reason}.`, "");
      });
    }
  }
  if (answer.steps.length) lines.push("## Steps", "", ...answer.steps.map((step) => `- ${step}`), "");
  lines.push("---", "", EXPORT_NOTE, "");
  return lines.join("\n");
}

const EXPORT_NOTE =
  "Exported from Kovrune. ✓ means the quote was found word for word in its source: the quotes are real, which does not prove the answer is right.";

/** The answer's text, with ⚠ before each sentence no found quote backs. */
function markedAnswer(answer: SavedAnswer): string {
  const support = shownSupport(answer);
  if (!answer.answer || !support?.sentences.some((s) => s.backed === false)) return answer.answer ?? "";
  // A sentence nearly word for word in a source the model read, though not quoted, says so (support.ts inSourceSupport).
  return support.sentences
    .map((s) => (s.backed === false ? (s.inSource ? `⚠ ${s.text.trimEnd()} (in the source, not quoted)${s.text.slice(s.text.trimEnd().length)}` : `⚠ ${s.text}`) : s.text))
    .join("");
}

/** The closest passages the model read for each ⚠ sentence (support.ts closestPassages), as a Markdown list. */
function closestLines(answer: SavedAnswer): string[] {
  const marked = (shownSupport(answer)?.sentences ?? []).filter((s) => s.backed === false && s.closest?.length);
  if (!marked.length) return [];
  return [
    "Where to check the ⚠ sentences: the closest passages the model read, not quotes, which may not back them.",
    "",
    ...marked.flatMap((s, i) => [`${i + 1}. ⚠ ${s.text.trim()}`, ...s.closest!.map((c) => `   > ${c.passage} (${c.title ?? c.docId})`)]),
    "",
  ];
}

/** An introduction or conclusion, with ⚠ before the sentences no section's quote backs. */
function markedPart(part: SynthesisPart): string {
  return part.support.sentences.map((s) => (s.backed === false ? `⚠ ${s.text}` : s.text)).join("");
}

/** What the introduction and conclusion are, as the report view and the export say. */
export const SYNTHESIS_NOTE =
  "The introduction and conclusion are written by the model from the sections' answers, without new reading. Their sentences are checked against the sections' quotes like an answer's, except the introduction's sentences that only restate the report's questions, which say what it covers; they do not change any section's label.";

/** A section's label, as its answer would read on its own. */
export function sectionLabel(section: SavedAnswer): string {
  return section.status === "no-answer" ? "No answer" : describeStatus(section.status, section.evidence, shownSupport(section)).label;
}

/** A section's verdict ("Backed by quotes", "Needs checking", "Not backed"), as its answer would show it (trace.ts LABEL_TIERS). */
export function sectionTier(section: SavedAnswer): string {
  return section.status === "no-answer" ? "No answer" : labelTier(describeStatus(section.status, section.evidence, shownSupport(section))).headline;
}

/**
 * A saved answer's label in the Past answers list, so answers can be told apart without opening them:
 * an answer's verdict (trace.ts LABEL_TIERS); "No answer"; or, for a report, how many of its sections are backed by quotes,
 * red when any section's quotes are missing or not found, since one such section is enough to check.
 */
export function listLabel(answer: SavedAnswer): { label: string; severity: LabelSeverity } {
  if (answer.report) {
    const { sections, plan } = answer.report;
    if (!sections.length) return { label: "Report: no sections written", severity: "none" };
    const kinds = sections.map((section) => listLabel(section).severity);
    const found = kinds.filter((k) => k === "found").length;
    const danger = kinds.filter((k) => k === "danger").length;
    const label = `Report: ${found} of ${plan.length} ${plan.length === 1 ? "section" : "sections"} backed by quotes`;
    if (danger) return { label: `${label}, ${danger} not backed`, severity: "danger" };
    if (found === plan.length) return { label, severity: "found" };
    return { label, severity: kinds.every((k) => k === "none") ? "none" : "check" };
  }
  if (answer.status === "no-answer") return { label: "No answer", severity: "none" };
  const status = describeStatus(answer.status, answer.evidence, shownSupport(answer));
  return { label: labelTier(status).headline, severity: status.severity };
}

/**
 * A report as a Markdown document (docs/report-mode.md, slice 3): its title, request and label
 * summary; each section's question, label, answer with ⚠ marks, and quotes, each pointing to a
 * numbered reference; one list of references for the whole report, each source once; then the steps.
 */
export function reportToMarkdown(record: SavedAnswer, report: SavedReport): string {
  const lines = [
    `# ${oneLine(report.title)}`,
    "",
    `Report written ${formatTime(record.askedAt)} with ${record.model}.`,
    "",
    `> ${oneLine(report.request)}`,
    "",
    `**${describeReportLabels(report, sectionTier)}** Each section answers one question with its own quotes, and its label covers that section only.`,
    "",
  ];
  // References are numbered in the order they are first quoted; a source is one document or page.
  const references: string[] = [];
  const numbers = new Map<string, number>();
  const reference = (section: SavedAnswer, docId: string, pages?: string) => {
    const citation = section.citations[docId];
    const key = citation ? citation.url : `doc:${sourceTitle(section, docId).replace(/ \(part \d+ of \d+\)$/, "")}`;
    if (!numbers.has(key)) {
      numbers.set(key, references.length + 1);
      references.push(
        citation
          ? `[${citation.title}](${citation.url}) (${citation.source}, retrieved ${citation.retrievedAt.slice(0, 10)})`
          : libraryReference(section, docId),
      );
    }
    return `[${numbers.get(key)}]${pages ? `, ${pages}` : ""}`;
  };
  if (report.synthesis) lines.push("## Introduction", "", markedPart(report.synthesis.introduction), "");
  report.sections.forEach((section, i) => {
    lines.push(`## ${i + 1}. ${oneLine(section.question)}`, "");
    for (const error of section.sourceErrors) lines.push(`> ${sourceErrorNote(error, section, "This section")}`, "");
    if (section.status === "no-answer") {
      lines.push(section.noAnswer ?? "The model did not give an answer.", "");
      return;
    }
    const tier = sectionTier(section);
    const label = sectionLabel(section);
    lines.push(tier === label ? `**${tier}.**` : `**${tier}** (${label}).`, "");
    if (section.answer) lines.push(markedAnswer(section), "", ...closestLines(section));
    for (const item of section.evidence) {
      const where = reference(section, item.docId, quotePages(section, item));
      lines.push(`- ${item.verified ? "✓" : "✗"} ${where}: > ${oneLine(item.quote)}${!item.verified && item.reason ? ` (problem: ${item.reason})` : ""}`);
    }
    if (section.evidence.length) lines.push("");
  });
  if (report.synthesis) {
    lines.push("## Conclusion", "", markedPart(report.synthesis.conclusion), "", `_${SYNTHESIS_NOTE}_`, "");
  }
  const missing = report.plan.slice(report.sections.length);
  if (missing.length) {
    lines.push("## Sections not written", "", ...missing.map((q, i) => `${report.sections.length + i + 1}. ${oneLine(q)}`), "");
  }
  if (references.length) lines.push("## References", "", ...references.map((r, i) => `${i + 1}. ${r}`), "");
  if (report.sections.some((s) => s.steps.length)) {
    lines.push("## Steps", "");
    report.sections.forEach((section, i) => lines.push(`${i + 1}. ${oneLine(section.question)}`, ...section.steps.map((step) => `   - ${step}`)));
    lines.push("");
  }
  const synthesisMarked = report.synthesis && [report.synthesis.introduction, report.synthesis.conclusion].some((p) => p.support.sentences.some((t) => t.backed === false));
  if (synthesisMarked || report.sections.some((s) => shownSupport(s)?.sentences.some((t) => t.backed === false))) {
    lines.push("⚠ marks sentences that share few words with the quotes that were found, or have a number, unit, month, \"not\", direction such as \"higher\", or \"significant\" that the quotes don't back.", "");
  }
  lines.push("---", "", EXPORT_NOTE, "");
  return lines.join("\n");
}

/** BibTeX values are braced; braces and backslashes inside them would break the entry. */
const bib = (value: string) => value.replace(/[{}\\]/g, "");

/** BibTeX entries for the scholarly works the answer cites, or a report's sections cite, each once; undefined when there are none. */
export function answerToBibtex(answer: SavedAnswer): string | undefined {
  const entries = new Map<string, string>();
  for (const section of answer.report ? answer.report.sections : [answer]) addBibtex(section, entries);
  return entries.size ? `${[...entries.values()].join("\n\n")}\n` : undefined;
}

function addBibtex(answer: SavedAnswer, entries: Map<string, string>): void {
  for (const { docId } of answer.evidence) {
    const local = answer.works?.[docId];
    if (local && (local.title || local.doi)) {
      addLocalBibtex(local, sourceTitle(answer, docId).replace(/ \(part \d+ of \d+\)$/, ""), entries);
      continue;
    }
    const citation = answer.citations[docId];
    if (!citation?.work) continue;
    const paper = docId.replace(/#\d+$/, "");
    const { authors, year, doi, venue, pmid, pmcid, patent, texkey } = citation.work;
    // A patent is a @misc with its publication number, which plain BibTeX and biblatex both read.
    if (patent) {
      const key = `patent_${patent.number}`;
      const fields: Array<[string, string | number | undefined]> = [
        ["title", citation.title.replace(/ \([A-Z]{2}\d+[A-Z]\d?\)$/, "")],
        ["author", authors.length ? authors.join(" and ") : undefined],
        ["year", year],
        ["howpublished", `Patent ${patent.number}${patent.applicant ? `, ${patent.applicant}` : ""}`],
        ["url", citation.url],
        ["note", `Retrieved from ${citation.source} on ${citation.retrievedAt.slice(0, 10)}`],
      ];
      const body = fields
        .filter(([, value]) => value !== undefined)
        .map(([name, value]) => `  ${name} = {${bib(String(value))}}`)
        .join(",\n");
      entries.set(key, `@misc{${key},\n${body}\n}`);
      continue;
    }
    // arXiv papers are cited as arXiv's own BibTeX does: a @misc with the identifier as eprint.
    const eprint = paper.startsWith("arxiv:") ? paper.slice("arxiv:".length) : undefined;
    // Repository works from DataCite are a @misc published by their repository, not a journal article.
    const repository = paper.startsWith("datacite:");
    // An INSPIRE record is keyed by its TeX key ("Aad:2012tfa"), as INSPIRE's own BibTeX and physicists' papers are.
    const key = texkey && /^[\w:.-]+$/.test(texkey)
      ? texkey
      : eprint
      ? `arxiv_${eprint.replace(/[^\w]/g, "_")}`
      : repository
        ? `datacite_${paper.slice("datacite:".length).replace(/[^\w]/g, "_")}`
        : paper.startsWith("europepmc:")
          ? `europepmc_${paper.slice("europepmc:".length).replace(/[^\w]/g, "_")}`
          : paper.startsWith("inspire:")
            ? `inspire_${paper.slice("inspire:".length)}`
            : `openalex_${paper.replace(/^openalex:/, "")}`;
    const fields: Array<[string, string | number | undefined]> = [
      ["title", citation.title],
      ["author", authors.length ? authors.join(" and ") : undefined],
      ["year", year],
      ...(eprint
        ? ([
            ["eprint", eprint],
            ["archivePrefix", "arXiv"],
          ] as Array<[string, string]>)
        : ([[venue && !repository ? "journal" : "howpublished", venue ?? citation.source]] as Array<[string, string]>)),
      ["doi", doi],
      // Biomedical journals and grant forms ask for these, so an answer's papers carry them where the source gave them.
      ["pmid", pmid],
      ["pmcid", pmcid],
      ["url", citation.url],
      ["note", `Retrieved from ${citation.source} on ${citation.retrievedAt.slice(0, 10)}`],
    ];
    const body = fields
      .filter(([, value]) => value !== undefined)
      .map(([name, value]) => `  ${name} = {${bib(String(value))}}`)
      .join(",\n");
    entries.set(key, `@${venue && !eprint && !repository ? "article" : "misc"}{${key},\n${body}\n}`);
  }
}

/** A BibTeX entry for a paper from the user's library, keyed by its DOI, or by its file name without one. */
function addLocalBibtex(work: DocumentWork, fileName: string, entries: Map<string, string>): void {
  const key = work.doi ? `doi_${work.doi.toLowerCase().replace(/[^\w]/g, "_")}` : `local_${fileName.toLowerCase().replace(/\.[^.]+$/, "").replace(/[^\w]/g, "_")}`;
  const fields: Array<[string, string | number | undefined]> = [
    ["title", work.title],
    ["author", work.authors.length ? work.authors.join(" and ") : undefined],
    ["year", work.year],
    [work.venue ? "journal" : "howpublished", work.venue],
    ["doi", work.doi],
    ["url", work.doi ? `https://doi.org/${work.doi}` : undefined],
    ["note", `From the user's library: ${fileName}`],
  ];
  const body = fields
    .filter(([, value]) => value !== undefined)
    .map(([name, value]) => `  ${name} = {${bib(String(value))}}`)
    .join(",\n");
  entries.set(key, `@${work.venue ? "article" : "misc"}{${key},\n${body}\n}`);
}

/** A file name for an exported answer, e.g. "kovrune-how-to-create-an-activity-diagram-2026-10-25.md". */
export function exportFileName(answer: SavedAnswer, extension: "md" | "bib"): string {
  const words = answer.question
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, "-")
    .replace(/^-+|-+$/g, "");
  // Long questions are cut at a word boundary, so no word is cut in half.
  const cut = words.length > 50 ? words.slice(0, words.lastIndexOf("-", 50)) || words.slice(0, 50) : words;
  const slug = cut || "answer";
  return `kovrune-${slug}-${answer.askedAt.slice(0, 10)}.${extension}`;
}
