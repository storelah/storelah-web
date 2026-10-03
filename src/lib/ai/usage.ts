/**
 * Counting tokens per Qwen model, so the prompt bar can show how much of each model's free quota is left.
 * Model Studio has no API for the remaining quota (only its console shows it), so this counts what this app
 * spends from the moment it is deployed; tokens spent before, or by other projects on the same key, are not seen.
 *
 * Writes happen after each model call (the middleware in qwen.ts) and never fail the call they count.
 */
import { sql } from "drizzle-orm";
import { db } from "@/lib/db/client";
import * as t from "@/lib/db/schema";
import { BUILD_MODELS, FREE_QUOTA_TOKENS, type ModelQuota } from "./models";

export async function recordUsage(model: string, inputTokens: number, outputTokens: number): Promise<void> {
  await db
    .insert(t.modelUsage)
    .values({ model, inputTokens, outputTokens, calls: 1 })
    .onConflictDoUpdate({
      target: t.modelUsage.model,
      set: {
        inputTokens: sql`${t.modelUsage.inputTokens} + ${inputTokens}`,
        outputTokens: sql`${t.modelUsage.outputTokens} + ${outputTokens}`,
        calls: sql`${t.modelUsage.calls} + 1`,
        updatedAt: sql`now()`,
      },
    });
}

/** Model Studio refused the model because its free quota is used up. */
export async function markExhausted(model: string): Promise<void> {
  await db
    .insert(t.modelUsage)
    .values({ model, exhaustedAt: new Date() })
    .onConflictDoUpdate({ target: t.modelUsage.model, set: { exhaustedAt: sql`now()`, updatedAt: sql`now()` } });
}

/** The quota left for each model the builder offers, in the order the picker lists them. */
export async function buildModelQuotas(): Promise<ModelQuota[]> {
  const rows = await db.select().from(t.modelUsage);
  const byModel = new Map(rows.map((r) => [r.model, r]));
  return BUILD_MODELS.map(({ id }) => {
    const r = byModel.get(id);
    const used = r ? r.inputTokens + r.outputTokens : 0;
    const exhausted = !!r?.exhaustedAt;
    return { id, used, exhausted, left: exhausted ? 0 : Math.max(0, 1 - used / FREE_QUOTA_TOKENS) };
  });
}
