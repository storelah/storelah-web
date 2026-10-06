/**
 * Cost reports per user and per conversation, for the admin's Costs dashboard and its export. The shapes below are
 * the contract the dashboard renders.
 *
 * Sources, all incremented aggregates (never a scan of per-call rows):
 *   ai_usage_daily       usage per Kuala Lumpur day, user, flow, step, model and unit, costed at write time (queue.ts)
 *   voice_conversations  one summary row per voice conversation, costed by the agent's meter: cost, breakdown, lines
 *   user_activity_daily  seconds of active app use per user per KL day
 *   latency_daily        timing samples per KL day, user, scope and name: requests end to end and stages (latency.ts)
 *   ai_usage_daily       also carries each model call's latency histogram (timed_calls, duration_ms_sum, latency_hist)
 * The per-call debug log (ai_usage_log) is read only for one conversation's sampled calls, by its request index.
 *
 * Periods have day granularity: "today" is the current Kuala Lumpur calendar day, "7d" / "30d" the last 7 / 30 KL days
 * including today, "all" everything (report.ts periodStartDay). Conversations count by their start, in the same days.
 */
import { and, desc, eq, gt, gte, isNotNull, lt, or, SQL, sql } from "drizzle-orm";
import { union } from "drizzle-orm/pg-core";
import { readDb as db } from "@/lib/db/read";
import * as t from "@/lib/db/schema";
import { BUCKETS, BUILD_FLOWS, bucketSql, zeroBreakdown, type Bucket } from "./conversations";
import { periodStart, periodStartDay, type Period } from "./report";
import { addHist, emptyHist, histOf, percentile, type Hist } from "./latency";

/**
 * USD per component. LLM is split by flow: llmBuild = build_chat + build_app + design_view, llmIngest = ingest (web
 * capture and voice). Jev is its own bucket; `other` holds anything else (e.g. tokens of scripts and background work).
 */
export type CostBreakdown = { asr: number; tts: number; llmBuild: number; llmIngest: number; jev: number; other: number };

export type ConversationSummary = {
  id: string;
  userId: string | null;
  userName: string | null;
  userEmail: string | null;
  startedAt: Date;
  endedAt: Date | null;
  durationSec: number;
  turns: number;
  /** Seconds of audio sent to speech-to-text (billed), and seconds the session listened to in total. */
  asrSecondsSent: number;
  asrSecondsHeard: number;
  /** Characters sent to the TTS provider (billed), characters served from the phrase cache (free), and audio played. */
  ttsChars: number;
  ttsCachedChars: number;
  ttsAudioSec: number;
  ttsProvider: string;
  llmInputTokens: number;
  llmOutputTokens: number;
  jevInputTokens: number;
  costUsd: number;
  breakdown: CostBreakdown;
  /**
   * End of the user's turn → first audio of the reply, over the turns whose reply was heard (from the turn log).
   * `hist` is the turns per latency bucket (latency.ts LATENCY_BOUNDS), `maxMs` the slowest turn.
   */
  turnLatency: { timedTurns: number; avgMs: number | null; p50Ms: number | null; p95Ms: number | null; maxMs: number | null; hist: Hist };
};

export type TokenSplit = { inputTokens: number; outputTokens: number; costUsd: number };

export type CostOverview = {
  period: Period;
  /** Users with any billed call, conversation or app activity in the period. */
  activeUsers: number;
  conversations: number;
  totalCostUsd: number;
  breakdown: CostBreakdown;
  avgCostPerUserUsd: number;
  avgCostPerConversationUsd: number;
  avgConversationSec: number;
  avgAsrSecondsPerConversation: number;
  avgAsrCostPerConversationUsd: number;
  avgTtsCharsPerConversation: number;
  avgTtsAudioSecPerConversation: number;
  avgTtsCostPerConversationUsd: number;
  /** LLM (and Jev) tokens per active user, split by product flow: app building vs data ingestion (web + voice). */
  avgLlmPerUser: { build: TokenSplit; ingest: TokenSplit };
  /** Active app time per active user per day they used the app, and in total over the period. */
  avgAppSecPerUserDay: number;
  totalAppSec: number;
};

export type UserCostRow = {
  userId: string;
  name: string | null;
  email: string | null;
  conversations: number;
  conversationSec: number;
  appSec: number;
  activeDays: number;
  asrSecondsSent: number;
  ttsChars: number;
  llm: { build: TokenSplit; ingest: TokenSplit };
  costUsd: number;
  breakdown: CostBreakdown;
  /** Request latency: every ingestion kind (ingest.*) and app builds (build.app). */
  latency: { ingest: LatencyFigures; build: LatencyFigures };
};

/**
 * Latency of a set of samples. `count` is every sample (errors included), `timed` those with a duration; avg is exact,
 * p50 / p95 are estimated from the fixed-bucket histogram (at most one bucket's width off; see latency.ts).
 */
export type LatencyFigures = {
  count: number;
  timed: number;
  errors: number;
  errorRate: number;
  avgMs: number | null;
  p50Ms: number | null;
  p95Ms: number | null;
  maxMs: number | null;
  /**
   * The distribution: timed samples per latency bucket (HIST_SIZE counts, latency.ts LATENCY_BOUNDS / bucketEdgesMs),
   * summed over the rollup rows with usage_hist_sum. Adds up to `timed`.
   */
  hist: Hist;
};

/** One request kind end to end (latency.ts REQUEST_KINDS). */
export type RequestLatencyRow = LatencyFigures & { kind: string };

/**
 * One step: a stage timing (latency_daily scope "step": capture stages, ASR final, TTS first audio, LLM first token,
 * DB save) or a model call (ai_usage_daily, per step and model, timed calls only).
 */
export type StepLatencyRow = LatencyFigures & { source: "stage" | "call"; step: string; model: string | null };

export type LatencyOverview = {
  period: Period;
  /** Every ingestion kind together (ingest.*: web text, web voice, voice turns), and app builds (build.app). */
  ingest: LatencyFigures;
  build: LatencyFigures;
  requests: RequestLatencyRow[];
  /** Slowest average first. */
  steps: StepLatencyRow[];
};

export type UserLatencyRow = { userId: string; name: string | null; email: string | null; ingest: LatencyFigures; build: LatencyFigures };

/** One billed line of a conversation: its calls per (step, model, unit), as the agent's meter totalled them. */
export type ConversationLine = {
  step: string;
  model: string;
  unit: "tokens" | "seconds" | "chars";
  calls: number;
  quantity: number;
  inputTokens: number;
  outputTokens: number;
  costUsd: number;
};

/** A call of the conversation kept by the per-call debug log (errors and sampled requests); usually few or none. */
export type SampledCall = { id: number; at: Date; step: string; model: string; costUsd: number; status: "ok" | "error" };

const d = t.aiUsageDaily;
const vc = t.voiceConversations;
const ad = t.userActivityDaily;
const ld = t.latencyDaily;

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function window(period: Period) {
  const day = periodStartDay(period);
  const from = periodStart(period);
  return {
    daily: day ? gte(d.day, day) : undefined,
    conv: from ? gte(vc.startedAt, from) : undefined,
    activity: day ? gte(ad.day, day) : undefined,
    latency: day ? gte(ld.day, day) : undefined,
  };
}

const n = (expr: SQL) => sql<number>`coalesce(${expr}, 0)`.mapWith(Number);
const bucket = bucketSql(d);

/** Billed aggregates over rollup rows: cost per bucket, and the billed units of speech. */
const billedColumns = {
  costUsd: n(sql`sum(${d.cost})`),
  ...(Object.fromEntries(BUCKETS.map((b) => [b, n(sql`sum(${d.cost}) filter (where ${bucket} = ${b})`)])) as Record<Bucket, SQL<number>>),
  asrSecondsSent: n(sql`sum(${d.quantity}) filter (where ${d.unit} = 'seconds')`),
  ttsChars: n(sql`sum(${d.quantity}) filter (where ${d.unit} = 'chars')`),
};

const isBuild = sql`${d.unit} = 'tokens' and ${d.flow} in (${sql.join(
  BUILD_FLOWS.map((f) => sql`${f}`),
  sql`, `,
)})`;
const isIngest = sql`${d.unit} = 'tokens' and ${d.flow} = 'ingest'`;

/** LLM and Jev tokens (every "tokens" row) split by flow: app building vs data ingestion. */
const splitColumns = {
  buildIn: n(sql`sum(${d.inputTokens}) filter (where ${isBuild})`),
  buildOut: n(sql`sum(${d.outputTokens}) filter (where ${isBuild})`),
  buildCost: n(sql`sum(${d.cost}) filter (where ${isBuild})`),
  ingestIn: n(sql`sum(${d.inputTokens}) filter (where ${isIngest})`),
  ingestOut: n(sql`sum(${d.outputTokens}) filter (where ${isIngest})`),
  ingestCost: n(sql`sum(${d.cost}) filter (where ${isIngest})`),
};
type Split = { [K in keyof typeof splitColumns]: number };

const splitOf = (s: Split | undefined, per = 1): { build: TokenSplit; ingest: TokenSplit } => {
  const div = per > 0 ? per : 1;
  return {
    build: { inputTokens: (s?.buildIn ?? 0) / div, outputTokens: (s?.buildOut ?? 0) / div, costUsd: (s?.buildCost ?? 0) / div },
    ingest: { inputTokens: (s?.ingestIn ?? 0) / div, outputTokens: (s?.ingestOut ?? 0) / div, costUsd: (s?.ingestCost ?? 0) / div },
  };
};

const breakdownOf = (b: Partial<Record<Bucket, unknown>> | null | undefined): CostBreakdown => {
  const out = zeroBreakdown();
  for (const k of BUCKETS) out[k] = Number(b?.[k] ?? 0) || 0;
  return out;
};

/** Aliases every column of a selection, as a subquery needs. */
function aliased<T extends Record<string, SQL.Aliased | SQL>>(cols: T, prefix: string) {
  return Object.fromEntries(Object.entries(cols).map(([k, v]) => [k, (v instanceof SQL ? v : v.getSQL()).as(`${prefix}_${k}`)])) as { [K in keyof T]: SQL.Aliased<number> };
}

const jsonNum = (key: Bucket) => sql`(${vc.breakdown} ->> ${key}::text)::numeric`;

export async function costOverview(period: Period): Promise<CostOverview> {
  const w = window(period);
  const [[totals], [conv], [users], [activity]] = await Promise.all([
    db.select({ ...billedColumns, ...splitColumns }).from(d).where(w.daily),
    // The conversations' own figures, as the agent's meter stored them: a conversation started in the period counts whole.
    db
      .select({
        count: sql<number>`count(*)`.mapWith(Number),
        avgMs: n(sql`avg(${vc.durationMs})`),
        avgTtsAudioMs: n(sql`avg(${vc.ttsAudioMs})`),
        cost: n(sql`sum(${vc.costUsd})`),
        asrSeconds: n(sql`sum(${vc.asrSecondsSent})`),
        asrCost: n(sql`sum(${jsonNum("asr")})`),
        ttsChars: n(sql`sum(${vc.ttsChars})`),
        ttsCost: n(sql`sum(${jsonNum("tts")})`),
      })
      .from(vc)
      .where(w.conv),
    db
      .select({ count: sql<number>`count(*)`.mapWith(Number) })
      .from(
        union(
          db.selectDistinct({ userId: d.userId }).from(d).where(and(w.daily, isNotNull(d.userId))),
          db.select({ userId: vc.userId }).from(vc).where(and(w.conv, isNotNull(vc.userId))),
          db.select({ userId: ad.userId }).from(ad).where(and(w.activity, gt(ad.activeSeconds, 0))),
        ).as("active_users"),
      ),
    db
      .select({ total: n(sql`sum(${ad.activeSeconds})`), userDays: sql<number>`count(*) filter (where ${ad.activeSeconds} > 0)`.mapWith(Number) })
      .from(ad)
      .where(w.activity),
  ]);

  const activeUsers = users?.count ?? 0;
  const conversations = conv?.count ?? 0;
  const perConv = (x: number) => (conversations > 0 ? x / conversations : 0);
  const totalCostUsd = totals?.costUsd ?? 0;
  return {
    period,
    activeUsers,
    conversations,
    totalCostUsd,
    breakdown: breakdownOf(totals as Partial<Record<Bucket, number>> | undefined),
    avgCostPerUserUsd: activeUsers > 0 ? totalCostUsd / activeUsers : 0,
    avgCostPerConversationUsd: perConv(conv?.cost ?? 0),
    avgConversationSec: (conv?.avgMs ?? 0) / 1000,
    avgAsrSecondsPerConversation: perConv(conv?.asrSeconds ?? 0),
    avgAsrCostPerConversationUsd: perConv(conv?.asrCost ?? 0),
    avgTtsCharsPerConversation: perConv(conv?.ttsChars ?? 0),
    avgTtsAudioSecPerConversation: (conv?.avgTtsAudioMs ?? 0) / 1000,
    avgTtsCostPerConversationUsd: perConv(conv?.ttsCost ?? 0),
    avgLlmPerUser: splitOf(totals, activeUsers),
    avgAppSecPerUserDay: activity && activity.userDays > 0 ? activity.total / activity.userDays : 0,
    totalAppSec: activity?.total ?? 0,
  };
}

export async function userCosts(period: Period, limit = 50): Promise<UserCostRow[]> {
  const w = window(period);
  const lu = db
    .select({ userId: d.userId, ...aliased({ ...billedColumns, ...splitColumns }, "lu") })
    .from(d)
    .where(and(w.daily, isNotNull(d.userId)))
    .groupBy(d.userId)
    .as("lu");
  const cu = db
    .select({ userId: vc.userId, ...aliased({ count: sql`count(*)`, ms: sql`sum(${vc.durationMs})` }, "cu") })
    .from(vc)
    .where(and(w.conv, isNotNull(vc.userId)))
    .groupBy(vc.userId)
    .as("cu");
  const au = db
    .select({ userId: ad.userId, ...aliased({ secs: sql`sum(${ad.activeSeconds})`, days: sql`count(*) filter (where ${ad.activeSeconds} > 0)` }, "au") })
    .from(ad)
    .where(w.activity)
    .groupBy(ad.userId)
    .as("au");
  const u = t.authUsers;
  const cost = n(sql`${lu.costUsd}`);
  const rows = await db
    .select({
      userId: u.id,
      name: u.name,
      email: u.email,
      conversations: n(sql`${cu.count}`),
      conversationMs: n(sql`${cu.ms}`),
      appSec: n(sql`${au.secs}`),
      activeDays: n(sql`${au.days}`),
      asrSecondsSent: n(sql`${lu.asrSecondsSent}`),
      ttsChars: n(sql`${lu.ttsChars}`),
      costUsd: cost,
      asr: n(sql`${lu.asr}`),
      tts: n(sql`${lu.tts}`),
      llmBuild: n(sql`${lu.llmBuild}`),
      llmIngest: n(sql`${lu.llmIngest}`),
      jev: n(sql`${lu.jev}`),
      other: n(sql`${lu.other}`),
      buildIn: n(sql`${lu.buildIn}`),
      buildOut: n(sql`${lu.buildOut}`),
      buildCost: n(sql`${lu.buildCost}`),
      ingestIn: n(sql`${lu.ingestIn}`),
      ingestOut: n(sql`${lu.ingestOut}`),
      ingestCost: n(sql`${lu.ingestCost}`),
    })
    .from(u)
    .leftJoin(lu, eq(lu.userId, u.id))
    .leftJoin(cu, eq(cu.userId, u.id))
    .leftJoin(au, eq(au.userId, u.id))
    .where(or(isNotNull(lu.userId), isNotNull(cu.userId), isNotNull(au.userId)))
    .orderBy(desc(cost), desc(n(sql`${au.secs}`)), u.id)
    .limit(Math.max(1, Math.min(limit, 10_000)));
  const latency = new Map((await userLatency(period)).map((l) => [l.userId, l]));
  return rows.map((r) => ({
    userId: r.userId,
    name: r.name,
    email: r.email,
    conversations: r.conversations,
    conversationSec: r.conversationMs / 1000,
    appSec: r.appSec,
    activeDays: r.activeDays,
    asrSecondsSent: r.asrSecondsSent,
    ttsChars: r.ttsChars,
    llm: splitOf(r),
    costUsd: r.costUsd,
    breakdown: breakdownOf(r),
    latency: { ingest: latency.get(r.userId)?.ingest ?? NO_LATENCY(), build: latency.get(r.userId)?.build ?? NO_LATENCY() },
  }));
}

/** Summed latency aggregates of rollup rows, before the percentiles are estimated. */
type LatencyAgg = { count: number; timed: number; errors: number; sumMs: number; maxMs: number; hist: Hist };

const zeroAgg = (): LatencyAgg => ({ count: 0, timed: 0, errors: 0, sumMs: 0, maxMs: 0, hist: emptyHist() });

function mergeAgg(into: LatencyAgg, a: LatencyAgg): LatencyAgg {
  into.count += a.count;
  into.timed += a.timed;
  into.errors += a.errors;
  into.sumMs += a.sumMs;
  into.maxMs = Math.max(into.maxMs, a.maxMs);
  addHist(into.hist, a.hist);
  return into;
}

/** Exported for tests: the figures of summed rollup rows. */
export function figuresOf(a: LatencyAgg): LatencyFigures {
  const timed = a.timed > 0;
  return {
    count: a.count,
    timed: a.timed,
    errors: a.errors,
    errorRate: a.count > 0 ? a.errors / a.count : 0,
    avgMs: timed ? Math.round(a.sumMs / a.timed) : null,
    p50Ms: timed ? percentile(a.hist, 0.5, a.maxMs) : null,
    p95Ms: timed ? percentile(a.hist, 0.95, a.maxMs) : null,
    maxMs: timed ? a.maxMs : null,
    hist: [...a.hist],
  };
}

const ldAgg = {
  count: n(sql`sum(${ld.samples})`),
  timed: n(sql`sum(${ld.timed})`),
  errors: n(sql`sum(${ld.errors})`),
  sumMs: n(sql`sum(${ld.durationMsSum})`),
  maxMs: n(sql`max(${ld.durationMsMax})`),
  hist: sql<unknown>`usage_hist_sum(${ld.latencyHist})`,
};

const aggOf = (r: { count: number; timed: number; errors: number; sumMs: number; maxMs: number; hist: unknown }): LatencyAgg => ({ ...r, hist: histOf(r.hist) });

/** Ingestion: every ingest.* request kind. App building: build.app. */
const isIngestKind = (kind: string) => kind.startsWith("ingest.");
const isBuildKind = (kind: string) => kind === "build.app";

export async function latencyOverview(period: Period): Promise<LatencyOverview> {
  const w = window(period);
  const [requests, stages, calls] = await Promise.all([
    db
      .select({ name: ld.name, ...ldAgg })
      .from(ld)
      .where(and(w.latency, eq(ld.scope, "request")))
      .groupBy(ld.name),
    db
      .select({ name: ld.name, ...ldAgg })
      .from(ld)
      .where(and(w.latency, eq(ld.scope, "step")))
      .groupBy(ld.name),
    // Model calls with a measured duration, per step and model (a billing checkpoint has none).
    db
      .select({
        step: d.step,
        model: d.model,
        count: n(sql`sum(${d.timedCalls})`),
        timed: n(sql`sum(${d.timedCalls})`),
        errors: n(sql`0`),
        sumMs: n(sql`sum(${d.durationMsSum})`),
        maxMs: n(sql`max(${d.durationMsMax})`),
        hist: sql<unknown>`usage_hist_sum(${d.latencyHist})`,
      })
      .from(d)
      .where(and(w.daily, gt(d.timedCalls, 0)))
      .groupBy(d.step, d.model),
  ]);
  const ingest = zeroAgg();
  const build = zeroAgg();
  const requestRows: RequestLatencyRow[] = [];
  for (const r of requests) {
    const a = aggOf(r);
    if (isIngestKind(r.name)) mergeAgg(ingest, a);
    if (isBuildKind(r.name)) mergeAgg(build, a);
    requestRows.push({ kind: r.name, ...figuresOf(a) });
  }
  requestRows.sort((a, b) => a.kind.localeCompare(b.kind));
  const steps: StepLatencyRow[] = [
    ...stages.map((r) => ({ source: "stage" as const, step: r.name, model: null, ...figuresOf(aggOf(r)) })),
    ...calls.map((r) => ({ source: "call" as const, step: r.step, model: r.model, ...figuresOf(aggOf(r)) })),
  ].sort((a, b) => (b.avgMs ?? -1) - (a.avgMs ?? -1) || a.step.localeCompare(b.step));
  return { period, ingest: figuresOf(ingest), build: figuresOf(build), requests: requestRows, steps };
}

/** Per user: ingestion (ingest.*) and app build (build.app) request latency. Users with neither are left out. */
export async function userLatency(period: Period): Promise<UserLatencyRow[]> {
  const w = window(period);
  const u = t.authUsers;
  const rows = await db
    .select({ userId: ld.userId, name: ld.name, userName: u.name, email: u.email, ...ldAgg })
    .from(ld)
    .leftJoin(u, eq(u.id, ld.userId))
    .where(and(w.latency, eq(ld.scope, "request"), isNotNull(ld.userId), or(sql`${ld.name} like 'ingest.%'`, eq(ld.name, "build.app"))))
    .groupBy(ld.userId, ld.name, u.name, u.email);
  const byUser = new Map<string, { name: string | null; email: string | null; ingest: LatencyAgg; build: LatencyAgg }>();
  for (const r of rows) {
    if (!r.userId) continue;
    let e = byUser.get(r.userId);
    if (!e) byUser.set(r.userId, (e = { name: r.userName, email: r.email, ingest: zeroAgg(), build: zeroAgg() }));
    mergeAgg(isBuildKind(r.name) ? e.build : e.ingest, aggOf(r));
  }
  return [...byUser]
    .map(([userId, e]) => ({ userId, name: e.name, email: e.email, ingest: figuresOf(e.ingest), build: figuresOf(e.build) }))
    .sort((a, b) => b.ingest.count + b.build.count - (a.ingest.count + a.build.count) || a.userId.localeCompare(b.userId));
}

const NO_LATENCY = (): LatencyFigures => figuresOf(zeroAgg());

/** Conversations with their user: every figure is on the summary row the agent's meter wrote. */
function conversationQuery(where: SQL | undefined) {
  return db
    .select({ c: vc, userName: t.authUsers.name, userEmail: t.authUsers.email })
    .from(vc)
    .leftJoin(t.authUsers, eq(t.authUsers.id, vc.userId))
    .where(where);
}

type ConversationRow = Awaited<ReturnType<ReturnType<typeof conversationQuery>["execute"]>>[number];

function toSummary(r: ConversationRow): ConversationSummary {
  const c = r.c;
  return {
    id: c.id,
    userId: c.userId,
    userName: r.userName,
    userEmail: r.userEmail,
    startedAt: c.startedAt,
    endedAt: c.endedAt,
    durationSec: c.durationMs / 1000,
    turns: c.turns,
    asrSecondsSent: c.asrSecondsSent,
    asrSecondsHeard: c.asrSecondsHeard,
    ttsChars: c.ttsChars,
    ttsCachedChars: c.ttsCachedChars,
    ttsAudioSec: c.ttsAudioMs / 1000,
    ttsProvider: c.ttsProvider,
    llmInputTokens: c.llmInputTokens,
    llmOutputTokens: c.llmOutputTokens,
    jevInputTokens: c.jevInputTokens,
    costUsd: c.costUsd,
    breakdown: breakdownOf(c.breakdown),
    turnLatency: turnLatencyOf(c),
  };
}

function turnLatencyOf(c: { timedTurns: number; turnLatencyMsSum: number; turnLatencyMsMax: number; turnLatencyHist: unknown }): ConversationSummary["turnLatency"] {
  const f = figuresOf({ count: c.timedTurns, timed: c.timedTurns, errors: 0, sumMs: c.turnLatencyMsSum, maxMs: c.turnLatencyMsMax, hist: histOf(c.turnLatencyHist) });
  return { timedTurns: c.timedTurns, avgMs: f.avgMs, p50Ms: f.p50Ms, p95Ms: f.p95Ms, maxMs: f.maxMs, hist: f.hist };
}

/** Newest first; `before` is the startedAt of the last row of the previous page. */
export async function conversationList(period: Period, opts: { userId?: string; before?: Date | null; limit?: number } = {}): Promise<ConversationSummary[]> {
  const w = window(period);
  const limit = Math.max(1, Math.min(opts.limit ?? 50, 1_000));
  const rows = await conversationQuery(and(w.conv, opts.userId ? eq(vc.userId, opts.userId) : undefined, opts.before ? lt(vc.startedAt, opts.before) : undefined))
    .orderBy(desc(vc.startedAt), desc(vc.id))
    .limit(limit);
  return rows.map(toSummary);
}

const UNITS = new Set<string>(t.USAGE_UNITS);
const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : Number(v) || 0);

/** The stored lines, most expensive first, tolerating anything malformed in the jsonb. */
function linesOf(raw: unknown): ConversationLine[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter((x): x is Record<string, unknown> => !!x && typeof x === "object" && UNITS.has(String((x as { unit?: unknown }).unit)))
    .map((x) => ({
      step: String(x.step ?? ""),
      model: String(x.model ?? ""),
      unit: x.unit as ConversationLine["unit"],
      calls: num(x.calls),
      quantity: num(x.quantity),
      inputTokens: num(x.inputTokens),
      outputTokens: num(x.outputTokens),
      costUsd: num(x.costUsd),
    }))
    .sort((a, b) => b.costUsd - a.costUsd || a.step.localeCompare(b.step));
}

/** At most this many sampled calls are listed for one conversation. */
const SAMPLED_MAX = 200;

export async function conversationDetail(id: string): Promise<{ conversation: ConversationSummary; lines: ConversationLine[]; sampledCalls: SampledCall[] } | null> {
  if (!UUID_RE.test(id)) return null;
  const l = t.aiUsageLog;
  const [[row], sampledCalls] = await Promise.all([
    conversationQuery(eq(vc.id, id)).limit(1),
    db
      .select({ id: l.id, at: l.at, step: l.step, model: l.model, costUsd: sql<number>`${l.inputCost} + ${l.outputCost}`.mapWith(Number), status: l.status })
      .from(l)
      .where(eq(l.requestId, id))
      .orderBy(l.id)
      .limit(SAMPLED_MAX),
  ]);
  if (!row) return null;
  return { conversation: toSummary(row), lines: linesOf(row.c.lines), sampledCalls };
}

/** "Li Jie had a conversation for 7 min on 6 Oct 2026 that used a total of USD 0.0142." */
export function conversationSentence(c: Pick<ConversationSummary, "userName" | "userEmail" | "durationSec" | "startedAt" | "costUsd">): string {
  const who = c.userName || c.userEmail || "Someone";
  const mins = c.durationSec < 60 ? `${Math.round(c.durationSec)} s` : `${Math.round(c.durationSec / 60)} min`;
  const day = new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Kuala_Lumpur", day: "numeric", month: "short", year: "numeric" }).format(c.startedAt);
  return `${who} had a conversation for ${mins} on ${day} that used a total of USD ${c.costUsd.toFixed(4)}.`;
}
