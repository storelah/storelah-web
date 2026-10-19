/**
 * The browser capture outbox's rules (src/lib/audio/outbox-core.ts): how an upload's answer moves an item, retry
 * backoff, which items are due (leases, delays), keepalive eligibility, idempotency keys, and the polling schedule.
 * Pure functions: no IndexedDB, no network.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import {
  afterUpload,
  canKeepalive,
  classify,
  due,
  expired,
  foreignOwner,
  heldBack,
  isFinal,
  isHeldBack,
  KEEPALIVE_MAX_BYTES,
  MAX_AGE_MS,
  newItem,
  newKey,
  ownedBy,
  pollDelay,
  retryDelay,
  type OutboxItem,
} from "@/lib/audio/outbox-core";

const T0 = 1_700_000_000_000;
const voice = (bytes: number, key = "k1", at = T0): OutboxItem => newItem({ kind: "voice", audio: new ArrayBuffer(bytes), mime: "audio/wav" }, key, at);
const text = (s: string, key = "t1", at = T0): OutboxItem => newItem({ kind: "text", text: s }, key, at);

test("idempotency keys are random and match the server's pattern", () => {
  const a = newKey((n) => new Uint8Array(randomBytes(n)));
  const b = newKey((n) => new Uint8Array(randomBytes(n)));
  assert.match(a, /^[A-Za-z0-9_-]{8,64}$/);
  assert.notEqual(a, b);
});

test("answers are classified: accepted, retried, rejected, signed out", () => {
  assert.deepEqual(classify(202, { captureId: "c1" }), { kind: "accepted", captureId: "c1" });
  assert.deepEqual(classify(200, { captureId: "c1" }), { kind: "accepted", captureId: "c1" }); // a duplicate upload
  for (const s of [0, 408, 429, 500, 502, 503]) assert.equal(classify(s, null).kind, "retry", String(s));
  assert.equal(classify(202, {}).kind, "retry"); // no id: try again rather than lose it
  for (const s of [400, 404, 413, 415]) assert.equal(classify(s, { error: "bad" }).kind, "rejected", String(s));
  for (const s of [401, 403]) assert.equal(classify(s, null).kind, "signed-out", String(s));
  assert.deepEqual(classify(400, { error: "text missing" }), { kind: "rejected", reason: "text missing" });
  assert.deepEqual(classify(0, null), { kind: "retry", reason: "No connection." });
});

test("an accepted item keeps its capture id and drops the audio", () => {
  const next = afterUpload({ ...voice(32_000), leaseUntil: T0 + 30_000 }, { kind: "accepted", captureId: "c9" }, T0 + 1);
  assert.equal(next.state, "uploaded");
  assert.equal(next.captureId, "c9");
  assert.equal(next.audio, undefined);
  assert.equal(next.leaseUntil, 0);
});

test("a failed upload backs off 1 s, 2 s, 4 s … up to a minute", () => {
  assert.deepEqual([1, 2, 3, 4, 7, 20].map(retryDelay), [1_000, 2_000, 4_000, 8_000, 60_000, 60_000]);
  let item = voice(1000);
  item = afterUpload(item, { kind: "retry", reason: "No connection." }, T0);
  assert.equal(item.state, "pending");
  assert.equal(item.attempts, 1);
  assert.equal(item.nextAttemptAt, T0 + 1_000);
  item = afterUpload(item, { kind: "retry", reason: "No connection." }, T0 + 1_000);
  assert.equal(item.nextAttemptAt, T0 + 1_000 + 2_000);
  assert.equal(item.error, "No connection.");
});

test("over the rate limit (429): kept, and not sent again before the server's Retry-After", () => {
  const limited = classify(429, { error: "Too many entries in a short time. Try again in 40 seconds." }, "40");
  assert.deepEqual(limited, { kind: "retry", reason: "Too many entries in a short time. Try again in 40 seconds.", limited: true, retryAfterMs: 40_000 });
  const item = afterUpload(voice(1000), limited, T0);
  assert.equal(item.state, "pending");
  assert.ok(item.audio, "the recording is kept");
  assert.equal(item.nextAttemptAt, T0 + 40_000);
  assert.equal(item.limitedUntil, T0 + 40_000);
  // A plain failure afterwards clears the hold (the server set no new one).
  assert.equal(afterUpload(item, { kind: "retry", reason: "No connection." }, T0 + 41_000).limitedUntil, undefined);
  // No or a nonsense header: the usual backoff; a used-up weekly quota is honoured (up to a week), capped at 8 days.
  assert.equal(afterUpload(voice(1000), classify(429, null, "soon"), T0).nextAttemptAt, T0 + 1_000);
  assert.equal(afterUpload(voice(1000), classify(429, null, String(7 * 86_400)), T0).nextAttemptAt, T0 + 7 * 86_400_000);
  assert.equal(afterUpload(voice(1000), classify(429, null, String(30 * 86_400)), T0).nextAttemptAt, T0 + 8 * 86_400_000);
  // 503 (the limiter could not count) waits out its Retry-After too, but is not "limited".
  assert.deepEqual(classify(503, null, "5"), { kind: "retry", reason: "The server answered 503.", retryAfterMs: 5_000 });
});

test("a rejected item is not retried; a signed-out one stays pending", () => {
  const rejected = afterUpload(voice(10), { kind: "rejected", reason: "audio file missing" }, T0);
  assert.equal(rejected.state, "rejected");
  assert.equal(rejected.audio, undefined);
  const out = afterUpload(voice(10), { kind: "signed-out", reason: "Sign in to continue." }, T0);
  assert.equal(out.state, "pending");
  assert.ok(out.audio);
});

test("due: pending, unleased, past its retry delay, oldest first", () => {
  const a = { ...text("a", "a", T0 + 2) };
  const b = { ...text("b", "b", T0 + 1) };
  const leased = { ...text("c", "c"), leaseUntil: T0 + 10_000 }; // a page is uploading it
  const waiting = { ...text("d", "d"), nextAttemptAt: T0 + 5_000 };
  const sent = { ...text("e", "e"), state: "uploaded" as const, captureId: "x" };
  const items = [a, b, leased, waiting, sent];
  assert.deepEqual(
    due(items, T0 + 100).map((i) => i.key),
    ["b", "a"],
  );
  // On the next open every unsent entry goes at once, retry delay or not; leases still count.
  assert.deepEqual(
    due(items, T0 + 100, true).map((i) => i.key),
    ["d", "b", "a"],
  );
  assert.deepEqual(
    due(items, T0 + 20_000).map((i) => i.key),
    ["c", "d", "b", "a"],
  );
});

test("a Retry-After holds even on a fresh chance (page open, back online)", () => {
  const limited = afterUpload(text("l", "l"), classify(429, null, "40"), T0);
  const backoff = afterUpload(text("b", "b"), { kind: "retry", reason: "No connection." }, T0);
  const items = [limited, backoff];
  assert.deepEqual(
    due(items, T0 + 100, true).map((i) => i.key),
    ["b"],
  );
  assert.deepEqual(
    heldBack(items, T0 + 100).map((i) => i.key),
    ["l"],
  );
  assert.equal(isHeldBack(limited, T0 + 39_999), true);
  assert.deepEqual(
    due(items, T0 + 40_000).map((i) => i.key),
    ["l", "b"],
  );
  assert.deepEqual(heldBack(items, T0 + 40_000), []);
});

test("keepalive only for bodies under the 64 KiB in-flight limit", () => {
  assert.equal(canKeepalive(text("nasi lemak five ringgit")), true);
  assert.equal(canKeepalive(voice(32_000)), true); // ~1 s of 16 kHz 16-bit mono
  assert.equal(canKeepalive(voice(KEEPALIVE_MAX_BYTES)), false);
  assert.equal(canKeepalive(voice(160_000)), false); // 5 s
});

test("items expire after two weeks (a week's quota can hold one back for a week)", () => {
  assert.equal(expired(text("x"), T0 + MAX_AGE_MS), false);
  assert.equal(expired(text("x"), T0 + MAX_AGE_MS + 1), true);
});

test("polling is quick at first and eases off; only processing keeps it going", () => {
  assert.deepEqual(
    [0, 9_999, 10_000, 29_999, 30_000, 119_999, 120_000, 3_600_000].map((ms) => pollDelay(ms)),
    [700, 700, 1_500, 1_500, 3_000, 3_000, 10_000, 10_000],
  );
  // A capture just recorded (its card follows its steps): faster for the first seconds only.
  assert.deepEqual(
    [0, 5_999, 6_000, 10_000].map((ms) => pollDelay(ms, true)),
    [450, 450, 700, 1_500],
  );
  assert.equal(isFinal("processing"), false);
  for (const s of ["saved", "failed", "needs_confirmation", "confirmed", "discarded"]) assert.equal(isFinal(s), true);
});

test("an entry is its owner's: sent only as them, refused under another account", () => {
  const mine = { ...text("lunch nine fifty"), owner: "user-a" };
  assert.ok(ownedBy(mine, "user-a"));
  assert.ok(!ownedBy(mine, "user-b"));
  assert.ok(ownedBy(text("stored before owners"), "user-b")); // no owner recorded: as before
  // The server's check on OWNER_HEADER: a different signed-in user is refused; no header is the old behaviour.
  assert.ok(foreignOwner("user-a", "user-b"));
  assert.ok(!foreignOwner("user-a", "user-a"));
  assert.ok(!foreignOwner(null, "user-b"));
  assert.ok(!foreignOwner("", "user-b"));
  // A refusal (403) keeps the entry pending for its owner's next sign-in.
  assert.equal(afterUpload(mine, classify(403, { error: "other account" }), T0).state, "pending");
});
