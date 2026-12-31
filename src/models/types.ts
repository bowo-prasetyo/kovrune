// Application-facing model interface (docs/design.md §3.3).
// M0 implements the subset the benchmark needs; token counting and
// embeddings are added in M1.

export type Runtime = "webllm" | "wllama" | "local-endpoint" | "scripted";

export interface ModelInfo {
  id: string;
  runtime: Runtime;
  /** Context window the runtime was loaded with, in tokens. */
  contextLength: number;
}

export interface ChatMessage {
  role: "system" | "user" | "assistant";
  content: string;
}

export interface GenerationRequest {
  messages: ChatMessage[];
  maxTokens: number;
  temperature?: number;
  /** JSON Schema the output must match. Ignored if the runtime cannot constrain decoding. */
  responseSchema?: object;
  signal?: AbortSignal;
}

export interface GenerationUsage {
  promptTokens: number;
  completionTokens: number;
  /**
   * Prompt tokens the server took from its cache instead of processing, when it reports them
   * (OpenAI's usage.prompt_tokens_details.cached_tokens). On a slow machine, reading the prompt is
   * most of a step's time, so the tokens processed (promptTokens − cachedTokens) are what it costs.
   */
  cachedTokens?: number;
  /** Time the server spent processing the prompt, in ms, when it reports it (llama.cpp's timings.prompt_ms). */
  promptMs?: number;
}

export interface GenerationChunk {
  text: string;
  done: boolean;
  /** Present on the final chunk when the runtime reports it. */
  usage?: GenerationUsage;
  /**
   * Why generation stopped, on the final chunk when the runtime reports it: "length" means the reply
   * reached maxTokens and is cut off, which servers that report no usage can still say.
   */
  finishReason?: string;
}

/**
 * A model that can no longer run, such as a WebLLM model whose GPU device was lost: every later call
 * fails the same way until it is loaded again. Steps that carry on when a call fails (the answer
 * checks, translation) pass this error on instead, so the answer isn't given as if they had run.
 */
export class ModelLostError extends Error {
  override name = "ModelLostError";
}

export interface LanguageModel {
  readonly info: ModelInfo;
  generate(request: GenerationRequest): AsyncIterable<GenerationChunk>;
  supportsConstrainedDecoding(): boolean;
  dispose(): Promise<void>;
}

/** Reasoning models may emit a think block even when asked not to; agents never see it. */
export function stripThinking(text: string): string {
  return text.replace(/<think>[\s\S]*?(<\/think>|$)/g, "").trim();
}
