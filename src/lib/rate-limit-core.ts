/**
 * Per-user limits on the routes that call paid models (speech-to-text, the LLMs, voice sessions), plus the per-minute
 * limits of the MCP layer (requests to /mcp per user; client registrations and discoveries per IP address), with no
 * database or Next.js imports so the rules are unit-tested (agent/tests/rate-limit.test.ts). The Postgres store, the 429 response
 * and the usage read for the Settings page live in src/lib/rate-limit.ts.
 *
 * Two layers, checked in this order for every request:
 *  - a burst limit per ACTION (capture, build, generate, design, voice, mcp), per minute: internal, it only stops a
 *    script or a stuck client from firing requests in a loop (mcp: every request an AI client makes to /mcp);
 *  - a weekly QUOTA per user-facing kind of work, the one the person sees on Settings: "Build" (the Build chat, one-shot
 *    app builds, designed views) and "Entries" (the `ingest` quota: captures, confirming a held capture, voice
 *    sessions). The week starts Monday 00:00 in Kuala Lumpur.
 *
 * Fixed windows: a rule "30 per 60 s" counts hits in the window that `now` falls in and refuses the 31st until the next
 * one starts. A request refused by its burst limit does not use up the week. A limit of 0 switches that rule off.
 * Usage is a count of requests, not tokens: the header of src/lib/rate-limit.ts says why.
 */

/**
 * The limited actions; each has its own burst limit. All but "mcp" spend money on models; "mcp" (every request an AI
 * client makes to /mcp: initialize, tools/list, ping, each tool call) is limited per minute only, against a stuck or
 * looping client, and counts against no weekly quota (QUOTA_OF.mcp is null). "register" (an AI client registering itself,
 * POST /api/auth/oauth2/register, unauthenticated) and "discover" (an authorize request naming a metadata-document
 * client not stored yet) are counted per IP address, per minute only. A tool that does call a model (log_entry)
 * also counts as a "capture", and that one does count against the Entries quota.
 */
export const RATE_ACTIONS = ["capture", "build", "generate", "design", "voice", "mcp", "register", "discover"] as const;
export type RateAction = (typeof RATE_ACTIONS)[number];

/** The weekly quotas the person sees, and which actions count against each (null: none, a burst limit only). */
export const QUOTAS = ["build", "ingest"] as const;
export type Quota = (typeof QUOTAS)[number];
export const QUOTA_OF: Record<RateAction, Quota | null> = { build: "build", generate: "build", design: "build", capture: "ingest", voice: "ingest", mcp: null, register: null, discover: null };
/** The names the person sees on Settings and in the quota-used message: plain words, so "ingest" stays internal. */
export const QUOTA_LABEL: Record<Quota, string> = { build: "Build", ingest: "Entries" };

/**
 * One window rule. `offsetSeconds` shifts where windows start (windows start at epoch + offset + k × length), so a week
 * can start on a Monday in Kuala Lumpur instead of on the epoch's Thursday in UTC.
 */
export type RateRule = { windowSeconds: number; limit: number; offsetSeconds?: number };

/**
 * Counts one hit of `subject` under `key` for the window `rule` is in now, unless the window already holds `limit`
 * hits. True when the hit was counted (allowed), false when the window is full. Must be atomic across replicas.
 */
export type HitStore = (key: string, subject: string, rule: RateRule) => Promise<boolean>;

export type RateDecision = { ok: true } | { ok: false; scope: "burst" | "quota"; rule: RateRule; retryAfterSeconds: number; message: string };

export const MINUTE = 60;
export const DAY = 24 * 60 * 60;
export const WEEK = 7 * DAY;
/** Monday 00:00 in Kuala Lumpur (UTC+8, no daylight saving) is Sunday 16:00 UTC; 1970-01-04 16:00 UTC is 4 days less 8 h after the epoch. */
export const KL_WEEK_OFFSET = 4 * DAY - 8 * 60 * 60;

/** The counter keys (rate_limits.bucket): one per action for the burst limit, one per quota for the week. */
export const burstKey = (action: RateAction) => `burst:${action}`;
export const quotaKey = (quota: Quota) => `quota:${quota}`;

/** Start of the window `nowMs` falls in, in whole seconds since the epoch. */
export const windowStart = (nowMs: number, windowSeconds: number, offsetSeconds = 0) =>
  Math.floor((nowMs / 1000 - offsetSeconds) / windowSeconds) * windowSeconds + offsetSeconds;

/** Whole seconds until the window `nowMs` falls in ends, at least 1. */
export function secondsLeft(nowMs: number, windowSeconds: number, offsetSeconds = 0): number {
  return Math.max(1, Math.ceil(windowStart(nowMs, windowSeconds, offsetSeconds) + windowSeconds - nowMs / 1000));
}

/** The week rule for a quota of `limit` requests. */
export const weekRule = (limit: number): RateRule => ({ windowSeconds: WEEK, limit, offsetSeconds: KL_WEEK_OFFSET });

/** When this quota week ends (the next Monday 00:00 in Kuala Lumpur), as a Date. */
export const weekResetsAt = (nowMs: number) => new Date((windowStart(nowMs, WEEK, KL_WEEK_OFFSET) + WEEK) * 1000);

/** What each action counts, in the person's words, for the burst message. */
const NOUN: Record<RateAction, string> = {
  capture: "entries",
  build: "messages to the builder",
  generate: "app builds",
  design: "view designs",
  voice: "voice sessions",
  mcp: "requests from your AI app",
  register: "app registrations",
  discover: "new apps connecting",
};

function wait(seconds: number): string {
  if (seconds < 90) return `${seconds} second${seconds === 1 ? "" : "s"}`;
  const minutes = Math.ceil(seconds / 60);
  if (minutes < 90) return `${minutes} minutes`;
  const hours = Math.ceil(seconds / 3600);
  return `about ${hours} hour${hours === 1 ? "" : "s"}`;
}

/** The message a request refused by its burst limit shows the person. */
export const burstMessage = (action: RateAction, retryAfterSeconds: number) => `Too many ${NOUN[action]} in a short time. Try again in ${wait(retryAfterSeconds)}.`;

/** The message a request past the weekly quota shows the person. */
export const quotaMessage = (quota: Quota) => `You've used this week's ${QUOTA_LABEL[quota]} quota. It resets Monday.`;

export type ActionLimits = { perMinute: number; perWeek: number };

/** Checks (and counts) one request of `subject` for `action`: its burst limit first, then its quota's week. */
export async function checkRate(store: HitStore, action: RateAction, subject: string, limits: ActionLimits, nowMs = Date.now()): Promise<RateDecision> {
  const burst: RateRule = { windowSeconds: MINUTE, limit: limits.perMinute };
  if (burst.limit > 0 && !(await store(burstKey(action), subject, burst))) {
    const retryAfterSeconds = secondsLeft(nowMs, MINUTE);
    return { ok: false, scope: "burst", rule: burst, retryAfterSeconds, message: burstMessage(action, retryAfterSeconds) };
  }
  const quota = QUOTA_OF[action];
  const week = weekRule(limits.perWeek);
  if (quota && week.limit > 0 && !(await store(quotaKey(quota), subject, week))) {
    const retryAfterSeconds = secondsLeft(nowMs, WEEK, KL_WEEK_OFFSET);
    return { ok: false, scope: "quota", rule: week, retryAfterSeconds, message: quotaMessage(quota) };
  }
  return { ok: true };
}

/** One quota's use this week, for the Settings page. `limit` 0 means no quota. */
export type QuotaUsage = { quota: Quota; label: string; used: number; limit: number; resetsAt: Date };

export function quotaUsage(quota: Quota, hits: number, limit: number, nowMs = Date.now()): QuotaUsage {
  return { quota, label: QUOTA_LABEL[quota], used: limit > 0 ? Math.min(hits, limit) : hits, limit, resetsAt: weekResetsAt(nowMs) };
}

/** An in-memory HitStore with the same semantics as the Postgres one, for tests and scripts. */
export function memoryHitStore(now: () => number = Date.now): HitStore & { hits: Map<string, number> } {
  const hits = new Map<string, number>();
  const store = async (key: string, subject: string, rule: RateRule) => {
    const k = `${key}|${subject}|${rule.windowSeconds}|${windowStart(now(), rule.windowSeconds, rule.offsetSeconds)}`;
    const n = hits.get(k) ?? 0;
    if (n >= rule.limit) return false;
    hits.set(k, n + 1);
    return true;
  };
  return Object.assign(store, { hits });
}
