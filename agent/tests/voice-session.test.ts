/**
 * The one-voice-session-per-user rule's pieces (src/app/api/livekit/voice-session.ts): token lifetimes read as
 * seconds, room ages from LiveKit's creation times, and an unused token's room counting as open for its lifetime.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { createdAtMs, durationSeconds, roomPrefix, withinTokenLifetime } from "@/app/api/livekit/voice-session";

test("token lifetimes are read as seconds", () => {
  assert.equal(durationSeconds("5m"), 300);
  assert.equal(durationSeconds("300"), 300);
  assert.equal(durationSeconds("90s"), 90);
  assert.equal(durationSeconds("1h"), 3600);
  assert.equal(durationSeconds(" 2M "), 120);
  assert.equal(durationSeconds("1d"), 86400);
  assert.equal(durationSeconds("0m"), null);
  assert.equal(durationSeconds(""), null);
  assert.equal(durationSeconds("5 minutes"), null);
  assert.equal(durationSeconds("-5m"), null);
});

test("room age uses creationTimeMs when the server sends it", () => {
  assert.equal(createdAtMs({ creationTime: BigInt(1_700_000_000), creationTimeMs: BigInt(1_700_000_000_123) }), 1_700_000_000_123);
  assert.equal(createdAtMs({ creationTime: BigInt(1_700_000_000), creationTimeMs: BigInt(0) }), 1_700_000_000_000);
});

test("a room counts as an outstanding token only within the token lifetime", () => {
  const created = 1_000_000;
  assert.equal(withinTokenLifetime(created, created, 300), true);
  assert.equal(withinTokenLifetime(created, created + 299_999, 300), true);
  assert.equal(withinTokenLifetime(created, created + 300_000, 300), false);
});

test("room names of one user share a prefix that does not show the user id", () => {
  const a = roomPrefix("user-123");
  assert.equal(a, roomPrefix("user-123"));
  assert.notEqual(a, roomPrefix("user-456"));
  assert.ok(!a.includes("user-123"));
  assert.match(a, /^voice-[0-9a-f]{16}-$/);
});
