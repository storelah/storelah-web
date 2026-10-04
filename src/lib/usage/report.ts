/**
 * The admin's reads of the consumption log: totals, splits by flow, model and user, the recent calls, one call with
 * its request's other calls, and the model catalogue with what each model has cost so far.
 *
 * Every figure is a SQL aggregate (GROUP BY over the indexed `at` column), so a page never loads log rows into
 * memory to add them up; only the recent-calls page (without payloads) and a single call's payload are read as rows.
 * Read through the owner connection: the log is not tenant-scoped, and only admin pages call this.
 */
import { and, desc, eq, gte, lt, sql, type SQL } from "drizzle-orm";
import { db } from "@/lib/db/client";
import * as t from "@/lib/db/schema";

export const PERIODS = ["today", "7d", "30d", "all"] as const;
export type Period = (typeof PERIODS)[number];

export function isPeriod(v: unknown): v is Period {
  return PERIODS.includes(v as Period);
}

/** The start of a period. "today" is the calendar day in Kuala Lumpur, where the app's people are. */
export function periodStart(period: Period, now = new Date()): Date | null {
  if (period === "all") return null;
  if (period === "today") {
    const day = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kuala_Lumpur" }).format(now);
    return new Date(`${day}T00:00:00+08:00`);
  }
  return new Date(now.getTime() - (period === "7d" ? 7 : 30) * 86_400_000);
}

const l = t.aiUsageLog;
const since = (from: Date | null): SQL | undefined => (from ? gte(l.at, from) : undefined);

/** The aggregate columns every split shares. Sums come back from Postgres as text; mapWith turns them into numbers. */
const sums = {
  calls: sql<number>`count(*)`.mapWith(Number),
  errors: sql<number>`count(*) filter (where ${l.status} = 'error')`.mapWith(Number),
  inputTokens: sql<number>`coalesce(sum(${l.inputTokens}), 0)`.mapWith(Number),
  outputTokens: sql<number>`coalesce(sum(${l.outputTokens}), 0)`.mapWith(Number),
  cost: sql<number>`coalesce(sum(${l.inputCost} + ${l.outputCost}), 0)`.mapWith(Number),
  /** One currency per split in practice (every seeded price is USD); the most frequent one is shown. */
  currency: sql<string>`coalesce(mode() within group (order by ${l.currency}), 'USD')`,
};

export type Sums = { calls: number; errors: number; inputTokens: number; outputTokens: number; cost: number; currency: string };

export async function usageTotals(from: Date | null): Promise<Sums> {
  const [row] = await db.select(sums).from(l).where(since(from));
  return row ?? { calls: 0, errors: 0, inputTokens: 0, outputTokens: 0, cost: 0, currency: "USD" };
}

export async function usageByFlow(from: Date | null): Promise<(Sums & { flow: t.UsageFlow })[]> {
  return db.select({ flow: l.flow, ...sums }).from(l).where(since(from)).groupBy(l.flow);
}

export async function usageByModel(from: Date | null) {
  return db
    .select({ model: l.model, label: t.aiModels.label, ...sums })
    .from(l)
    .leftJoin(t.aiModels, eq(t.aiModels.id, l.model))
    .where(since(from))
    .groupBy(l.model, t.aiModels.label)
    .orderBy(desc(sums.cost), desc(sums.calls));
}

export async function usageByUser(from: Date | null, limit = 25) {
  return db
    .select({ userId: l.userId, name: t.authUsers.name, email: t.authUsers.email, ...sums })
    .from(l)
    .leftJoin(t.authUsers, eq(t.authUsers.id, l.userId))
    .where(since(from))
    .groupBy(l.userId, t.authUsers.name, t.authUsers.email)
    .orderBy(desc(sums.cost), desc(sums.calls))
    .limit(limit);
}

/** One call as the tables list it: everything but the payload. */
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

/** The newest calls of a period, a page at a time: `before` is the last id of the previous page (ids only grow). */
export async function recentCalls(from: Date | null, before: number | null, limit = 50) {
  const rows = await db
    .select(callColumns)
    .from(l)
    .leftJoin(t.authUsers, eq(t.authUsers.id, l.userId))
    .where(and(since(from), before ? lt(l.id, before) : undefined))
    .orderBy(desc(l.id))
    .limit(limit + 1);
  return { rows: rows.slice(0, limit), next: rows.length > limit ? rows[limit - 1].id : null };
}

/** One call with its payload, for the payload view. */
export async function usageCall(id: number) {
  const [row] = await db
    .select({ ...callColumns, payload: l.payload, provider: t.aiModels.provider, modelLabel: t.aiModels.label })
    .from(l)
    .leftJoin(t.authUsers, eq(t.authUsers.id, l.userId))
    .leftJoin(t.aiModels, eq(t.aiModels.id, l.model))
    .where(eq(l.id, id))
    .limit(1);
  return row ?? null;
}

/** Every call one request made, in order, without payloads. */
export async function requestCalls(requestId: string) {
  return db.select(callColumns).from(l).leftJoin(t.authUsers, eq(t.authUsers.id, l.userId)).where(eq(l.requestId, requestId)).orderBy(l.id).limit(200);
}

/** The catalogue with each model's spend so far, summed in one grouped subquery. */
export async function modelsWithUsage() {
  const used = db
    .select({ model: l.model, calls: sums.calls.as("calls"), inputTokens: sums.inputTokens.as("input_tokens"), outputTokens: sums.outputTokens.as("output_tokens"), cost: sums.cost.as("cost") })
    .from(l)
    .groupBy(l.model)
    .as("used");
  return db
    .select({
      id: t.aiModels.id,
      provider: t.aiModels.provider,
      label: t.aiModels.label,
      inputPricePerMTok: t.aiModels.inputPricePerMTok,
      outputPricePerMTok: t.aiModels.outputPricePerMTok,
      currency: t.aiModels.currency,
      active: t.aiModels.active,
      calls: sql<number>`coalesce(${used.calls}, 0)`.mapWith(Number),
      inputTokens: sql<number>`coalesce(${used.inputTokens}, 0)`.mapWith(Number),
      outputTokens: sql<number>`coalesce(${used.outputTokens}, 0)`.mapWith(Number),
      cost: sql<number>`coalesce(${used.cost}, 0)`.mapWith(Number),
    })
    .from(t.aiModels)
    .leftJoin(used, eq(used.model, t.aiModels.id))
    .orderBy(desc(t.aiModels.active), t.aiModels.provider, t.aiModels.id);
}
