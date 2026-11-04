/**
 * Whether money in, said in any language or wording, is the same income as one of the sources named: one small call to
 * the capture's fast model (QWEN_MODEL_EXTRACT), logged as a step of the capture. Its answer only decides whether a
 * capture is held to ask first (src/lib/money/repeats.ts, which checks the answer against the names it offered and
 * handles a failure).
 */
import { Type } from "@sinclair/typebox";
import { withUsageStep } from "@/lib/usage/context";
import { SAME_INCOME_SYSTEM_PROMPT, sameIncomeUserPrompt } from "@/prompts/PROMPTS-INGEST-DATA/SAME-INCOME/same-income";
import { extractModel, generateValidatedJson } from "./qwen";

/** How long a capture waits for the answer, repair turn included. A later answer is no answer. */
export const SAME_INCOME_TIMEOUT_MS = 5_000;

/** The name the model answered with, as it wrote it, or null for none of them. */
export type SameIncome = (what: string, names: readonly string[]) => Promise<string | null>;

const ReplySchema = Type.Object({ source: Type.Union([Type.String(), Type.Null()]) }, { additionalProperties: false });

export const askSameIncome: SameIncome = async (what, names) => {
  // No AI configured (CI, a script): nothing to ask, and nothing has failed.
  if (!process.env.DASHSCOPE_API_KEY) return null;
  const { value } = await withUsageStep("same-income", () =>
    generateValidatedJson<{ source: string | null }>({
      model: extractModel(),
      system: SAME_INCOME_SYSTEM_PROMPT,
      prompt: sameIncomeUserPrompt(what, names),
      schema: ReplySchema,
      temperature: 0,
      timeoutMs: SAME_INCOME_TIMEOUT_MS,
    }), "ingest");
  return value.source;
};
