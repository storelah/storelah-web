/**
 * Jev by TypeSafe AI through the AI SDK's evaluation API. Jev is a decision model, not a text
 * generator: it takes a `state` (the transcript) and typed questions and answers each Choice
 * question with the chosen option, the full probability distribution (sums to ~1, rounded to
 * two decimals) and a confidence. That is the binning step: which app, which table, which labels.
 *
 * Reached either directly (TypeSafe key) or through Vercel AI Gateway (gateway key or OIDC token);
 * see env.jev(). Every call is logged to LangSmith with the distributions when tracing is on.
 */
import { experimental_evaluate as evaluate, type Experimental_EvaluationQuestion } from "ai";
import { createGateway } from "@ai-sdk/gateway";
import { createTypeSafeAi } from "@ai-sdk/typesafe-ai";
import { env } from "@/lib/env";
import { traced } from "./tracing";
import { clip } from "@/lib/usage/payload";
import { logModelCall } from "@/lib/usage/queue";

export type ChoiceQuestion = {
  type: "choice";
  instructions: string;
  /** option key -> description: a string, a structured {what, examples, ...} object, a list, or null */
  criteria: Record<string, string | string[] | Record<string, unknown> | null>;
};

export type ChoiceAnswer = {
  type: "choice";
  choice: string;
  probabilities: Record<string, number>;
  confidence: number;
};

export type JevResult = { model: string; route: "typesafe" | "gateway"; answers: Record<string, ChoiceAnswer>; ms: number; rounding?: unknown };

export function jevAvailable(): boolean {
  return env.jev() !== null;
}

/**
 * `modelId` overrides the env model on the "typesafe" route only (e.g. the voice agent pins `jev-1.13.0`): the gateway
 * knows Jev by its own id and none of TypeSafe's aliases, so there the override is ignored.
 */
function model(modelId?: string) {
  const base = env.jev();
  if (!base) throw new Error("No Jev route: set TYPESAFE_AI_API_KEY or AI_GATEWAY_API_KEY");
  const cfg = base.route === "typesafe" && modelId ? { ...base, model: modelId } : base;
  if (cfg.route === "typesafe") return { cfg, model: createTypeSafeAi({ apiKey: cfg.apiKey }).evaluationModel(cfg.model) };
  return { cfg, model: createGateway(cfg.apiKey ? { apiKey: cfg.apiKey } : {}).evaluationModel(cfg.model) };
}

/**
 * TypeSafe's confidence statistic, derived from how concentrated the distribution is:
 * (n * pmax - 1) / (n - 1), which is 1 for a certain answer and 0 for a uniform one.
 * Used when the provider metadata does not carry Jev's own figure (e.g. through the gateway).
 */
function concentration(probabilities: Record<string, number>): number {
  const ps = Object.values(probabilities);
  const n = ps.length;
  if (n < 2) return 1;
  return Math.max(0, Math.min(1, (n * Math.max(...ps) - 1) / (n - 1)));
}

/**
 * Per-call options. Defaults are the capture pipeline's: env model, 15 s, one retry. The voice agent's hot path passes a
 * pinned model, a sub-second timeout, its own abort signal (a newer turn supersedes the call) and no retries, since a
 * retry cannot land inside its budget.
 */
export type AskJevOptions = { model?: string; timeoutMs?: number; signal?: AbortSignal; maxRetries?: number };

export const askJev = traced(
  "jev.evaluate",
  async (state: string, questions: Record<string, ChoiceQuestion>, opts: AskJevOptions = {}): Promise<JevResult> => {
    const { cfg, model: evaluationModel } = model(opts.model);
    const timeout = AbortSignal.timeout(opts.timeoutMs ?? 15_000);
    const started = Date.now();
    // Jev is not a chat model, so it bypasses the Qwen middleware: its call is logged here, success or failure.
    const request = { state: clip(state), questions: Object.fromEntries(Object.entries(questions).map(([k, q]) => [k, { instructions: clip(q.instructions, 300), options: Object.keys(q.criteria) }])) };
    let res;
    try {
      res = await evaluate({
        model: evaluationModel,
        state,
        questions: questions as Record<string, Experimental_EvaluationQuestion>,
        maxRetries: opts.maxRetries ?? 1,
        abortSignal: opts.signal ? AbortSignal.any([opts.signal, timeout]) : timeout,
      });
    } catch (e) {
      logModelCall({ model: cfg.model, provider: cfg.route, durationMs: Date.now() - started, error: e, payload: request });
      throw e;
    }
    const meta = res.providerMetadata as { typesafe?: { confidence?: Record<string, number> } } | undefined;
    const answers: Record<string, ChoiceAnswer> = {};
    for (const [key, raw] of Object.entries(res.answers as Record<string, { type: string; choice?: string; probabilities?: Record<string, number> }>)) {
      if (raw.type !== "choice" || !raw.choice) continue;
      const probabilities = raw.probabilities ?? { [raw.choice]: 1 };
      answers[key] = { type: "choice", choice: raw.choice, probabilities, confidence: meta?.typesafe?.confidence?.[key] ?? concentration(probabilities) };
    }
    logModelCall({
      model: cfg.model,
      provider: cfg.route,
      inputTokens: res.usage.inputTokens,
      outputTokens: res.usage.outputTokens,
      durationMs: Date.now() - started,
      payload: { ...request, servedBy: res.response.modelId, answers: Object.fromEntries(Object.entries(answers).map(([k, a]) => [k, { choice: a.choice, confidence: Math.round(a.confidence * 100) / 100 }])) },
    });
    return { model: `${cfg.route}:${res.response.modelId}`, route: cfg.route, answers, ms: Date.now() - started, rounding: res.rounding };
  },
  { runType: "llm" },
);
