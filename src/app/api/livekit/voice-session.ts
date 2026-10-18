/**
 * The one-voice-session-per-user rule of POST /api/livekit/token, as plain functions (tested in
 * agent/tests/voice-session.test.ts).
 *
 * The token route creates each room itself, with the agent dispatched into it, before it hands out the token. A
 * session is open while the user is in one of their rooms (named with roomPrefix); a new token is refused then. Any
 * other room of theirs (a token never used, a session they dropped out of) is deleted when a new one is issued, so it
 * neither blocks them nor keeps an agent running. The agent also deletes its room when the person leaves on purpose
 * (deleteRoomOnClose, agent/main.ts) or when its own limits end the session. A LiveKit server that cannot be reached
 * makes the route answer 503 (livekitUnreachable), as a deployment with none configured does.
 */
import { createHash } from "node:crypto";

/** Every room of one user starts with this: a hash of the user id, so it names the user without showing the id. */
export const roomPrefix = (userId: string) => `voice-${createHash("sha256").update(`storelah:voice-room:${userId}`).digest("hex").slice(0, 16)}-`;

/** The default token lifetime, 5 minutes, used when VOICE_TOKEN_TTL cannot be read. */
export const DEFAULT_TTL_SECONDS = 300;

const UNIT_SECONDS: Record<string, number> = { "": 1, s: 1, m: 60, h: 3600, d: 86400 };

/** "300", "300s", "5m", "1h" or "1d" as whole seconds; null for anything else (empty, zero, another unit). */
export function durationSeconds(value: string): number | null {
  const m = /^\s*(\d+)\s*([smhd]?)\s*$/i.exec(value);
  if (!m) return null;
  const seconds = Number(m[1]) * UNIT_SECONDS[m[2].toLowerCase()];
  return seconds > 0 ? seconds : null;
}

/** Codes of a LiveKit server that could not be reached (down, not resolvable, or not answering in time). */
const UNREACHABLE_CODES = new Set(["ECONNREFUSED", "ECONNRESET", "ENOTFOUND", "EAI_AGAIN", "EHOSTUNREACH", "ETIMEDOUT", "UND_ERR_CONNECT_TIMEOUT"]);

/**
 * True when a LiveKit API call failed because the server could not be reached, not because it refused the request:
 * fetch's "fetch failed" TypeError with a network code in its cause (one AggregateError per address tried), or the
 * request timeout's abort.
 */
export function livekitUnreachable(e: unknown): boolean {
  if (e instanceof Error && (e.name === "TimeoutError" || e.name === "AbortError")) return true;
  if (!(e instanceof TypeError)) return false;
  const cause = (e as { cause?: { code?: unknown; errors?: { code?: unknown }[] } }).cause;
  const codes = [cause?.code, ...(cause?.errors ?? []).map((x) => x?.code)];
  return codes.some((c) => typeof c === "string" && UNREACHABLE_CODES.has(c));
}
