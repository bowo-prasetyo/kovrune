// Whether two report-suite runs repeat, and whether a run used the model server's prompt cache
// (harness 0.130.0). With llama-server's prompt cache on, a reply depends on the requests before it, so
// an unchanged planning prompt gave a different plan once an earlier report had changed
// (docs/report-mode.md#the-overview-spread-across-documents-harness-01290). bench:report turns the cache
// off by default, as bench:endpoint does, and these say whether that made its runs repeat.

/** A recorded report run, as far as these need it. */
export interface RecordedReportRun {
  environment: { extraBody?: Record<string, unknown> };
  results: Array<{
    suite: string;
    taskId: string;
    plan: { title: string; sections: string[] };
    sections: Array<{ question: string; answer: string; status: string; quotesFound: boolean; cachedTokens?: number }>;
  }>;
}

/**
 * Whether a report run used the prompt cache: yes if any section's replies reused cached prompt tokens,
 * no if the run turned it off (cache_prompt: false) or every section reported none, unknown otherwise.
 */
export function reportUsedPromptCache(run: RecordedReportRun): boolean | undefined {
  const sections = run.results.flatMap((r) => r.sections);
  if (sections.some((s) => (s.cachedTokens ?? 0) > 0)) return true;
  if (run.environment.extraBody?.cache_prompt === false) return false;
  if (sections.length && sections.every((s) => s.cachedTokens === 0)) return false;
  return undefined;
}

export interface ReportRepeat {
  taskId: string;
  suite: string;
  /** Same title and the same questions, in order. */
  planSame: boolean;
  /** Sections with the same question, answer, status and label, when the plan is the same. */
  sectionsSame: number;
  sections: number;
}

/** Report by report, whether the reports both runs wrote are the same: the plan, then each section. */
export function compareReportRuns(a: RecordedReportRun, b: RecordedReportRun): ReportRepeat[] {
  return a.results.flatMap((x) => {
    const y = b.results.find((r) => r.taskId === x.taskId);
    if (!y) return [];
    const planSame = x.plan.title === y.plan.title && JSON.stringify(x.plan.sections) === JSON.stringify(y.plan.sections);
    const sectionsSame = planSame
      ? x.sections.filter((s, i) => {
          const t = y.sections[i];
          return t && s.question === t.question && s.answer === t.answer && s.status === t.status && s.quotesFound === t.quotesFound;
        }).length
      : 0;
    return [{ taskId: x.taskId, suite: x.suite, planSame, sectionsSame, sections: Math.max(x.sections.length, y.sections.length) }];
  });
}
