/**
 * The "Simulate account" token: what an admin's browser carries while viewing the app as another user (read-only).
 *
 * Pure node:crypto with no Next.js imports, so the proxy, the server and scratch scripts can all verify it the same
 * way. The token is `<payload>.<signature>`, both base64url; the payload is JSON:
 *   v   format version
 *   a   the admin's user id
 *   u   the simulated (target) user's id
 *   s   SHA-256 of the admin's CURRENT Better Auth session id: the token is useless without that same session, so a
 *       copied cookie, a sign-out or a new sign-in kills it
 *   iat issued at, exp expires at (ms since epoch); the expiry is checked here, on the server, never trusted to the
 *       cookie's own Max-Age
 * The signature is HMAC-SHA256 under a key derived from BETTER_AUTH_SECRET with a purpose label, so a value signed
 * for anything else in the app can never pass as a simulation token, and vice versa.
 */
import { createHash, createHmac, timingSafeEqual } from "node:crypto";

/** Cookie name. Not prefixed "__Host-" because dev runs on plain http, where browsers refuse that prefix. */
export const SIMULATE_COOKIE = "storelah.simulate";
/** How long a simulation lasts before the admin has to start it again. */
export const SIMULATE_TTL_MS = 30 * 60 * 1000;

export type SimulationClaims = { adminId: string; targetId: string; sessionHash: string; issuedAt: number; expiresAt: number };
export type VerifyResult = { ok: true; claims: SimulationClaims } | { ok: false; reason: "malformed" | "signature" | "expired" };

const b64 = (buf: Buffer) => buf.toString("base64url");

function key(secret: string) {
  return createHmac("sha256", secret).update("storelah:simulate-account:v1").digest();
}

function sign(payload: string, secret: string) {
  return createHmac("sha256", key(secret)).update(payload).digest();
}

/** Hash of a session id, so the raw id never sits in a cookie. */
export function hashSessionId(sessionId: string) {
  return b64(createHash("sha256").update(sessionId).digest());
}

export function createSimulationToken(
  input: { adminId: string; targetId: string; sessionId: string; now?: number; ttlMs?: number },
  secret: string,
): { token: string; expiresAt: number } {
  const issuedAt = input.now ?? Date.now();
  const expiresAt = issuedAt + (input.ttlMs ?? SIMULATE_TTL_MS);
  const payload = b64(Buffer.from(JSON.stringify({ v: 1, a: input.adminId, u: input.targetId, s: hashSessionId(input.sessionId), iat: issuedAt, exp: expiresAt })));
  return { token: `${payload}.${b64(sign(payload, secret))}`, expiresAt };
}

/**
 * Checks shape, signature (constant time) and expiry. It does NOT check the session binding or the admin's role:
 * those need the current session and the database, so src/lib/admin/simulation.ts does them on every request.
 */
export function verifySimulationToken(token: string | undefined | null, secret: string, now = Date.now()): VerifyResult {
  if (!token || token.length > 2048) return { ok: false, reason: "malformed" };
  const parts = token.split(".");
  if (parts.length !== 2 || !parts[0] || !parts[1]) return { ok: false, reason: "malformed" };
  const [payload, sig] = parts;
  const expected = sign(payload, secret);
  const given = Buffer.from(sig, "base64url");
  if (given.length !== expected.length || !timingSafeEqual(given, expected)) return { ok: false, reason: "signature" };
  let raw: unknown;
  try {
    raw = JSON.parse(Buffer.from(payload, "base64url").toString("utf8"));
  } catch {
    return { ok: false, reason: "malformed" };
  }
  const c = raw as { v?: unknown; a?: unknown; u?: unknown; s?: unknown; iat?: unknown; exp?: unknown };
  if (c.v !== 1 || typeof c.a !== "string" || typeof c.u !== "string" || typeof c.s !== "string" || typeof c.iat !== "number" || typeof c.exp !== "number") {
    return { ok: false, reason: "malformed" };
  }
  // An expiry further out than one TTL can only come from a forged or buggy token; refuse it too.
  if (now >= c.exp || c.exp - c.iat > SIMULATE_TTL_MS || c.iat > now + 60_000) return { ok: false, reason: "expired" };
  return { ok: true, claims: { adminId: c.a, targetId: c.u, sessionHash: c.s, issuedAt: c.iat, expiresAt: c.exp } };
}

/** True when the token was issued for this session. Constant time, as both sides are fixed-length hashes. */
export function sessionMatches(claims: SimulationClaims, sessionId: string) {
  const a = Buffer.from(claims.sessionHash);
  const b = Buffer.from(hashSessionId(sessionId));
  return a.length === b.length && timingSafeEqual(a, b);
}

/**
 * Request header the proxy stamps with the real HTTP method on every request it sees (overwriting anything the
 * browser sent), because a route handler's guardApi() cannot see the method through next/headers.
 */
export const METHOD_HEADER = "x-storelah-method";
/** Methods that only read. Everything else is refused while simulating. */
export const SAFE_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);
