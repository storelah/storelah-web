/**
 * The admin's usage reads: totals, splits by flow, model and user, and the model catalogue with what each model has
 * cost so far, all from the daily rollup (ai_usage_daily); and, from the per-call debug log (ai_usage_log), the recent
 * errors and samples, one call with its payload, and the other logged calls of its request.
 *
 * Every figure is a SQL aggregate over the rollup's (day, ...) key, so a page never loads per-call rows to add them up
 * and its cost grows with days × users × models, not with calls. The debug log holds only the calls USAGE_CALL_LOG
 * keeps, for USAGE_CALL_LOG_DAYS (queue.ts), so its reads are a page of rows by the `at` / request index.
 * Read through the read-only owner pool: none of these tables is tenant-scoped, and only admin pages call this.
 */
import { and, desc, eq, gte, lt, sql } from "drizzle-orm";
import { readDb as db } from "@/lib/db/read";
import * as t from "@/lib/db/schema";
import { aiModels } from "@/lib/db/payload-tables";
import { addDays, klDayOf, klMidnight } from "./day";

export const PERIODS = ["today", "7d", "30d", "all"] as const;
export type Period = (typeof PERIODS)[number];

export function isPeriod(v: unknown): v is Period {
  return PERIODS.includes(v as Period);
}

/**
 * The first Kuala Lumpur calendar day of a period (YYYY-MM-DD), or null for all time. Periods are whole days, as the
 * rollup is: "today" is the current KL day, "7d" and "30d" the last 7 and 30 KL days including today.
 */
export function periodStartDay(period: Period, now = new Date()): string | null {
  if (period === "all") return null;
  return addDays(klDayOf(now), period === "today" ? 0 : period === "7d" ? -6 : -29);
}

/** The instant a period starts (midnight in Kuala Lumpur of its first day), for timestamped tables. */
export function periodStart(period: Period, now = new Date()): Date | null {
  const day = periodStartDay(period, now);
  return day ? klMidnight(day) : null;
}

const d = t.aiUsageDaily;
const l = t.aiUsageLog;
const sinceDay = (period: Period) => {
  const day = periodStartDay(period);
  return day ? gte(d.day, day) : undefined;
};

/** The aggregate columns every split shares. Sums come back from Postgres as text; mapWith turns them into numbers. */
const sums = {
  calls: sql<number>`coalesce(sum(${d.calls}), 0)`.mapWith(Number),
  errors: sql<number>`coalesce(sum(${d.errors}), 0)`.mapWith(Number),
  inputTokens: sql<number>`coalesce(sum(${d.inputTokens}), 0)`.mapWith(Number),
  outputTokens: sql<number>`coalesce(sum(${d.outputTokens}), 0)`.mapWith(Number),
  cost: sql<number>`coalesce(sum(${d.cost}), 0)`.mapWith(Number),
  /** One currency per split in practice (every seeded price is USD); the most frequent one is shown. */
  currency: sql<string>`coalesce(mode() within group (order by ${d.currency}), 'USD')`,
};

export type Sums = { calls: number; errors: number; inputTokens: number; outputTokens: number; cost: number; currency: string };

export async function usageTotals(period: Period): Promise<Sums> {
  const [row] = await db.select(sums).from(d).where(sinceDay(period));
  return row ?? { calls: 0, errors: 0, inputTokens: 0, outputTokens: 0, cost: 0, currency: "USD" };
}

export async function usageByFlow(period: Period): Promise<(Sums & { flow: t.UsageFlow })[]> {
  return db.select({ flow: d.flow, ...sums }).from(d).where(sinceDay(period)).groupBy(d.flow);
}

export async function usageByModel(period: Period) {
  return db
    .select({ model: d.model, label: aiModels.label, ...sums })
    .from(d)
    .leftJoin(aiModels, eq(aiModels.modelId, d.model))
    .where(sinceDay(period))
    .groupBy(d.model, aiModels.label)
    .orderBy(desc(sums.cost), desc(sums.calls));
}

export async function usageByUser(period: Period, limit = 25) {
  return db
    .select({ userId: d.userId, name: t.authUsers.name, email: t.authUsers.email, ...sums })
    .from(d)
    .leftJoin(t.authUsers, eq(t.authUsers.id, d.userId))
    .where(sinceDay(period))
    .groupBy(d.userId, t.authUsers.name, t.authUsers.email)
    .orderBy(desc(sums.cost), desc(sums.calls))
    .limit(limit);
}

/** One logged call as the tables list it: everything but the payload. */
const callColumns = {
  id: l.id,
  at: l.at,
  requestId: l.requestId,
  userId: l.userId,
  userName: t.authUsers.name,
  userEmail: t.authUsers.email,
  tenantId: l.tenantId,
  flow: l.flow,
  step: l.step,
  model: l.model,
  inputTokens: l.inputTokens,
  outputTokens: l.outputTokens,
  inputCost: l.inputCost,
  outputCost: l.outputCost,
  currency: l.currency,
  durationMs: l.durationMs,
  status: l.status,
  error: l.error,
};

export type CallRow = Awaited<ReturnType<typeof recentCalls>>["rows"][number];

/**
 * The newest calls the debug log kept in a period (errors and sampled requests, per USAGE_CALL_LOG), a page at a
 * time: `before` is the last id of the previous page (ids only grow).
 */
export async function recentCalls(period: Period, before: number | null, limit = 50) {
  const from = periodStart(period);
  const rows = await db
    .select(callColumns)
    .from(l)
    .leftJoin(t.authUsers, eq(t.authUsers.id, l.userId))
    .where(and(from ? gte(l.at, from) : undefined, before ? lt(l.id, before) : undefined))
    .orderBy(desc(l.id))
    .limit(limit + 1);
  return { rows: rows.slice(0, limit), next: rows.length > limit ? rows[limit - 1].id : null };
}

/** One logged call with its payload, for the payload view; null when it was never kept or has been purged. */
export async function usageCall(id: number) {
  const [row] = await db
    .select({ ...callColumns, payload: l.payload, provider: aiModels.provider, modelLabel: aiModels.label })
    .from(l)
    .leftJoin(t.authUsers, eq(t.authUsers.id, l.userId))
    .leftJoin(aiModels, eq(aiModels.modelId, l.model))
    .where(eq(l.id, id))
    .limit(1);
  return row ?? null;
}

/** The logged calls of one request, in order, without payloads (a sampled request has all of them). */
export async function requestCalls(requestId: string) {
  return db.select(callColumns).from(l).leftJoin(t.authUsers, eq(t.authUsers.id, l.userId)).where(eq(l.requestId, requestId)).orderBy(l.id).limit(200);
}

/** The catalogue with each model's spend so far, summed from the rollup in one grouped subquery. */
export async function modelsWithUsage() {
  const used = db
    .select({ model: d.model, calls: sums.calls.as("calls"), inputTokens: sums.inputTokens.as("input_tokens"), outputTokens: sums.outputTokens.as("output_tokens"), cost: sums.cost.as("cost") })
    .from(d)
    .groupBy(d.model)
    .as("used");
  return db
    .select({
      id: aiModels.modelId,
      provider: aiModels.provider,
      label: aiModels.label,
      inputPricePerMTok: aiModels.inputPricePerMTok,
      outputPricePerMTok: aiModels.outputPricePerMTok,
      currency: aiModels.currency,
      active: aiModels.active,
      calls: sql<number>`coalesce(${used.calls}, 0)`.mapWith(Number),
      inputTokens: sql<number>`coalesce(${used.inputTokens}, 0)`.mapWith(Number),
      outputTokens: sql<number>`coalesce(${used.outputTokens}, 0)`.mapWith(Number),
      cost: sql<number>`coalesce(${used.cost}, 0)`.mapWith(Number),
    })
    .from(aiModels)
    .leftJoin(used, eq(used.model, aiModels.modelId))
    .orderBy(desc(aiModels.active), aiModels.provider, aiModels.modelId);
}
