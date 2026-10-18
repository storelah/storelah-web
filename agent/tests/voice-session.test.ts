/**
 * The one-voice-session-per-user rule's pieces (src/app/api/livekit/voice-session.ts): token lifetimes read as
 * seconds, room names that group one user's rooms without showing the user id, and a LiveKit server that cannot be
 * reached told apart from one that refused the request.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { durationSeconds, livekitUnreachable, roomPrefix } from "@/app/api/livekit/voice-session";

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

test("a LiveKit server that cannot be reached is told apart from other failures", () => {
  const fetchFailed = (cause: unknown) => Object.assign(new TypeError("fetch failed"), { cause });
  const refused = Object.assign(new Error("connect ECONNREFUSED 127.0.0.1:7880"), { code: "ECONNREFUSED" });
  // Node's fetch tries each address (IPv4 and IPv6) and reports them together.
  assert.equal(livekitUnreachable(fetchFailed(Object.assign(new AggregateError([refused, refused]), { code: "ECONNREFUSED" }))), true);
  assert.equal(livekitUnreachable(fetchFailed(new AggregateError([refused]))), true);
  assert.equal(livekitUnreachable(fetchFailed(Object.assign(new Error("getaddrinfo ENOTFOUND livekit"), { code: "ENOTFOUND" }))), true);
  assert.equal(livekitUnreachable(Object.assign(new Error("The operation was aborted due to timeout"), { name: "TimeoutError" })), true);
  // Reached, but it said no (bad key, bad request), or something else broke: a real error, not "unavailable".
  assert.equal(livekitUnreachable(new Error("twirp error unauthenticated: invalid token")), false);
  assert.equal(livekitUnreachable(fetchFailed(new Error("certificate has expired"))), false);
  assert.equal(livekitUnreachable(new TypeError("Cannot read properties of undefined")), false);
  assert.equal(livekitUnreachable("ECONNREFUSED"), false);
});
