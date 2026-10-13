/**
 * The one-voice-session-per-user rule of POST /api/livekit/token, as plain functions (tested in
 * agent/tests/voice-session.test.ts).
 *
 * The token route creates each room itself, with the agent dispatched into it, before it hands out the token. So an
 * issued token always has a room, and a token nobody has used yet still counts: a room is open while the user is in it,
 * or while it is younger than the token lifetime (its token may still be joined). Rooms are never deleted here: the
 * agent deletes its room when the person leaves on purpose (deleteRoomOnClose, agent/main.ts) or when its own limits
 * end the session, and a person who dropped off the network keeps the room for a reconnect.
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

/** When LiveKit created the room, in ms: creationTimeMs when the server sends it, else creationTime (seconds). */
export const createdAtMs = (room: { creationTime: bigint; creationTimeMs: bigint }) =>
  room.creationTimeMs > BigInt(0) ? Number(room.creationTimeMs) : Number(room.creationTime) * 1000;

/** True while the room was created less than the token lifetime ago, so its token may still be joined. */
export const withinTokenLifetime = (createdMs: number, nowMs: number, ttlSeconds: number) => nowMs - createdMs < ttlSeconds * 1000;
