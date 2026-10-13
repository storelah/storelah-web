/**
 * Per-user rate limits on the routes that call paid models: POST /api/capture and confirming a held capture
 * ("capture"), the Build chat ("build"), one-shot app builds ("generate"), designed views ("design") and voice-session
 * tokens ("voice"). Limits per minute and per day come from env.rateLimits() (RATE_LIMIT_* variables); the rules
 * themselves are in ./rate-limit-core.ts.
 *
 * Counted in Postgres (rate_limits), so every web replica shares one count: each rule is a single atomic upsert that
 * adds one hit unless the window is full, on the owner connection outside any transaction, so it needs no session
 * state and works behind PgBouncer in transaction mode. When the count cannot be read (the database is down) the
 * request is refused with 503 rather than let through unmetered.
 *
 * Usage, in a route handler after guardApi() and requireAccess():
 *   const limited = await rateLimit("build", userId);
 *   if (limited) return limited;
 */
import { lt, sql } from "drizzle-orm";
import { NextResponse } from "next/server";
import { db } from "@/lib/db/client";
import { rateLimits } from "@/lib/db/schema";
import { env } from "@/lib/env";
import { checkRate, DAY, MINUTE, type HitStore, type RateBucket, type RateRule } from "./rate-limit-core";

/** One in this many checks also deletes expired counters. */
const CLEANUP_EVERY = 200;

/** The upsert: a new window starts at 1; an existing one goes up by one only while it is under the limit. */
export const pgHitStore: HitStore = async (bucket, subject, rule) => {
  const w = rule.windowSeconds;
  const start = sql`to_timestamp(floor(extract(epoch from now()) / ${w}) * ${w})`;
  const rows = await db
    .insert(rateLimits)
    .values({ bucket, subject, windowSeconds: w, windowStart: start, hits: 1, expiresAt: sql`${start} + make_interval(secs => ${w})` })
    .onConflictDoUpdate({
      target: [rateLimits.bucket, rateLimits.subject, rateLimits.windowSeconds, rateLimits.windowStart],
      set: { hits: sql`${rateLimits.hits} + 1` },
      setWhere: sql`${rateLimits.hits} < ${rule.limit}`,
    })
    .returning({ hits: rateLimits.hits });
  return rows.length > 0;
};

/** The rules for one bucket, from the environment. */
export function rulesFor(bucket: RateBucket): RateRule[] {
  const l = env.rateLimits()[bucket];
  return [
    { windowSeconds: MINUTE, limit: l.perMinute },
    { windowSeconds: DAY, limit: l.perDay },
  ];
}

function cleanup() {
  if (Math.random() * CLEANUP_EVERY >= 1) return;
  db.delete(rateLimits)
    .where(lt(rateLimits.expiresAt, sql`now() - interval '1 hour'`))
    .catch((e) => console.error("[rate-limit] cleanup failed", e));
}

/**
 * Counts one request of `userId` in `bucket`. Null when it may go ahead; otherwise the response to return: 429 with
 * the message for the person and Retry-After, or 503 when the count could not be read.
 */
export async function rateLimit(bucket: RateBucket, userId: string, store: HitStore = pgHitStore): Promise<NextResponse | null> {
  try {
    const decision = await checkRate(store, bucket, userId, rulesFor(bucket));
    cleanup();
    if (decision.ok) return null;
    console.warn(`[rate-limit] ${bucket} refused for user ${userId} (${decision.rule.limit}/${decision.rule.windowSeconds}s)`);
    return NextResponse.json(
      { error: decision.message, retryAfter: decision.retryAfterSeconds },
      { status: 429, headers: { "retry-after": String(decision.retryAfterSeconds), "cache-control": "no-store" } },
    );
  } catch (e) {
    console.error(`[rate-limit] ${bucket} check failed`, e);
    return NextResponse.json({ error: "Something went wrong. Try again in a moment." }, { status: 503, headers: { "retry-after": "5" } });
  }
}
