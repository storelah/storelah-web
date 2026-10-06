/**
 * The agent's LLM: Qwen through DashScope's OpenAI-compatible endpoint, via the LiveKit OpenAI plugin.
 *
 * Qwen3 models think before answering by default when streaming (`reasoning_content` chunks first); measured on
 * qwen3.8-flash that delays the first spoken token by seconds, which a voice turn cannot afford. DashScope switches it
 * off with a top-level `enable_thinking: false`, which the plugin's options do not expose, so it is added to every
 * request through `chat`'s `extraKwargs` (merged into the request body as model options).
 *
 * Usage: the framework's stream already asks for `stream_options: { include_usage: true }` (agents inference
 * LLMStream), so DashScope ends every completed stream with a chunk carrying prompt and completion tokens. `chat`
 * watches each stream it returns (its `next` and `close`, the only two calls the framework's llmNode makes) and
 * reports one `LlmCallUsage` per request: when the stream ends, or when it is closed early (a discarded preemptive
 * generation, a user interruption). A stream closed early never receives the usage chunk although the provider has
 * read the prompt, so its input is estimated from the chat context's size (≈ 4 characters per token, tools excluded:
 * a lower bound) and flagged `estimated`. Watching adds one comparison per chunk; the report itself is synchronous.
 *
 * Activity: with an `activity` tracker each request is "thinking" on the record button's activity ring from the request
 * until its first streamed content (or tool call), its end, or its early close (watchThinking).
 */
import type { llm } from "@livekit/agents";
import type { ActivityTracker } from "@/lib/audio/activity";
import * as openai from "@livekit/agents-plugin-openai";
import type { AgentConfig } from "../config";
import { ACTIVITY_LINE } from "../livekit/activity";

export type LlmStep = "llm.answer" | "llm.tool" | "llm.preemptive";

export type LlmCallUsage = {
  /** llm.tool: the reply asked for a tool call. llm.preemptive: closed before it finished (discarded or interrupted). */
  step: LlmStep;
  model: string;
  inputTokens: number;
  outputTokens: number;
  durationMs: number;
  /** ms from the request to the first streamed content or tool-call chunk; null when none arrived. */
  firstTokenMs?: number | null;
  /** True when the tokens are estimated (a stream closed before the provider's usage chunk). */
  estimated: boolean;
  error?: unknown;
};

const CHARS_PER_TOKEN = 4;

function estimateTokens(chatCtx: llm.ChatContext | undefined): number {
  try {
    return chatCtx ? Math.ceil(JSON.stringify(chatCtx.toJSON({ excludeTimestamp: true })).length / CHARS_PER_TOKEN) : 0;
  } catch {
    return 0;
  }
}

export class QwenLLM extends openai.LLM {
  readonly #onUsage: ((u: LlmCallUsage) => void) | undefined;
  readonly #activity: ActivityTracker | null;

  constructor(q: ReturnType<AgentConfig["qwen"]>, opts: { onUsage?: (u: LlmCallUsage) => void; activity?: ActivityTracker | null } = {}) {
    super({ model: q.llmModel, baseURL: `${q.baseUrl}/compatible-mode/v1`, apiKey: q.apiKey, temperature: 0.3 });
    this.#onUsage = opts.onUsage;
    this.#activity = opts.activity ?? null;
  }

  override chat(opts: Parameters<openai.LLM["chat"]>[0]): ReturnType<openai.LLM["chat"]> {
    const stream = super.chat({ ...opts, extraKwargs: { enable_thinking: false, ...opts.extraKwargs } });
    const report = this.#onUsage;
    if (report) watchUsage(stream, this.model, opts.chatCtx, report);
    if (this.#activity) watchThinking(stream, this.#activity.begin("thinking", ACTIVITY_LINE.thinking));
    return stream;
  }

  override label(): string {
    return "qwen.LLM";
  }
}

/**
 * Ends `end` (the request's "thinking") at the stream's first content or tool-call chunk, its end, an error, or close.
 * Chained over `next` / `close` like watchUsage, so both can watch one stream. Exported for tests.
 */
export function watchThinking(stream: llm.LLMStream, end: () => void): void {
  const next = stream.next.bind(stream);
  stream.next = async () => {
    try {
      const r = await next();
      if (r.done || r.value.delta?.content || r.value.delta?.toolCalls?.length) end();
      return r;
    } catch (e) {
      end();
      throw e;
    }
  };
  const close = stream.close.bind(stream);
  stream.close = () => {
    end();
    close();
  };
}

/** Wraps one stream's `next` and `close` so it reports its usage exactly once (see the file comment). Exported for tests. */
export function watchUsage(stream: llm.LLMStream, model: string, chatCtx: llm.ChatContext, report: (u: LlmCallUsage) => void): void {
  const started = Date.now();
  let usage: { promptTokens: number; completionTokens: number } | null = null;
  let outChars = 0;
  let toolCall = false;
  let firstTokenMs: number | null = null;
  let done = false;
  const finish = (closedEarly: boolean, error?: unknown) => {
    if (done) return;
    done = true;
    try {
      const estimated = !usage && closedEarly;
      report({
        step: closedEarly && !usage ? "llm.preemptive" : toolCall ? "llm.tool" : "llm.answer",
        model,
        inputTokens: usage?.promptTokens ?? (estimated ? estimateTokens(chatCtx) : 0),
        outputTokens: usage?.completionTokens ?? Math.ceil(outChars / CHARS_PER_TOKEN),
        durationMs: Date.now() - started,
        firstTokenMs,
        estimated,
        ...(error === undefined ? {} : { error }),
      });
    } catch (e) {
      console.warn(`[llm] usage report failed: ${(e as Error).message}`);
    }
  };
  const next = stream.next.bind(stream);
  stream.next = async () => {
    try {
      const r = await next();
      if (r.done) finish(false);
      else {
        const c = r.value;
        if (c.usage) usage = { promptTokens: c.usage.promptTokens, completionTokens: c.usage.completionTokens };
        if (c.delta?.content) outChars += c.delta.content.length;
        if (c.delta?.toolCalls?.length) toolCall = true;
        if (firstTokenMs === null && (c.delta?.content || c.delta?.toolCalls?.length)) firstTokenMs = Date.now() - started;
      }
      return r;
    } catch (e) {
      finish(false, e);
      throw e;
    }
  };
  const close = stream.close.bind(stream);
  stream.close = () => {
    finish(true);
    close();
  };
}
