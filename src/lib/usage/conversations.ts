/**
 * Voice conversations: the per-conversation summary the agent upserts (voice_conversations), and the breakdown bucket
 * rule shared with the admin's cost reports (costs.ts), in TypeScript (the agent's meter) and SQL (the rollup), so
 * both read money the same way.
 *
 * Money for a conversation comes from the agent's meter (agent/usage/meter.ts): it sees every call logged under the
 * conversation id (observeUsage) and costs it from the usage queue's cached price list (costOf), so the summary row
 * carries its billed figures, breakdown and per (step, model, unit) lines without any per-call rows. The same calls
 * also go to the daily rollup (ai_usage_daily), which is what the period totals read.
 *
 * Breakdown buckets go by what was billed: audio seconds or an "asr*" step → asr, characters or a "tts*" step → tts, a
 * Jev call (step "decide*" / "jev*", or a jev / typesafe model) → jev, any other token-billed call → llm by flow
 * (build_chat / build_app / design_view → llmBuild, ingest → llmIngest; voice answers are ingest), anything else
 * (including tokens of flow "other": scripts, background work) → other.
 */
import { sql, type SQL } from "drizzle-orm";
import type { AnyPgColumn } from "drizzle-orm/pg-core";
import { db } from "@/lib/db/client";
import * as t from "@/lib/db/schema";
import { histOf } from "./latency";

export const BUCKETS = ["asr", "tts", "llmBuild", "llmIngest", "jev", "other"] as const;
export type Bucket = (typeof BUCKETS)[number];

/** The product flows that build apps; "ingest" is data ingestion (web capture and voice). */
export const BUILD_FLOWS: readonly t.UsageFlow[] = ["build_chat", "build_app", "design_view"];

export const zeroBreakdown = (): t.CostBreakdownJson => ({ asr: 0, tts: 0, llmBuild: 0, llmIngest: 0, jev: 0, other: 0 });

type Billed = { unit: t.UsageUnit; step: string; model: string; flow: t.UsageFlow };

/** The breakdown bucket of a call (see the file comment). */
export function bucketOf(c: Billed): Bucket {
  if (c.unit === "seconds" || c.step.startsWith("asr")) return "asr";
  if (c.unit === "chars" || c.step.startsWith("tts")) return "tts";
  if (c.step.startsWith("decide") || c.step.startsWith("jev") || c.model.startsWith("jev") || c.model.startsWith("typesafe")) return "jev";
  if (c.unit === "tokens" && BUILD_FLOWS.includes(c.flow)) return "llmBuild";
  if (c.unit === "tokens" && c.flow === "ingest") return "llmIngest";
  return "other";
}

/** The same rule as SQL over a table's unit, step, model and flow columns. */
export function bucketSql(c: { unit: AnyPgColumn; step: AnyPgColumn; model: AnyPgColumn; flow: AnyPgColumn }): SQL<Bucket> {
  return sql<Bucket>`case
  when ${c.unit} = 'seconds' or ${c.step} like 'asr%' then 'asr'
  when ${c.unit} = 'chars' or ${c.step} like 'tts%' then 'tts'
  when ${c.step} like 'decide%' or ${c.step} like 'jev%' or ${c.model} like 'jev%' or ${c.model} like 'typesafe%' then 'jev'
  when ${c.unit} = 'tokens' and ${c.flow} in (${sql.join(
    BUILD_FLOWS.map((f) => sql`${f}`),
    sql`, `,
  )}) then 'llmBuild'
  when ${c.unit} = 'tokens' and ${c.flow} = 'ingest' then 'llmIngest'
  else 'other' end`;
}

/** What the agent knows about a conversation: its own counters and its billed, costed calls. */
export type VoiceConversationSnapshot = {
  id: string;
  userId: string | null;
  tenantId: string | null;
  room: string | null;
  startedAt: Date;
  /** Null while the session runs (periodic snapshots); set by the final upsert. */
  endedAt: Date | null;
  durationMs: number;
  turns: number;
  asrSecondsSent: number;
  asrSecondsHeard: number;
  ttsChars: number;
  ttsCachedChars: number;
  ttsAudioMs: number;
  ttsProvider: string;
  llmInputTokens: number;
  llmOutputTokens: number;
  jevInputTokens: number;
  costUsd: number;
  breakdown: t.CostBreakdownJson;
  lines: t.ConversationLineJson[];
  /** Turn latency (end of turn → first audio): timed turns, their sum and max, the histogram (src/lib/usage/latency.ts). */
  timedTurns?: number;
  turnLatencyMsSum?: number;
  turnLatencyMsMax?: number;
  turnLatencyHist?: number[];
};

const nonNeg = (n: number) => (Number.isFinite(n) && n > 0 ? n : 0);
const nonNegInt = (n: number) => Math.round(nonNeg(n));

/**
 * Upserts the conversation's summary. Idempotent (the snapshot is cumulative, so a retried or repeated call writes the
 * same row): the agent calls it every minute and at the end.
 */
export async function saveVoiceConversation(s: VoiceConversationSnapshot): Promise<void> {
  const row = {
    ...s,
    durationMs: nonNegInt(s.durationMs),
    turns: nonNegInt(s.turns),
    asrSecondsSent: nonNeg(s.asrSecondsSent),
    asrSecondsHeard: nonNeg(s.asrSecondsHeard),
    ttsChars: nonNegInt(s.ttsChars),
    ttsCachedChars: nonNegInt(s.ttsCachedChars),
    ttsAudioMs: nonNegInt(s.ttsAudioMs),
    llmInputTokens: nonNegInt(s.llmInputTokens),
    llmOutputTokens: nonNegInt(s.llmOutputTokens),
    jevInputTokens: nonNegInt(s.jevInputTokens),
    costUsd: nonNeg(s.costUsd),
    timedTurns: nonNegInt(s.timedTurns ?? 0),
    turnLatencyMsSum: nonNegInt(s.turnLatencyMsSum ?? 0),
    turnLatencyMsMax: nonNegInt(s.turnLatencyMsMax ?? 0),
    turnLatencyHist: histOf(s.turnLatencyHist).map(nonNegInt),
    updatedAt: new Date(),
  };
  // The id and the start never change once written.
  const update: Partial<typeof row> = { ...row };
  delete update.id;
  delete update.startedAt;
  await db.insert(t.voiceConversations).values(row).onConflictDoUpdate({ target: t.voiceConversations.id, set: update });
}
