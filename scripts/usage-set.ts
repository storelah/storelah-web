/**
 * Sets one model's counted usage to the figure Model Studio's console shows (Model Usage -> Free Quota -> Consumed),
 * for spending the app could not see (before tracking or tracing, or from other projects on the same key).
 * New calls are added on top as usual. Usage: pnpm usage:set <model> <tokens>, e.g. pnpm usage:set qwen3.8-max 898000
 */
import "dotenv/config";
import { sql } from "drizzle-orm";
import { db, pool } from "@/lib/db/client";
import * as t from "@/lib/db/schema";

async function main() {
  const [model, raw] = process.argv.slice(2);
  const tokens = Number(String(raw ?? "").replace(/[,_]/g, ""));
  if (!model || !Number.isFinite(tokens) || tokens < 0) throw new Error("Usage: pnpm usage:set <model> <tokens>");
  // The console gives one consumed total, so it is stored as input with output 0: the quota counts their sum.
  await db
    .insert(t.modelUsage)
    .values({ model, inputTokens: Math.round(tokens), outputTokens: 0 })
    .onConflictDoUpdate({ target: t.modelUsage.model, set: { inputTokens: Math.round(tokens), outputTokens: 0, updatedAt: sql`now()` } });
  console.log(`${model}: ${Math.round(tokens).toLocaleString("en-MY")} tokens used (${(100 - tokens / 10_000).toFixed(1)}% of 1M left)`);
  await pool.end();
}

main().catch((e) => {
  console.error(e.message ?? e);
  process.exit(1);
});
