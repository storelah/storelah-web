/**
 * LangSmith tracing. Two projects, one per flow:
 *   STORELAH-BUILD-APP            prompt -> blueprint -> rows
 *   STORELAH-INGEST-DATA-AND-BIN  audio/text -> transcript -> decide (Jev) -> extract -> validate -> save
 * Each flow is one root run; every model call inside it (Qwen through the AI SDK, Jev, Qwen3-ASR)
 * is a child span with its inputs, outputs and duration. Enabled by LANGSMITH_TRACING=true plus
 * LANGSMITH_API_KEY; otherwise every wrapper is a plain pass-through.
 */
import * as ai from "ai";
import { wrapAISDK } from "langsmith/experimental/vercel";
import { traceable } from "langsmith/traceable";

export const PROJECTS = {
  build: "STORELAH-BUILD-APP",
  ingest: "STORELAH-INGEST-DATA-AND-BIN",
} as const;

export function tracingEnabled(): boolean {
  return process.env.LANGSMITH_TRACING === "true" && !!process.env.LANGSMITH_API_KEY;
}

/** The AI SDK's generateText, logged to LangSmith as an LLM run when tracing is on. */
export const { generateText } = wrapAISDK(ai);

/** Buffers (audio) are replaced by their size so a trace never carries the recording itself. */
function safe(value: unknown): unknown {
  if (Buffer.isBuffer(value)) return { bytes: value.length };
  if (typeof value === "function") return "[callback]";
  if (Array.isArray(value)) return value.map(safe);
  if (value && typeof value === "object") return Object.fromEntries(Object.entries(value as Record<string, unknown>).map(([k, v]) => [k, safe(v)]));
  return value;
}

/**
 * Wraps an async function as a LangSmith run. `project` is set on the root run of a flow only;
 * nested runs land in their parent's project automatically.
 */
export function traced<A extends unknown[], R>(
  name: string,
  fn: (...args: A) => Promise<R>,
  opts: { project?: keyof typeof PROJECTS; runType?: "chain" | "llm" | "tool" | "parser" } = {},
): (...args: A) => Promise<R> {
  // traceable's generic return type does not resolve to a callable for an open generic, hence the cast.
  const wrapped = traceable(fn as (...args: unknown[]) => Promise<unknown>, {
    name,
    run_type: opts.runType ?? "chain",
    ...(opts.project ? { project_name: PROJECTS[opts.project] } : {}),
    processInputs: (inputs) => safe(inputs) as Record<string, unknown>,
  }) as unknown as (...args: A) => Promise<R>;
  return (...args: A) => wrapped(...args);
}
