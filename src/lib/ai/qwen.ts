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
import { markExhausted, recordUsage } from "./usage";

function provider() {
  const cfg = env.dashscope();
  return createOpenAICompatible({
    name: "qwen",
    baseURL: `${cfg.baseUrl}/compatible-mode/v1`,
    apiKey: cfg.apiKey,
    supportsStructuredOutputs: false, // json_object mode; schema is enforced by Ajv below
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

const count = (model: string, usage: { inputTokens: { total?: number }; outputTokens: { total?: number } }) =>
  void recordUsage(model, usage.inputTokens.total ?? 0, usage.outputTokens.total ?? 0).catch((e) => console.error("recording model usage", e));

/**
 * Counts every call's tokens per model (src/lib/ai/usage.ts), the only way to know how much free quota is left,
 * and marks a model used up when Model Studio refuses it for that. Never changes or fails the call itself.
 */
const usageMiddleware: LanguageModelMiddleware = {
  wrapGenerate: async ({ doGenerate, model }) => {
    try {
      const result = await doGenerate();
      count(model.modelId, result.usage);
      return result;
    } catch (e) {
      if (isQuotaExhausted(e)) void markExhausted(model.modelId).catch(() => {});
      throw e;
    }
  },
  wrapStream: async ({ doStream, model }) => {
    let result;
    try {
      result = await doStream();
    } catch (e) {
      if (isQuotaExhausted(e)) void markExhausted(model.modelId).catch(() => {});
      throw e;
    }
    const stream = result.stream.pipeThrough(
      new TransformStream({
        transform(part, controller) {
          if (part.type === "finish") count(model.modelId, part.usage);
          controller.enqueue(part);
        },
      }),
    );
    return { ...result, stream };
  },
};

function chatModel(id: string) {
  return wrapLanguageModel({ model: provider().chatModel(id), middleware: usageMiddleware });
}

/**
 * The model the person picked for this build turn (next to the prompt bar). Set by /api/build around the whole
 * turn, so the chat and every tool it runs (blueprint, designed views) use it without passing it along.
 */
const buildModel = new AsyncLocalStorage<BuildModelId>();

export function withBuildModel<T>(model: BuildModelId | undefined, fn: () => T): T {
  return model ? buildModel.run(model, fn) : fn();
}

export function generateModel() {
  return chatModel(buildModel.getStore() ?? env.dashscope().generateModel);
}

export function extractModel() {
  return chatModel(env.dashscope().extractModel);
}

/** The coder writing a coded view's file. A coder model the person picked is used for it too. */
export function codeModel() {
  const picked = buildModel.getStore();
  return chatModel(picked && isCoder(picked) ? picked : env.dashscope().codeModel);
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
};

/**
 * Ask for JSON, validate it against `schema` (plus `lint`), and on failure ask
 * the model once more with the errors attached. Returns the validated value or
 * throws with the last errors.
 */
/** Hard cap per model call so one slow response cannot stall a capture. */
const CALL_TIMEOUT_MS = 25_000;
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
    const result = await generateText({
      model: call.model,
      system: call.system,
      messages,
      output: Output.json(),
      temperature: call.temperature ?? 0.2,
      maxRetries: 1,
      timeout: { totalMs: needsThinking(call.model.modelId) ? THINKING_TIMEOUT_MS : CALL_TIMEOUT_MS },
    });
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
