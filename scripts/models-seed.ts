/**
 * Seeds the model catalogue (ai_models) with every model the app calls, so each logged call is costed.
 * Usage: pnpm models:seed
 *
 * Idempotent. A model already in the catalogue keeps the prices an admin set in /admin/models; only a model still at
 * zero on both prices takes the price below. Labels, providers and the active flag are left alone once a row exists.
 *
 * Prices are Alibaba Cloud Model Studio (international, Singapore) list prices in USD per million tokens, for the
 * lowest context tier, as known when this was written. "estimate" marks a price taken from the model's family
 * (a newer release priced like the one it replaces); zero means unknown: set it in /admin/models.
 */
import "dotenv/config";
import { sql } from "drizzle-orm";
import { BUILD_MODELS } from "@/lib/ai/models";
import { db, pool } from "@/lib/db/client";
import { aiModels } from "@/lib/db/payload-tables";

type Seed = { id: string; provider: string; label: string; input: number; output: number };

/** Known or estimated prices; every other model is seeded at zero. */
const PRICES: Record<string, { input: number; output: number }> = {
  // estimate: priced like qwen3-max (USD 1.2 in / 6 out, up to 32K input).
  "qwen3.8-max": { input: 1.2, output: 6 },
  "qwen3.7-max": { input: 1.2, output: 6 },
  // estimate: priced like qwen-flash (USD 0.05 in / 0.4 out, up to 256K input).
  "qwen3.8-flash": { input: 0.05, output: 0.4 },
  // List prices, up to 32K input.
  "qwen3-coder-plus": { input: 1, output: 5 },
  "qwen3-coder-flash": { input: 0.3, output: 1.5 },
  "qwen3-coder-480b-a35b-instruct": { input: 1.5, output: 7.5 },
  // Billed USD 0.000035 per second of audio; the log counts 25 audio tokens per second (src/lib/ai/asr.ts),
  // so 0.000035 / 25 * 1e6 = USD 1.40 per million input tokens. The transcript itself is not billed.
  "qwen3-asr-flash": { input: 1.4, output: 0 },
};

function catalogue(): Seed[] {
  const seeds = new Map<string, Seed>();
  const add = (id: string, provider: string, label: string) => {
    if (!seeds.has(id)) seeds.set(id, { id, provider, label, input: PRICES[id]?.input ?? 0, output: PRICES[id]?.output ?? 0 });
  };
  for (const m of BUILD_MODELS) add(m.id, "dashscope", m.label);
  // The models env.ts defaults to, and any override set in this environment.
  add(process.env.QWEN_MODEL_GENERATE || "qwen3.8-max", "dashscope", "Generate (default)");
  add(process.env.QWEN_MODEL_EXTRACT || "qwen3.8-flash", "dashscope", "Extract (default)");
  add(process.env.QWEN_MODEL_CODE || "qwen3-coder-plus", "dashscope", "Code (default)");
  add(process.env.QWEN_ASR_MODEL || "qwen3-asr-flash", "dashscope", "Qwen3-ASR Flash");
  // Jev by TypeSafe AI, by either route (env.jev()); price unknown, set it in /admin/models.
  add("jev-latest", "typesafe", "Jev (TypeSafe)");
  add("typesafe-ai/jev", "gateway", "Jev (AI Gateway)");
  if (process.env.JEV_MODEL) add(process.env.JEV_MODEL, process.env.JEV_MODEL.includes("/") ? "gateway" : "typesafe", "Jev (JEV_MODEL)");
  if (process.env.OPENROUTER_STT_MODEL) add(process.env.OPENROUTER_STT_MODEL, "openrouter", "Speech-to-text (OpenRouter)");
  return [...seeds.values()];
}

async function main() {
  const seeds = catalogue();
  await db
    .insert(aiModels)
    .values(seeds.map((s) => ({ modelId: s.id, provider: s.provider, label: s.label, inputPricePerMTok: s.input, outputPricePerMTok: s.output, currency: "USD" })))
    .onConflictDoUpdate({
      target: aiModels.modelId,
      // Only an unpriced row takes the seeded price; a label left at the id (auto-added by the usage log) takes the seeded one.
      set: {
        inputPricePerMTok: sql`case when ${aiModels.inputPricePerMTok} = 0 and ${aiModels.outputPricePerMTok} = 0 then excluded.input_price_per_m_tok else ${aiModels.inputPricePerMTok} end`,
        outputPricePerMTok: sql`case when ${aiModels.inputPricePerMTok} = 0 and ${aiModels.outputPricePerMTok} = 0 then excluded.output_price_per_m_tok else ${aiModels.outputPricePerMTok} end`,
        label: sql`case when coalesce(${aiModels.label}, '') = '' or ${aiModels.label} = ${aiModels.modelId} then excluded.label else ${aiModels.label} end`,
        updatedAt: sql`now()`,
      },
    });
  const rows = await db.select().from(aiModels).orderBy(aiModels.provider, aiModels.modelId);
  for (const r of rows) console.log(`${r.modelId.padEnd(34)} ${r.provider.padEnd(10)} in ${String(r.inputPricePerMTok).padStart(5)}  out ${String(r.outputPricePerMTok).padStart(5)} ${r.currency}/1M`);
  await pool.end();
}

main().catch((e) => {
  console.error(e.message ?? e);
  process.exit(1);
});
