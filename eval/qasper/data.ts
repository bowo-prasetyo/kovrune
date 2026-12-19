// QASPER (Dasigi et al., 2021): questions written by NLP researchers about full NLP papers, each answered by
// one or more annotators with an answer and the paragraphs that support it. Kovrune reads each paper as a
// document, answers the question as it would a user's, and is scored two ways (metrics.ts).
//
// The dataset is CC BY 4.0 and is not committed: `ensureSplit` downloads the release tarball from the
// authors' bucket, checks its SHA-256 and unpacks it into eval/qasper/data/ (ignored by git).

import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import type { SourceDocument } from "../../src/tools/search.ts";

export const QASPER_VERSION = "0.3";
export const DATA_DIR = fileURLToPath(new URL("./data/", import.meta.url));

export type QasperSplitName = "train" | "dev" | "test";

/** The release tarballs, pinned by SHA-256 so every run reads the same questions. */
const TARBALLS = {
  "train-dev": {
    url: "https://qasper-dataset.s3.us-west-2.amazonaws.com/qasper-train-dev-v0.3.tgz",
    sha256: "a28fdf966db827bcee3d873107d6b6669864fb7ca8fbf73a192f5e39191bdb5a",
  },
  test: {
    url: "https://qasper-dataset.s3.us-west-2.amazonaws.com/qasper-test-and-evaluator-v0.3.tgz",
    sha256: "72a52a41193e2838b8074f80ac074b94f956b84886c36a61c58a7df4171bdd72",
  },
} as const;

export interface QasperAnswer {
  unanswerable: boolean;
  extractive_spans: string[];
  yes_no: boolean | null;
  free_form_answer: string;
  /** Whole paragraphs, section names, or "FLOAT SELECTED: <caption>" for a table or figure. */
  evidence: string[];
  highlighted_evidence: string[];
}

export interface QasperQuestion {
  question: string;
  question_id: string;
  answers: Array<{ answer: QasperAnswer; annotation_id?: string }>;
}

export interface QasperPaper {
  title: string;
  abstract: string;
  full_text: Array<{ section_name: string | null; paragraphs: string[] }>;
  figures_and_tables?: Array<{ file: string; caption: string }>;
  qas: QasperQuestion[];
}

/** A split as released: arXiv ID to paper. */
export type QasperSplit = Record<string, QasperPaper>;

export function splitFile(split: QasperSplitName, dir = DATA_DIR): string {
  return join(dir, `qasper-${split}-v${QASPER_VERSION}.json`);
}

/** Downloads and unpacks the split's tarball unless its JSON is already in `dir`; returns the split. */
export async function ensureSplit(split: QasperSplitName, dir = DATA_DIR): Promise<QasperSplit> {
  const file = splitFile(split, dir);
  if (!existsSync(file)) {
    const tarball = TARBALLS[split === "test" ? "test" : "train-dev"];
    await mkdir(dir, { recursive: true });
    console.log(`Downloading ${tarball.url}…`);
    const response = await fetch(tarball.url);
    if (!response.ok) throw new Error(`QASPER download failed: HTTP ${response.status} for ${tarball.url}`);
    const bytes = Buffer.from(await response.arrayBuffer());
    const sha256 = createHash("sha256").update(bytes).digest("hex");
    if (sha256 !== tarball.sha256) throw new Error(`QASPER tarball ${tarball.url} has SHA-256 ${sha256}, expected ${tarball.sha256}`);
    const archive = join(dir, tarball.url.split("/").at(-1)!);
    await writeFile(archive, bytes);
    execFileSync("tar", ["xzf", archive, "-C", dir]);
    if (!existsSync(file)) throw new Error(`QASPER tarball ${archive} did not contain ${file}`);
  }
  return JSON.parse(await readFile(file, "utf8")) as QasperSplit;
}

/** One annotator's answer, as the official evaluator reads it (qasper_evaluator.py, get_answers_and_evidence). */
export interface Reference {
  type: "extractive" | "abstractive" | "boolean" | "none";
  /** The answer string the evaluator compares with: spans joined by ", ", the free-form answer, "Yes", "No" or "Unanswerable". */
  answer: string;
  /** Extractive answers: each span, trimmed. */
  spans: string[];
  evidence: string[];
}

export function references(question: QasperQuestion, textEvidenceOnly = false): Reference[] {
  return question.answers.map(({ answer: a }) => {
    if (a.unanswerable) return { type: "none" as const, answer: "Unanswerable", spans: [], evidence: [] };
    const evidence = textEvidenceOnly ? a.evidence.filter((text) => !text.includes("FLOAT SELECTED")) : a.evidence;
    if (a.extractive_spans.length) return { type: "extractive" as const, answer: a.extractive_spans.join(", "), spans: a.extractive_spans.map((s) => s.trim()), evidence };
    if (a.free_form_answer) return { type: "abstractive" as const, answer: a.free_form_answer, spans: [], evidence };
    if (a.yes_no !== null) return { type: "boolean" as const, answer: a.yes_no ? "Yes" : "No", spans: [], evidence };
    throw new Error(`QASPER question ${question.question_id}: an annotation without an answer`);
  });
}

/** A stretch of the document's text that QASPER can name as evidence: a paragraph, a section name or a caption. */
export interface EvidenceUnit {
  /** The string QASPER's evidence lists use for it. */
  evidence: string;
  start: number;
  end: number;
}

export interface PaperDocument {
  document: SourceDocument;
  units: EvidenceUnit[];
}

/**
 * A paper as one Markdown document: its title, the abstract, each section under its name, and the
 * captions of its tables and figures, whose contents QASPER does not give. The text is QASPER's,
 * unchanged, so its evidence paragraphs can be found in it by position.
 */
export function paperDocument(id: string, paper: QasperPaper): PaperDocument {
  let text = "";
  const units: EvidenceUnit[] = [];
  const add = (prefix: string, body: string, evidence?: string) => {
    if (text) text += "\n\n";
    text += prefix;
    const start = text.length;
    text += body;
    if (evidence !== undefined) units.push({ evidence, start, end: text.length });
  };
  add("# ", paper.title);
  if (paper.abstract.trim()) {
    add("## ", "Abstract");
    add("", paper.abstract, paper.abstract);
  }
  for (const section of paper.full_text) {
    if (section.section_name?.trim()) add("## ", section.section_name, section.section_name);
    for (const paragraph of section.paragraphs) if (paragraph.trim()) add("", paragraph, paragraph);
  }
  const captions = (paper.figures_and_tables ?? []).filter((f) => f.caption.trim());
  if (captions.length) {
    add("## ", "Figures and tables");
    for (const { caption } of captions) add("", caption, `FLOAT SELECTED: ${caption}`);
  }
  return { document: { id: documentId(id), title: paper.title, text }, units };
}

/** A document ID from an arXiv ID: "1911.10742" becomes "qasper-1911-10742". */
export function documentId(arxivId: string): string {
  return `qasper-${arxivId.replace(/[^a-z0-9]+/gi, "-").toLowerCase()}`;
}

export interface SampledQuestion {
  paperId: string;
  question: QasperQuestion;
}

/**
 * `count` questions of the split, the same for the same seed: every question, ordered by ID, shuffled
 * by a seeded generator, the first `count` taken. Question IDs are content hashes, so the order does not
 * depend on how the JSON lists papers.
 */
export function sampleQuestions(split: QasperSplit, { count, seed }: { count: number; seed: number }): SampledQuestion[] {
  const all = Object.entries(split)
    .flatMap(([paperId, paper]) => paper.qas.map((question) => ({ paperId, question })))
    .sort((a, b) => (a.question.question_id < b.question.question_id ? -1 : a.question.question_id > b.question.question_id ? 1 : 0));
  const random = mulberry32(seed);
  for (let i = all.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [all[i], all[j]] = [all[j]!, all[i]!];
  }
  return all.slice(0, count);
}

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** The split cut down to the sampled questions, for the official evaluator, which scores every question it is given. */
export function goldSubset(split: QasperSplit, sampled: SampledQuestion[]): QasperSplit {
  const wanted = new Set(sampled.map((s) => s.question.question_id));
  const subset: QasperSplit = {};
  for (const [paperId, paper] of Object.entries(split)) {
    const qas = paper.qas.filter((q) => wanted.has(q.question_id));
    if (qas.length) subset[paperId] = { ...paper, qas };
  }
  return subset;
}
