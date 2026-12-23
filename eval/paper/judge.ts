// The model judges its own answer (paper Section 6, Appendix B): for every labelled answer of one model, ask
// that model, through a llama.cpp server, whether the answer gives the specific information the question asks
// for, not whether it is true. One short call per answer, at temperature 0, with the reply constrained to
// {"answersQuestion": boolean}. The prompt was fixed before any result was seen on the dev answers and is
// unchanged. Resumable: answers already in the output file are skipped. fixes.ts reads the verdicts.
//
//   llama-server -m Qwen3.5-4B-Q4_K_M.gguf -c 4096 -np 1 --jinja --port 8080
//   npm run paper:judge -- rows.json --model qwen3.5-4b-q4km --out eval/results/paper-v1/fixes/judge-qwen3.5-4b-q4km.json

import { access, readFile, writeFile } from "node:fs/promises";
import { parseArgs } from "node:util";
import type { EntailmentRow } from "./entailment-rows.ts";

export interface JudgeVerdict {
  set: EntailmentRow["set"];
  model: string;
  question: string;
  answer: string;
  passed: boolean;
  /** The model's verdict; null when its reply could not be read. */
  answersQuestion: boolean | null;
  ms: number;
}

export const JUDGE_SYSTEM = "You check whether an answer actually answers a question. You do not judge whether it is true.";
export const judgePrompt = (question: string, answer: string) =>
  `Question: ${question}\n\nAnswer: ${answer}\n\nDoes the answer give the specific information the question asks for, such as the names, numbers, method, place, time or outcome asked about? An answer that only repeats the question's words, or describes the thing in general terms without saying what it is, does not. Ignore whether the answer is true or well supported.`;
const schema = { type: "object", properties: { answersQuestion: { type: "boolean" } }, required: ["answersQuestion"] };

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: { model: { type: "string" }, out: { type: "string" }, endpoint: { type: "string", default: "http://127.0.0.1:8080" } },
});
if (positionals.length !== 1 || !values.model || !values.out) {
  console.error("Usage: judge.ts rows.json --model MODEL --out verdicts.json [--endpoint http://127.0.0.1:8080]");
  process.exit(1);
}
const rows = (JSON.parse(await readFile(positionals[0]!, "utf8")) as EntailmentRow[]).filter((r) => r.model === values.model);
let done: JudgeVerdict[] = [];
try {
  await access(values.out);
  done = JSON.parse(await readFile(values.out, "utf8")) as JudgeVerdict[];
} catch {}
for (let i = done.length; i < rows.length; i++) {
  const r = rows[i]!;
  const start = performance.now();
  const response = await fetch(`${values.endpoint}/v1/chat/completions`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      model: values.model,
      temperature: 0,
      max_tokens: 30,
      cache_prompt: false,
      chat_template_kwargs: { enable_thinking: false },
      response_format: { type: "json_schema", json_schema: { name: "verdict", schema, strict: true } },
      messages: [
        { role: "system", content: JUDGE_SYSTEM },
        { role: "user", content: judgePrompt(r.question, r.answer) },
      ],
    }),
  });
  const body = (await response.json()) as { choices?: { message?: { content?: string } }[] };
  let answersQuestion: boolean | null = null;
  try {
    const verdict = JSON.parse(body.choices?.[0]?.message?.content ?? "") as { answersQuestion?: unknown };
    if (typeof verdict.answersQuestion === "boolean") answersQuestion = verdict.answersQuestion;
  } catch {}
  done.push({ set: r.set, model: r.model, question: r.question, answer: r.answer, passed: r.passed, answersQuestion, ms: Math.round(performance.now() - start) });
  if (i % 10 === 0 || i === rows.length - 1) {
    await writeFile(values.out, `${JSON.stringify(done, null, 1)}\n`);
    console.log(`${i + 1}/${rows.length}`);
  }
}
await writeFile(values.out, `${JSON.stringify(done, null, 1)}\n`);
