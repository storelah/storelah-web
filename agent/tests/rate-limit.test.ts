/**
 * The per-user limits' rules (src/lib/rate-limit-core.ts): a burst limit per action and minute, then the weekly quota
 * (Build or Ingest) from Monday 00:00 Kuala Lumpur time; a burst refusal that does not use up the week; Retry-After;
 * the person's messages; limits switched off with 0; and the Settings page's usage figures. The Postgres store has the
 * same semantics (one upsert per rule, WHERE hits < limit); it is exercised against a real database by hand.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { env } from "@/lib/env";
import {
  burstKey,
  burstMessage,
  checkRate,
  KL_WEEK_OFFSET,
  memoryHitStore,
  MINUTE,
  QUOTA_OF,
  quotaKey,
  quotaMessage,
  quotaUsage,
  secondsLeft,
  WEEK,
  weekResetsAt,
  windowStart,
} from "@/lib/rate-limit-core";

const T0 = Date.UTC(2026, 9, 14, 3, 0, 10); // Wednesday 14 Oct 2026, 03:00:10 UTC (11:00:10 in Kuala Lumpur)
const limits = (perMinute: number, perWeek: number) => ({ perMinute, perWeek });

test("the week starts Monday 00:00 in Kuala Lumpur (Sunday 16:00 UTC)", () => {
  // The week of T0 began Monday 12 Oct 00:00 KL = Sunday 11 Oct 16:00 UTC.
  assert.equal(windowStart(T0, WEEK, KL_WEEK_OFFSET), Date.UTC(2026, 9, 11, 16) / 1000);
  assert.equal(weekResetsAt(T0).toISOString(), "2026-10-18T16:00:00.000Z");
  // One second before Monday 00:00 KL is still the old week; at it, the new one.
  const monday = Date.UTC(2026, 9, 18, 16);
  assert.equal(windowStart(monday - 1000, WEEK, KL_WEEK_OFFSET), Date.UTC(2026, 9, 11, 16) / 1000);
  assert.equal(windowStart(monday, WEEK, KL_WEEK_OFFSET), monday / 1000);
  assert.equal(secondsLeft(monday - 1000, WEEK, KL_WEEK_OFFSET), 1);
});

test("minute windows are fixed and Retry-After is the time left in the window", () => {
  assert.equal(windowStart(T0, MINUTE), Date.UTC(2026, 9, 14, 3, 0, 0) / 1000);
  assert.equal(secondsLeft(T0, MINUTE), 50);
  assert.equal(secondsLeft(Date.UTC(2026, 9, 14, 3, 0, 59, 999), MINUTE), 1);
});

test("a minute's burst limit refuses the next request until the next minute", async () => {
  let now = T0;
  const store = memoryHitStore(() => now);
  for (let i = 0; i < 3; i++) assert.deepEqual(await checkRate(store, "build", "u1", limits(3, 100), now), { ok: true });
  const refused = await checkRate(store, "build", "u1", limits(3, 100), now);
  assert.equal(refused.ok, false);
  if (refused.ok) return;
  assert.equal(refused.scope, "burst");
  assert.equal(refused.retryAfterSeconds, 50);
  assert.equal(refused.message, "Too many messages to the builder in a short time. Try again in 50 seconds.");
  now = T0 + 50_000; // the next minute
  assert.deepEqual(await checkRate(store, "build", "u1", limits(3, 100), now), { ok: true });
});

test("actions share their quota's week: build chat, app builds and view designs are all Build", async () => {
  let now = T0;
  const store = memoryHitStore(() => now);
  for (const action of ["build", "generate", "design"] as const) {
    assert.equal((await checkRate(store, action, "u1", limits(10, 3), now)).ok, true);
    now += MINUTE * 1000;
  }
  const refused = await checkRate(store, "design", "u1", limits(10, 3), now);
  assert.equal(refused.ok, false);
  if (refused.ok) return;
  assert.equal(refused.scope, "quota");
  assert.equal(refused.message, "You've used this week's Build quota. It resets Monday.");
  // Ingest is its own week.
  assert.equal((await checkRate(store, "capture", "u1", limits(10, 3), now)).ok, true);
  assert.equal(store.hits.get(`${quotaKey("build")}|u1|${WEEK}|${windowStart(now, WEEK, KL_WEEK_OFFSET)}`), 3);
  assert.equal(store.hits.get(`${quotaKey("ingest")}|u1|${WEEK}|${windowStart(now, WEEK, KL_WEEK_OFFSET)}`), 1);
});

test("captures, confirmations and voice sessions are Ingest, shown as Entries; the quota resets on Monday", async () => {
  assert.equal(QUOTA_OF.capture, "ingest");
  assert.equal(QUOTA_OF.voice, "ingest");
  // Requests to /mcp have a burst limit only: no quota to count against, and no week in their limits.
  assert.equal(QUOTA_OF.mcp, null);
  let now = T0;
  const store = memoryHitStore(() => now);
  assert.equal((await checkRate(store, "voice", "u1", limits(0, 2), now)).ok, true);
  assert.equal((await checkRate(store, "capture", "u1", limits(0, 2), now)).ok, true);
  const refused = await checkRate(store, "capture", "u1", limits(0, 2), now);
  assert.equal(refused.ok, false);
  if (refused.ok) return;
  assert.equal(refused.message, quotaMessage("ingest"));
  assert.equal(refused.message, "You've used this week's Entries quota. It resets Monday.");
  // Retry-After runs to Monday 00:00 KL.
  assert.equal(refused.retryAfterSeconds, Math.ceil((weekResetsAt(now).getTime() - now) / 1000));
  now = weekResetsAt(now).getTime();
  assert.equal((await checkRate(store, "capture", "u1", limits(0, 2), now)).ok, true);
});

test("Entries default to 200 a week (round 88: the founder raised it from 50), Build to 200; the environment overrides", () => {
  const saved = { ingest: process.env.QUOTA_INGEST_PER_WEEK, build: process.env.QUOTA_BUILD_PER_WEEK };
  try {
    delete process.env.QUOTA_INGEST_PER_WEEK;
    delete process.env.QUOTA_BUILD_PER_WEEK;
    assert.deepEqual(env.quotas(), { build: 200, ingest: 200 });
    process.env.QUOTA_INGEST_PER_WEEK = "75";
    assert.equal(env.quotas().ingest, 75);
  } finally {
    for (const [k, v] of [["QUOTA_INGEST_PER_WEEK", saved.ingest], ["QUOTA_BUILD_PER_WEEK", saved.build]] as const) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
  }
});

test("users are counted separately", async () => {
  const store = memoryHitStore(() => T0);
  assert.equal((await checkRate(store, "voice", "u1", limits(1, 10), T0)).ok, true);
  assert.equal((await checkRate(store, "voice", "u1", limits(1, 10), T0)).ok, false);
  assert.equal((await checkRate(store, "voice", "u2", limits(1, 10), T0)).ok, true);
  assert.equal((await checkRate(store, "capture", "u1", limits(1, 10), T0)).ok, true);
});

test("a request refused by its burst limit does not use up the week", async () => {
  const store = memoryHitStore(() => T0);
  for (let i = 0; i < 10; i++) await checkRate(store, "capture", "u1", limits(2, 5), T0);
  // Two allowed, eight refused by the minute: the week counted only the two.
  assert.equal(store.hits.get(`${quotaKey("ingest")}|u1|${WEEK}|${windowStart(T0, WEEK, KL_WEEK_OFFSET)}`), 2);
  assert.equal(store.hits.get(`${burstKey("capture")}|u1|${MINUTE}|${windowStart(T0, MINUTE)}`), 2);
});

test("a limit of 0 is off", async () => {
  const store = memoryHitStore(() => T0);
  for (let i = 0; i < 50; i++) assert.equal((await checkRate(store, "generate", "u1", limits(0, 0), T0)).ok, true);
  assert.equal(store.hits.size, 0);
});

test("burst messages name what was limited", () => {
  assert.equal(burstMessage("voice", 1), "Too many voice sessions in a short time. Try again in 1 second.");
  assert.equal(burstMessage("design", 120), "Too many view designs in a short time. Try again in 2 minutes.");
});

test("usage for Settings: x of y this week, never past y, and when it resets", () => {
  const u = quotaUsage("build", 7, 200, T0);
  assert.deepEqual({ ...u, resetsAt: u.resetsAt.toISOString() }, { quota: "build", label: "Build", used: 7, limit: 200, resetsAt: "2026-10-18T16:00:00.000Z" });
  // The limit was lowered mid-week below what was used: shown as full, not past it.
  assert.equal(quotaUsage("ingest", 300, 250, T0).used, 250);
  // The person sees plain words on Settings, never the internal "ingest".
  assert.equal(quotaUsage("ingest", 0, 250, T0).label, "Entries");
  // No quota (0): the count is still shown.
  assert.equal(quotaUsage("ingest", 12, 0, T0).used, 12);
});
