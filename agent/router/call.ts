/**
 * The single Jev call of a turn, wrapped so the hot path can never hang or throw: every failure comes back as a
 * RouterCall with `answers: null` and an error kind, which `decideRoute` turns into a clarification (ingest-looking
 * input) or a hand-off to the LLM. No retries: a retry cannot land inside an 800 ms budget, and the worker may re-fire
 * the call itself when the transcript changes.
 */
import { askJev, jevAvailable } from "@/lib/ai/jev";
import type { JevAnswer, ParsedValues, RouterCall, SchemaSnapshot, TurnState } from "../contracts";
import { buildRouterQuestions, routerState } from "./questions";

export type CallOptions = { model: string; timeoutMs: number; signal?: AbortSignal };

function isTimeout(e: unknown, signal: AbortSignal | undefined): boolean {
  const err = e as { name?: string; message?: string; cause?: { name?: string } } | null;
  if (signal?.aborted) return false; // the caller cancelled: an error, not our timeout
  return err?.name === "TimeoutError" || err?.cause?.name === "TimeoutError" || err?.name === "AbortError" || /timed? ?out|aborted/i.test(err?.message ?? "");
}

export async function callRouter(schema: SchemaSnapshot, turn: TurnState, parsed: ParsedValues, opts: CallOptions): Promise<RouterCall> {
  const base = { turnId: turn.turnId, transcript: turn.transcript, parsed };
  const started = Date.now();
  if (!jevAvailable()) return { ...base, answers: null, error: "unavailable", errorMessage: "No Jev route configured", model: null, ms: 0 };
  try {
    const state = routerState(schema, turn, parsed);
    const questions = buildRouterQuestions(schema, turn, parsed);
    const res = await askJev(state, questions, { model: opts.model, timeoutMs: opts.timeoutMs, signal: opts.signal, maxRetries: 0 });
    const answers: Record<string, JevAnswer> = {};
    for (const [k, a] of Object.entries(res.answers)) answers[k] = { choice: a.choice, probabilities: a.probabilities, confidence: a.confidence };
    return { ...base, answers, error: null, model: res.model, ms: Date.now() - started };
  } catch (e) {
    const message = e instanceof Error ? e.message : String(e);
    return { ...base, answers: null, error: isTimeout(e, opts.signal) ? "timeout" : "error", errorMessage: message.slice(0, 300), model: null, ms: Date.now() - started };
  }
}

// Lives in its own module so code (and tests) can build a timed-out call without loading the Jev client and its DB logger.
export { timedOutCall } from "./timeout";
