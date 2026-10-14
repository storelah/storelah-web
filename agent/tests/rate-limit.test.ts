/**
 * The per-user rate limits' rules (src/lib/rate-limit-core.ts): fixed windows, minute before day, a refusal that does
 * not use up the longer window, Retry-After, the person's message, and limits switched off with 0. The Postgres store
 * has the same semantics (one upsert per rule, WHERE hits < limit); it is exercised against a real database by hand.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { checkRate, DAY, limitMessage, memoryHitStore, MINUTE, secondsLeft, windowStart, type RateRule } from "@/lib/rate-limit-core";

const T0 = Date.UTC(2026, 9, 14, 3, 0, 10); // 10 s into a minute, 03:00:10 UTC
const rules = (perMinute: number, perDay: number): RateRule[] => [
  { windowSeconds: DAY, limit: perDay },
  { windowSeconds: MINUTE, limit: perMinute },
];

test("windows are fixed and Retry-After is the time left in the window", () => {
  assert.equal(windowStart(T0, MINUTE), Date.UTC(2026, 9, 14, 3, 0, 0) / 1000);
  assert.equal(windowStart(T0, DAY), Date.UTC(2026, 9, 14) / 1000);
  assert.equal(secondsLeft(T0, MINUTE), 50);
  assert.equal(secondsLeft(T0, DAY), 21 * 3600 - 10);
  assert.equal(secondsLeft(Date.UTC(2026, 9, 14, 3, 0, 59, 999), MINUTE), 1);
});

test("a minute's limit refuses the next request until the next minute", async () => {
  let now = T0;
  const store = memoryHitStore(() => now);
  for (let i = 0; i < 3; i++) assert.deepEqual(await checkRate(store, "build", "u1", rules(3, 100), now), { ok: true });
  const refused = await checkRate(store, "build", "u1", rules(3, 100), now);
  assert.equal(refused.ok, false);
  if (refused.ok) return;
  assert.equal(refused.rule.windowSeconds, MINUTE);
  assert.equal(refused.retryAfterSeconds, 50);
  assert.match(refused.message, /Try again in 50 seconds/);
  now = T0 + 50_000; // the next minute
  assert.deepEqual(await checkRate(store, "build", "u1", rules(3, 100), now), { ok: true });
});

test("users and buckets are counted separately", async () => {
  const store = memoryHitStore(() => T0);
  assert.equal((await checkRate(store, "voice", "u1", rules(1, 10), T0)).ok, true);
  assert.equal((await checkRate(store, "voice", "u1", rules(1, 10), T0)).ok, false);
  assert.equal((await checkRate(store, "voice", "u2", rules(1, 10), T0)).ok, true);
  assert.equal((await checkRate(store, "capture", "u1", rules(1, 10), T0)).ok, true);
});

test("a request refused by the minute does not use up the day", async () => {
  const store = memoryHitStore(() => T0);
  for (let i = 0; i < 10; i++) await checkRate(store, "capture", "u1", rules(2, 5), T0);
  // Two allowed, eight refused by the minute: the day counted only the two.
  assert.equal(store.hits.get(`capture|u1|${DAY}|${windowStart(T0, DAY)}`), 2);
});

test("the day's limit holds across minutes and says when it resets", async () => {
  let now = T0;
  const store = memoryHitStore(() => now);
  for (let i = 0; i < 5; i++) {
    assert.equal((await checkRate(store, "capture", "u1", rules(30, 5), now)).ok, true);
    now += 60_000;
  }
  const refused = await checkRate(store, "capture", "u1", rules(30, 5), now);
  assert.equal(refused.ok, false);
  if (refused.ok) return;
  assert.equal(refused.rule.windowSeconds, DAY);
  assert.match(refused.message, /today's limit of 5 entries/);
  assert.match(refused.message, /about 21 hours/);
});

test("a limit of 0 is off", async () => {
  const store = memoryHitStore(() => T0);
  for (let i = 0; i < 50; i++) assert.equal((await checkRate(store, "generate", "u1", rules(0, 0), T0)).ok, true);
  assert.equal(store.hits.size, 0);
});

test("messages name what was limited", () => {
  assert.equal(limitMessage("voice", { windowSeconds: MINUTE, limit: 3 }, 1), "Too many voice sessions in a short time. Try again in 1 second.");
  assert.equal(limitMessage("design", { windowSeconds: MINUTE, limit: 10 }, 120), "Too many view designs in a short time. Try again in 2 minutes.");
});
