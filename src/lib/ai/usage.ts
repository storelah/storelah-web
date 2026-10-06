/**
 * Counting tokens per Qwen model, so the prompt bar can show how much of each model's free quota is left.
 * Model Studio has no API for the remaining quota (only its console shows it), so this counts what this app
 * spends from the moment it is deployed; tokens spent before, or by other projects on the same key, are not seen.
 *
 * The totals are added up by the usage queue as it flushes (src/lib/usage/queue.ts, in the same transaction
 * as the daily rollup), so they never cost a call a database round trip and never fail the call they count.
 */
import { sql } from "drizzle-orm";
import { db } from "@/lib/db/client";
import * as t from "@/lib/db/schema";
import { FREE_QUOTA_TOKENS, type BuildModelId, type ModelQuota } from "./models";

/** Model Studio refused the model because its free quota is used up. */
export async function markExhausted(model: string): Promise<void> {
  await db
    .insert(t.modelUsage)
    .values({ model, exhaustedAt: new Date() })
    .onConflictDoUpdate({ target: t.modelUsage.model, set: { exhaustedAt: sql`now()`, updatedAt: sql`now()` } });
}

/** The quota left for each of `ids` (the models the builder offers, src/lib/ai/build-models.ts), in that order. */
export async function buildModelQuotas(ids: readonly BuildModelId[]): Promise<ModelQuota[]> {
  if (ids.length === 0) return [];
  const rows = await db.select().from(t.modelUsage);
  const byModel = new Map(rows.map((r) => [r.model, r]));
  return ids.map((id) => {
    const r = byModel.get(id);
    const used = r ? r.inputTokens + r.outputTokens : 0;
    const exhausted = !!r?.exhaustedAt;
    return { id, used, exhausted, left: exhausted ? 0 : Math.max(0, 1 - used / FREE_QUOTA_TOKENS) };
  });
}
