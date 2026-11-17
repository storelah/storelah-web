/**
 * Seeds the model catalogue (ai_models) with every model the app calls, so each logged call is costed.
 * Usage: pnpm models:seed
 *
 * Idempotent. A model already in the catalogue keeps the prices an admin set in /admin/models. A row takes the price
 * (and unit) below only when it is still unpriced (zero on both prices) or still holds exactly a price an earlier
 * version of this script seeded (`was`), which is this script's own estimate, not an admin's choice. Labels,
 * providers and the active flag are left alone once a row exists.
 *
 * Every builder model (BUILD_MODELS) gets a row. A row this script creates for one is switched on for the app
 * builder ("Show in app builder"); an existing row keeps whatever an admin chose. Builder models are seeded with
 * provider "dashscope": all of them are called through Model Studio (BUILD_MODELS' `provider` is the picker's
 * grouping, not the API).
 *
 * Prices are list prices in USD per million units of the model's `unit`: tokens, seconds of audio sent
 * (speech-to-text) or characters (text-to-speech). Alibaba Cloud Model Studio prices are the international
 * (Singapore) ones, lowest context tier, as known when this was written. "estimate" marks a price taken from the
 * model's family; zero means unknown or free: set it in /admin/models.
 */
import "dotenv/config";
import { sql } from "drizzle-orm";
import { BUILD_MODELS, isBuildModel } from "@/lib/ai/models";
import { db, pool } from "@/lib/db/client";
import { aiModels } from "@/lib/db/payload-tables";
import { env } from "@/lib/env";

type Unit = "tokens" | "seconds" | "chars";
type Seed = { id: string; provider: string; label: string; unit: Unit; input: number; output: number; was: { input: number; output: number }[]; build: boolean };
type Price = { input: number; output: number; unit?: Unit; was?: { input: number; output: number }[] };

/** Known or estimated prices; every other model is seeded at zero. */
const PRICES: Record<string, Price> = {
  // estimate: priced like qwen3-max (USD 1.2 in / 6 out, up to 32K input).
  "qwen3.8-max": { input: 1.2, output: 6 },
  "qwen3.7-max": { input: 1.2, output: 6 },
  // The agent's and the capture pipeline's chat model. Was seeded at the qwen-flash estimate (0.05 / 0.4).
  "qwen3.8-flash": { input: 0.15, output: 0.47, was: [{ input: 0.05, output: 0.4 }] },
  // List prices, up to 32K input.
  "qwen3-coder-plus": { input: 1, output: 5 },
  "qwen3-coder-flash": { input: 0.3, output: 1.5 },
  "qwen3-coder-480b-a35b-instruct": { input: 1.5, output: 7.5 },
  // Billed USD 0.000035 per second of audio; the log counts 25 audio tokens per second (src/lib/ai/asr.ts),
  // so 0.000035 / 25 * 1e6 = USD 1.40 per million input tokens. The transcript itself is not billed.
  "qwen3-asr-flash": { input: 1.4, output: 0 },
  // Capture speech-to-text on OpenRouter: USD 0.10 per hour of audio, logged at the same 25 tokens per second
  // (src/lib/ai/asr.ts), so 0.10 / 3600 / 25 * 1e6 = USD 1.11 per million input tokens.
  "x-ai/grok-stt-1.0": { input: 1.11, output: 0 },
  // Its successor since 2026-11-15 (1.0 is retired on OpenRouter; its row stays for the calls already logged), the same
  // USD 0.10 per hour of audio.
  "x-ai/grok-stt-2.0": { input: 1.11, output: 0 },
  // The voice agent's realtime speech: USD 0.00009 per second of audio sent = 90 per 1M seconds; USD 0.10 per 10K
  // characters = 10 per 1M characters.
  "qwen3-asr-flash-realtime": { input: 90, output: 0, unit: "seconds" },
  "qwen3-tts-flash-realtime": { input: 10, output: 0, unit: "chars" },
  // Kokoro-82M on DeepInfra: USD 0.62 per 1M characters. Chatterbox is self-hosted and the browser voice runs on the
  // user's device: both free, listed so their characters are logged against a known model.
  "hexgrad/Kokoro-82M": { input: 0.62, output: 0, unit: "chars" },
  "chatterbox-multilingual-v3": { input: 0, output: 0, unit: "chars" },
  "browser-tts": { input: 0, output: 0, unit: "chars" },
  // Jev (TypeSafe): USD 0.042 per 1M input tokens, output free.
  "jev-1.13.0": { input: 0.042, output: 0 },
  "jev-latest": { input: 0.042, output: 0 },
  // estimate: the AI Gateway route, priced like TypeSafe's own.
  "typesafe-ai/jev": { input: 0.042, output: 0 },
};

function catalogue(): Seed[] {
  const seeds = new Map<string, Seed>();
  const add = (id: string, provider: string, label: string) => {
    const p = PRICES[id];
    if (!seeds.has(id)) seeds.set(id, { id, provider, label, unit: p?.unit ?? "tokens", input: p?.input ?? 0, output: p?.output ?? 0, was: p?.was ?? [], build: isBuildModel(id) });
  };
  for (const m of BUILD_MODELS) add(m.id, "dashscope", m.label);
  // The models env.ts defaults to, and any override set in this environment.
  add(process.env.QWEN_MODEL_GENERATE || "qwen3.8-max", "dashscope", "Generate (default)");
  add(process.env.QWEN_MODEL_EXTRACT || "qwen3.8-flash", "dashscope", "Extract (default)");
  // Historical: captures no longer use Qwen3-ASR (2026-10-14); kept so older usage rows stay priced.
  add("qwen3-asr-flash", "dashscope", "Qwen3-ASR Flash (historical)");
  // Jev by TypeSafe AI, by either route (env.jev()); price unknown, set it in /admin/models.
  add("jev-latest", "typesafe", "Jev (TypeSafe)");
  add("typesafe-ai/jev", "gateway", "Jev (AI Gateway)");
  if (process.env.JEV_MODEL) add(process.env.JEV_MODEL, process.env.JEV_MODEL.includes("/") ? "gateway" : "typesafe", "Jev (JEV_MODEL)");
  // The voice agent (agent/config.ts defaults; overrides from this environment).
  add(process.env.QWEN_REALTIME_ASR_MODEL || "qwen3-asr-flash-realtime", "dashscope", "Qwen3-ASR Flash Realtime (voice agent)");
  add(process.env.QWEN_TTS_MODEL || "qwen3-tts-flash-realtime", "dashscope", "Qwen3-TTS Flash Realtime (voice agent)");
  add(process.env.KOKORO_MODEL || "hexgrad/Kokoro-82M", "deepinfra", "Kokoro TTS (DeepInfra)");
  add("chatterbox-multilingual-v3", "chatterbox", "Chatterbox TTS (self-hosted)");
  add("browser-tts", "browser", "Browser speech (Web Speech API)");
  add(process.env.AGENT_JEV_MODEL || "jev-1.13.0", "typesafe", "Jev (voice agent)");
  add(env.sttModel(), "openrouter", "Speech-to-text (OpenRouter)");
  // Historical: OpenRouter retired grok-stt-1.0 on 2026-11-15; kept so older usage rows stay priced.
  add("x-ai/grok-stt-1.0", "openrouter", "Grok STT 1.0 (historical)");
  return [...seeds.values()];
}

async function main() {
  const seeds = catalogue();
  // One statement per model, since the "may replace" rule depends on that model's earlier seeded prices.
  for (const s of seeds) {
    const unpriced = sql`(${aiModels.inputPricePerMTok} = 0 and ${aiModels.outputPricePerMTok} = 0)`;
    const replaceable = s.was.length
      ? sql`(${unpriced} or ${sql.join(
          s.was.map((w) => sql`(${aiModels.inputPricePerMTok} = ${w.input} and ${aiModels.outputPricePerMTok} = ${w.output})`),
          sql` or `,
        )})`
      : unpriced;
    await db
      .insert(aiModels)
      // buildEnabled only on insert: the update below never touches it, so an admin's toggle stands.
      .values({ modelId: s.id, provider: s.provider, label: s.label, unit: s.unit, inputPricePerMTok: s.input, outputPricePerMTok: s.output, currency: "USD", buildEnabled: s.build })
      .onConflictDoUpdate({
        target: aiModels.modelId,
        // A label left at the id (auto-added by the usage log) takes the seeded one.
        set: {
          inputPricePerMTok: sql`case when ${replaceable} then excluded.input_price_per_m_tok else ${aiModels.inputPricePerMTok} end`,
          outputPricePerMTok: sql`case when ${replaceable} then excluded.output_price_per_m_tok else ${aiModels.outputPricePerMTok} end`,
          unit: sql`case when ${replaceable} then excluded.unit else ${aiModels.unit} end`,
          label: sql`case when coalesce(${aiModels.label}, '') = '' or ${aiModels.label} = ${aiModels.modelId} then excluded.label else ${aiModels.label} end`,
          updatedAt: sql`now()`,
        },
      });
  }
  const rows = await db.select().from(aiModels).orderBy(aiModels.provider, aiModels.modelId);
  for (const r of rows) console.log(`${r.modelId.padEnd(34)} ${r.provider.padEnd(11)} in ${String(r.inputPricePerMTok).padStart(6)}  out ${String(r.outputPricePerMTok).padStart(5)} ${r.currency}/1M ${r.unit}${r.buildEnabled ? "  [builder]" : ""}`);
  await pool.end();
}

main().catch((e) => {
  console.error(e.message ?? e);
  process.exit(1);
});
