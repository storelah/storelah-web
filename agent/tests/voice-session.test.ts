/**
 * The one-voice-session-per-user rule's pieces (src/app/api/livekit/voice-session.ts): token lifetimes read as
 * seconds, and room names that group one user's rooms without showing the user id.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { durationSeconds, roomPrefix } from "@/app/api/livekit/voice-session";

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

test("room names of one user share a prefix that does not show the user id", () => {
  const a = roomPrefix("user-123");
  assert.equal(a, roomPrefix("user-123"));
  assert.notEqual(a, roomPrefix("user-456"));
  assert.ok(!a.includes("user-123"));
  assert.match(a, /^voice-[0-9a-f]{16}-$/);
});
