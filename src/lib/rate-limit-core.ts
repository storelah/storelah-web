/**
 * Per-user rate limits for the routes that call paid models (speech-to-text, the LLMs, voice sessions), with no
 * database or Next.js imports so the rules are unit-tested (agent/tests/rate-limit.test.ts). The Postgres store and the
 * 429 response live in src/lib/rate-limit.ts.
 *
 * Fixed windows: a rule "30 per 60 s" counts hits in the window floor(now / 60 s) and refuses the 31st until the next
 * one starts. A bucket can have several rules (per minute and per day); they are checked shortest first and a refused
 * rule stops there, so a request refused by the minute limit does not use up the day's allowance. A rule's limit of 0
 * switches it off.
 */

/** The model-spending actions that are limited, each counted on its own. */
export const RATE_BUCKETS = ["capture", "build", "generate", "design", "voice"] as const;
export type RateBucket = (typeof RATE_BUCKETS)[number];

export type RateRule = { windowSeconds: number; limit: number };

/**
 * Counts one hit of `subject` in `bucket` for the window `rule` is in now, unless the window already holds `limit`
 * hits. True when the hit was counted (allowed), false when the window is full. Must be atomic across replicas.
 */
export type HitStore = (bucket: RateBucket, subject: string, rule: RateRule) => Promise<boolean>;

export type RateDecision = { ok: true } | { ok: false; rule: RateRule; retryAfterSeconds: number; message: string };

export const MINUTE = 60;
export const DAY = 24 * 60 * 60;

/** Start of the window `nowMs` falls in, in whole seconds since the epoch (UTC; a day window starts at 00:00 UTC). */
export const windowStart = (nowMs: number, windowSeconds: number) => Math.floor(nowMs / 1000 / windowSeconds) * windowSeconds;

/** Whole seconds until the window `nowMs` falls in ends, at least 1. */
export function secondsLeft(nowMs: number, windowSeconds: number): number {
  return Math.max(1, Math.ceil(windowStart(nowMs, windowSeconds) + windowSeconds - nowMs / 1000));
}

/** What each bucket counts, in the person's words. */
const NOUN: Record<RateBucket, string> = {
  capture: "entries",
  build: "messages to the builder",
  generate: "app builds",
  design: "view designs",
  voice: "voice sessions",
};

function wait(seconds: number): string {
  if (seconds < 90) return `${seconds} second${seconds === 1 ? "" : "s"}`;
  const minutes = Math.ceil(seconds / 60);
  if (minutes < 90) return `${minutes} minutes`;
  const hours = Math.ceil(seconds / 3600);
  return `about ${hours} hour${hours === 1 ? "" : "s"}`;
}

/** The message a refused request shows the person. */
export function limitMessage(bucket: RateBucket, rule: RateRule, retryAfterSeconds: number): string {
  const noun = NOUN[bucket];
  if (rule.windowSeconds >= DAY) return `You have reached today's limit of ${rule.limit} ${noun}. It resets in ${wait(retryAfterSeconds)}.`;
  return `Too many ${noun} in a short time. Try again in ${wait(retryAfterSeconds)}.`;
}

/** Checks (and counts) one request of `subject` against `rules`, shortest window first. */
export async function checkRate(store: HitStore, bucket: RateBucket, subject: string, rules: RateRule[], nowMs = Date.now()): Promise<RateDecision> {
  const active = rules.filter((r) => r.limit > 0 && r.windowSeconds > 0).sort((a, b) => a.windowSeconds - b.windowSeconds);
  for (const rule of active) {
    if (await store(bucket, subject, rule)) continue;
    const retryAfterSeconds = secondsLeft(nowMs, rule.windowSeconds);
    return { ok: false, rule, retryAfterSeconds, message: limitMessage(bucket, rule, retryAfterSeconds) };
  }
  return { ok: true };
}

/** An in-memory HitStore with the same semantics as the Postgres one, for tests and scripts. */
export function memoryHitStore(now: () => number = Date.now): HitStore & { hits: Map<string, number> } {
  const hits = new Map<string, number>();
  const store = async (bucket: RateBucket, subject: string, rule: RateRule) => {
    const key = `${bucket}|${subject}|${rule.windowSeconds}|${windowStart(now(), rule.windowSeconds)}`;
    const n = hits.get(key) ?? 0;
    if (n >= rule.limit) return false;
    hits.set(key, n + 1);
    return true;
  };
  return Object.assign(store, { hits });
}
