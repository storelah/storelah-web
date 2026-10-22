/**
 * Per-user limits on the routes that call paid models (rules in ./rate-limit-core.ts): a burst limit per action and
 * minute, then the weekly quota the person sees on Settings. Actions: POST /api/capture and confirming a held capture
 * ("capture") and voice-session tokens ("voice") count against Ingest; the Build chat ("build"), one-shot app builds
 * ("generate") and designed views ("design") against Build. The MCP layer's actions have no quota, only a per-minute
 * limit: every request to /mcp ("mcp", per user) and, per IP address, client registrations ("register") and
 * authorize requests for a client not known yet ("discover"). Limits come from env.rateLimits() and env.quotas().
 *
 * Usage is measured in requests, not tokens. Token use per user is metered (ai_usage_daily, src/lib/usage/*), but it is
 * written after the fact by a buffered queue, so it cannot stop the request that crosses a line; voice is billed in
 * seconds and speech-to-text in audio, not tokens; and "12 of 200 this week" is a number a person can predict, where a
 * token count is not. The per-turn caps on the Build chat (context, output, steps: src/lib/ai/build-history.ts and
 * src/app/api/build/route.ts) bound what one request can cost, so a count of requests bounds the week.
 *
 * Counted in Postgres (rate_limits), so every web replica shares one count: each rule is a single atomic upsert that
 * adds one hit unless the window is full, on the owner connection outside any transaction, so it needs no session
 * state and works behind PgBouncer in transaction mode. When the count cannot be read (the database is down) the
 * request is refused with 503 rather than let through unmetered.
 *
 * Usage, in a route handler after guardApi() and requireAccess(), once the request is known to be valid:
 *   const limited = await rateLimit("build", userId);
 *   if (limited) return limited;
 */
import { and, eq, inArray, lt, sql } from "drizzle-orm";
import { NextResponse } from "next/server";
import { db } from "@/lib/db/client";
import { rateLimits } from "@/lib/db/schema";
import { env } from "@/lib/env";
import { checkRate, QUOTA_OF, QUOTAS, quotaKey, quotaUsage, WEEK, weekRule, type ActionLimits, type HitStore, type QuotaUsage, type RateAction, type RateRule } from "./rate-limit-core";

/** One in this many checks also deletes expired counters. */
const CLEANUP_EVERY = 200;

/** The start of the window `rule` is in now, by the database's clock (the same clock the upsert counts with). */
const windowStartSql = (rule: RateRule) => {
  const w = rule.windowSeconds;
  const o = rule.offsetSeconds ?? 0;
  return sql`to_timestamp(floor((extract(epoch from now()) - ${o}) / ${w}) * ${w} + ${o})`;
};

/** The upsert: a new window starts at 1; an existing one goes up by one only while it is under the limit. */
export const pgHitStore: HitStore = async (key, subject, rule) => {
  const w = rule.windowSeconds;
  const start = windowStartSql(rule);
  const rows = await db
    .insert(rateLimits)
    .values({ bucket: key, subject, windowSeconds: w, windowStart: start, hits: 1, expiresAt: sql`${start} + make_interval(secs => ${w})` })
    .onConflictDoUpdate({
      target: [rateLimits.bucket, rateLimits.subject, rateLimits.windowSeconds, rateLimits.windowStart],
      set: { hits: sql`${rateLimits.hits} + 1` },
      setWhere: sql`${rateLimits.hits} < ${rule.limit}`,
    })
    .returning({ hits: rateLimits.hits });
  return rows.length > 0;
};

/**
 * The burst limit of an action and the week of the quota it counts against, from the environment. An action with no
 * quota (mcp: requests to /mcp cost no model) has no week, only its per-minute limit.
 */
export function limitsFor(action: RateAction): ActionLimits {
  const quota = QUOTA_OF[action];
  return { perMinute: env.rateLimits()[action], perWeek: quota ? env.quotas()[quota] : 0 };
}

function cleanup() {
  if (Math.random() * CLEANUP_EVERY >= 1) return;
  db.delete(rateLimits)
    .where(lt(rateLimits.expiresAt, sql`now() - interval '1 hour'`))
    .catch((e) => console.error("[rate-limit] cleanup failed", e));
}

/**
 * Counts one request of `userId` for `action`. Null when it may go ahead; otherwise the response to return: 429 with
 * the message for the person and Retry-After, or 503 when the count could not be read.
 */
/**
 * `subject` is who is counted: a user id, or "ip:<address>" for the MCP layer's per-IP limits. Only the subject is
 * logged with a refusal.
 */
export async function rateLimit(action: RateAction, subject: string, store: HitStore = pgHitStore): Promise<NextResponse | null> {
  try {
    const decision = await checkRate(store, action, subject, limitsFor(action));
    cleanup();
    if (decision.ok) return null;
    console.warn(`[rate-limit] ${action} refused for ${subject.startsWith("ip:") ? subject : `user ${subject}`} (${decision.scope}: ${decision.rule.limit}/${decision.rule.windowSeconds}s)`);
    return NextResponse.json(
      { error: decision.message, retryAfter: decision.retryAfterSeconds, ...(decision.scope === "quota" ? { quota: true } : {}) },
      { status: 429, headers: { "retry-after": String(decision.retryAfterSeconds), "cache-control": "no-store" } },
    );
  } catch (e) {
    console.error(`[rate-limit] ${action} check failed`, e);
    return NextResponse.json({ error: "Something went wrong. Try again in a moment." }, { status: 503, headers: { "retry-after": "5" } });
  }
}

/**
 * This week's use of each quota by `userId`, for the Settings page. Only quotas that are on: one set to 0 is never
 * counted, so it has no number to show. Empty when it cannot be read (logged).
 */
export async function weeklyUsage(userId: string): Promise<QuotaUsage[]> {
  const limits = env.quotas();
  const on = QUOTAS.filter((q) => limits[q] > 0);
  if (on.length === 0) return [];
  try {
    const rows = await db
      .select({ bucket: rateLimits.bucket, hits: rateLimits.hits })
      .from(rateLimits)
      .where(
        and(
          eq(rateLimits.subject, userId),
          inArray(rateLimits.bucket, on.map(quotaKey)),
          eq(rateLimits.windowSeconds, WEEK),
          eq(rateLimits.windowStart, windowStartSql(weekRule(0))),
        ),
      );
    const now = Date.now();
    return on.map((q) => quotaUsage(q, rows.find((r) => r.bucket === quotaKey(q))?.hits ?? 0, limits[q], now));
  } catch (e) {
    console.error("[rate-limit] could not read weekly usage", e);
    return [];
  }
}
