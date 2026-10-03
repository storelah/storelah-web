/**
 * Backfills model_usage (src/lib/ai/usage.ts) from LangSmith: the tokens of every traced Qwen call, per model.
 * The app only counts usage from the moment model_usage exists, and Model Studio has no API for the remaining free
 * quota, so this is how earlier spending reaches the prompt bar's quota. Every counted call is traced too, so the
 * LangSmith total includes what the table already holds: each model is raised to that total, never lowered.
 * Calls made before tracing was switched on, or by other projects on the same key, are still not seen.
 * Usage: pnpm usage:backfill
 */
import "dotenv/config";
import { sql } from "drizzle-orm";
import { Client } from "langsmith";
import { db, pool } from "@/lib/db/client";
import * as t from "@/lib/db/schema";

async function main() {
  const client = new Client();
  const totals = new Map<string, { input: number; output: number; calls: number }>();
  for await (const project of client.listProjects()) {
    for await (const run of client.listRuns({ projectName: project.name, runType: "llm" })) {
      const meta = (run.extra?.metadata ?? {}) as Record<string, unknown>;
      const model = typeof meta.ls_model_name === "string" ? meta.ls_model_name : null;
      if (!model || !(run.prompt_tokens || run.completion_tokens)) continue;
      const tot = totals.get(model) ?? { input: 0, output: 0, calls: 0 };
      tot.input += run.prompt_tokens ?? 0;
      tot.output += run.completion_tokens ?? 0;
      tot.calls += 1;
      totals.set(model, tot);
    }
  }
  for (const [model, tot] of totals) {
    await db
      .insert(t.modelUsage)
      .values({ model, inputTokens: tot.input, outputTokens: tot.output, calls: tot.calls })
      .onConflictDoUpdate({
        target: t.modelUsage.model,
        set: {
          inputTokens: sql`greatest(${t.modelUsage.inputTokens}, ${tot.input})`,
          outputTokens: sql`greatest(${t.modelUsage.outputTokens}, ${tot.output})`,
          calls: sql`greatest(${t.modelUsage.calls}, ${tot.calls})`,
          updatedAt: sql`now()`,
        },
      });
    console.log(`${model.padEnd(24)} ${String(tot.input + tot.output).padStart(9)} tokens over ${tot.calls} traced calls`);
  }
  await pool.end();
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
