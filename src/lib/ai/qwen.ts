/**
 * Qwen via Alibaba Cloud Model Studio, through its OpenAI-compatible endpoint
 * and the Vercel AI SDK. Three models: a strong one for turning a prompt into an
 * app, a fast one for per-capture extraction, and a coder that writes the React
 * file of a coded view.
 *
 * Structured output: Model Studio's `json_schema` strict mode is not available
 * in the Singapore region, so we use JSON mode (`json_object`) and validate
 * every response with Ajv, repairing once with the validation errors.
 */
import { AsyncLocalStorage } from "node:async_hooks";
import { createOpenAICompatible } from "@ai-sdk/openai-compatible";
import { APICallError, Output, wrapLanguageModel, type LanguageModelMiddleware } from "ai";
import { generateText } from "./tracing";
import type { TSchema } from "@sinclair/typebox";
import { env } from "@/lib/env";
import { validateAgainst } from "@/lib/registry/validate";
import { repairMessage, withSchema } from "@/prompts/PROMPTS-SHARED/JSON-REPAIR/repair";
import { fixedTemperature, isCoder, needsThinking, type BuildModelId } from "./models";
import { markExhausted } from "./usage";
import { currentUsage, withUsageStep, type UsageContext } from "@/lib/usage/context";
import { contentText, promptPayload, responsePayload, type ToolCallSummary } from "@/lib/usage/payload";
import { logModelCall } from "@/lib/usage/queue";
import { currentDefaultBuildModel, currentDefaultCoder } from "./build-models";

function provider() {
  const cfg = env.dashscope();
  return createOpenAICompatible({
    name: "qwen",
    baseURL: `${cfg.baseUrl}/compatible-mode/v1`,
    apiKey: cfg.apiKey,
    supportsStructuredOutputs: false, // json_object mode; schema is enforced by Ajv below
    // Streamed replies (the build chat) report their tokens only when asked to; without this they log 0 tokens and no cost.
    includeUsage: true,
    // Qwen3 hybrid models can "think" before answering, which multiplies latency for
    // a short JSON reply (an 83 s extraction was observed). Turned off for every call,
    // except on the models Model Studio only runs with thinking on (models.ts).
    // A few third-party models also reject any temperature: it is dropped for them.
    transformRequestBody: (body) => {
      const id = String(body.model ?? "");
      const out: Record<string, unknown> = { ...body, enable_thinking: needsThinking(id) };
      if (fixedTemperature(id)) delete out.temperature;
      return out;
    },
  });
}

/** Counted against Model Studio's free quota: 403 with a free-tier code once a model's quota is used up. */
function isQuotaExhausted(e: unknown): boolean {
  return APICallError.isInstance(e) && e.statusCode === 403 && /free.?tier|free.?quota|AllocationQuota/i.test(`${e.message} ${e.responseBody ?? ""}`);
}

/**
 * Logs every call to the usage queue (src/lib/usage: tokens, duration, errors, costed at flush into the daily rollup,
 * which also keeps the per-model totals of the free-quota picker; the trimmed payload is built only for calls the debug
 * log keeps, hence the thunks), and marks a model used up when Model Studio refuses
 * it for that. Never changes or fails the call itself: logging is a synchronous push onto an in-memory buffer.
 *
 * `created` is the usage context at the moment the model was created (inside the request). A stream is pulled by
 * whoever reads the response, which may be outside the request's async context; the call then falls back to it.
 */
function usageMiddleware(created: UsageContext | undefined): LanguageModelMiddleware {
  return {
    wrapGenerate: async ({ doGenerate, model, params }) => {
      const started = Date.now();
      try {
        const result = await doGenerate();
        const { text, toolCalls } = contentText(result.content);
        logModelCall({
          model: model.modelId,
          context: created,
          inputTokens: result.usage.inputTokens.total,
          outputTokens: result.usage.outputTokens.total,
          durationMs: Date.now() - started,
          payload: () => ({ ...promptPayload(params), ...responsePayload(text, toolCalls, result.finishReason.unified) }),
        });
        return result;
      } catch (e) {
        if (isQuotaExhausted(e)) void markExhausted(model.modelId).catch(() => {});
        logModelCall({ model: model.modelId, context: created, durationMs: Date.now() - started, error: e, payload: () => promptPayload(params) });
        throw e;
      }
    },
    wrapStream: async ({ doStream, model, params }) => {
      const started = Date.now();
      let result;
      try {
        result = await doStream();
      } catch (e) {
        if (isQuotaExhausted(e)) void markExhausted(model.modelId).catch(() => {});
        logModelCall({ model: model.modelId, context: created, durationMs: Date.now() - started, error: e, payload: () => promptPayload(params) });
        throw e;
      }
      // The reply is collected as it passes (text up to a cap, tool calls by name) and logged once, when the stream ends.
      let text = "";
      const toolCalls: ToolCallSummary[] = [];
      let usage: { inputTokens: { total?: number }; outputTokens: { total?: number } } | undefined;
      let finishReason: string | undefined;
      let error: unknown;
      let logged = false;
      const log = (fallbackError?: string) => {
        if (logged) return;
        logged = true;
        logModelCall({
          model: model.modelId,
          context: created,
          inputTokens: usage?.inputTokens.total,
          outputTokens: usage?.outputTokens.total,
          durationMs: Date.now() - started,
          error: error ?? (usage ? undefined : fallbackError),
          payload: () => ({ ...promptPayload(params), ...responsePayload(text, toolCalls, finishReason) }),
        });
      };
      type Part = (typeof result.stream) extends ReadableStream<infer P> ? P : never;
      const transformer: Transformer<Part, Part> & { cancel?: () => void } = {
        transform(part, controller) {
          try {
            if (part.type === "text-delta" && text.length < 8_000) text += part.delta;
            else if (part.type === "tool-call") toolCalls.push({ name: part.toolName, input: part.input });
            else if (part.type === "error") error = part.error;
            else if (part.type === "finish") {
              usage = part.usage;
              finishReason = part.finishReason.unified;
              log();
            }
          } catch {
            // Never let bookkeeping break the stream.
          }
          controller.enqueue(part);
        },
        flush: () => log("the stream ended without a finish"),
        cancel: () => log("the reader cancelled the stream"),
      };
      return { ...result, stream: result.stream.pipeThrough(new TransformStream(transformer)) };
    },
  };
}

function chatModel(id: string) {
  return wrapLanguageModel({ model: provider().chatModel(id), middleware: usageMiddleware(currentUsage()) });
}

/**
 * The model the person picked for this build turn (next to the prompt bar). Set by /api/build around the whole
 * turn, so the chat and every tool it runs (blueprint, designed views) use it without passing it along. Only a
 * model chosen by src/lib/ai/build-models.ts (switched on by an admin) is ever set here; unset means the env defaults.
 */
const buildModel = new AsyncLocalStorage<BuildModelId>();

export function withBuildModel<T>(model: BuildModelId | undefined, fn: () => T): T {
  return model ? buildModel.run(model, fn) : fn();
}

export function generateModel() {
  return chatModel(buildModel.getStore() ?? currentDefaultBuildModel() ?? env.dashscope().generateModel);
}

export function extractModel() {
  return chatModel(env.dashscope().extractModel);
}

/**
 * The coder writing a coded view's file. A coder model picked for the build (and so switched on for the builder,
 * see withBuildModel) is used for it too; otherwise the env code model (QWEN_MODEL_CODE), or the first switched-on coder
 * when an admin switched that one off for the builder.
 */
export function codeModel() {
  const picked = buildModel.getStore();
  const envCode = env.dashscope().codeModel;
  return chatModel(picked && isCoder(picked) ? picked : (currentDefaultCoder(envCode, isCoder) ?? envCode));
}

export type JsonCall<T> = {
  model: ReturnType<typeof generateModel>;
  system: string;
  prompt: string;
  schema: TSchema | object;
  /** Extra semantic checks after schema validation; return error strings, empty = ok. */
  lint?: (value: T) => string[];
  temperature?: number;
  /** Called when the reply failed the checks and the model is asked to fix it, with what was wrong. */
  onRepair?: (errors: string[]) => void;
  /**
   * Cap per attempt. Defaults to CALL_TIMEOUT_MS, sized for the short replies of a capture (decide, extract), where a
   * stall must not hold up the person. Designing calls (an app blueprint, a view) return far longer JSON and pass
   * DESIGN_TIMEOUT_MS instead.
   */
  timeoutMs?: number;
};

/**
 * Ask for JSON, validate it against `schema` (plus `lint`), and on failure ask
 * the model once more with the errors attached. Returns the validated value or
 * throws with the last errors.
 */
/** Hard cap per model call so one slow response cannot stall a capture. */
const CALL_TIMEOUT_MS = 25_000;
/**
 * Cap for designing calls: a whole app blueprint or view, starting with the need, runs to several thousand tokens, and
 * slower models (Kimi, GLM) took longer than 25 s for one (every Kimi blueprint was cut off at 25 s, 2026-10-05).
 */
export const DESIGN_TIMEOUT_MS = 120_000;
/** A model that reasons before it answers needs longer for the same reply. */
const THINKING_TIMEOUT_MS = 120_000;

export async function generateValidatedJson<T>(call: JsonCall<T>): Promise<{ value: T; attempts: number; raw: string }> {
  const schemaText = JSON.stringify(call.schema);
  let messages = [
    { role: "user" as const, content: withSchema(call.prompt, schemaText) },
  ];
  let lastErrors: string[] = [];
  let raw = "";
  for (let attempt = 1; attempt <= 2; attempt++) {
    // The repair round is its own step in the log ("blueprint.repair"), so its cost shows apart from the first try.
    const ask = () => generateText({
      model: call.model,
      system: call.system,
      messages,
      output: Output.json(),
      temperature: call.temperature ?? 0.2,
      maxRetries: 1,
      timeout: { totalMs: Math.max(call.timeoutMs ?? CALL_TIMEOUT_MS, needsThinking(call.model.modelId) ? THINKING_TIMEOUT_MS : 0) },
    });
    const result = await (attempt === 1 ? ask() : withUsageStep((step) => `${step ?? "json"}.repair`, ask));
    raw = result.text;
    const parsed = validateAgainst<T>(call.schema, result.output);
    const errors = parsed.ok ? (call.lint?.(parsed.value) ?? []) : parsed.errors;
    if (parsed.ok && errors.length === 0) return { value: parsed.value, attempts: attempt, raw };
    lastErrors = errors;
    if (attempt === 1) call.onRepair?.(errors);
    messages = [
      ...messages,
      { role: "assistant" as const, content: raw } as never,
      {
        role: "user" as const,
        content: repairMessage(errors),
      },
    ];
  }
  const tail = raw.length > 400 ? `…${raw.slice(-400)}` : raw;
  throw new Error(`Model output failed validation after 2 attempts: ${lastErrors.join("; ")}. Last reply (${raw.length} chars): ${tail}`);
}
