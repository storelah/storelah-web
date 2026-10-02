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
import { createOpenAICompatible } from "@ai-sdk/openai-compatible";
import { Output } from "ai";
import { generateText } from "./tracing";
import type { TSchema } from "@sinclair/typebox";
import { env } from "@/lib/env";
import { validateAgainst } from "@/lib/registry/validate";
import { repairMessage, withSchema } from "@/prompts/PROMPTS-SHARED/JSON-REPAIR/repair";

function provider() {
  const cfg = env.dashscope();
  return createOpenAICompatible({
    name: "qwen",
    baseURL: `${cfg.baseUrl}/compatible-mode/v1`,
    apiKey: cfg.apiKey,
    supportsStructuredOutputs: false, // json_object mode; schema is enforced by Ajv below
    // Qwen3 hybrid models can "think" before answering, which multiplies latency for
    // a short JSON reply (an 83 s extraction was observed). Turn it off for every call.
    transformRequestBody: (body) => ({ ...body, enable_thinking: false }),
  });
}

export function generateModel() {
  return provider().chatModel(env.dashscope().generateModel);
}

export function extractModel() {
  return provider().chatModel(env.dashscope().extractModel);
}

export function codeModel() {
  return provider().chatModel(env.dashscope().codeModel);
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
      timeout: { totalMs: CALL_TIMEOUT_MS },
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
