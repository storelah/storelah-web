import { randomBytes } from "node:crypto";
import { sql } from "drizzle-orm";
import { NextResponse } from "next/server";
import { AccessToken, RoomAgentDispatch, RoomServiceClient } from "livekit-server-sdk";
import type { DispatchMetadata } from "../../../../../agent/contracts";
import { guardApi, requireAccess } from "@/lib/access";
import { db } from "@/lib/db/client";
import { currentTenantId } from "@/lib/db/tenant";
import { env } from "@/lib/env";
import { rateLimit } from "@/lib/rate-limit";
import { livekitEnv } from "../livekit-env";
import { createdAtMs, DEFAULT_TTL_SECONDS, durationSeconds, roomPrefix, withinTokenLifetime } from "../voice-session";

export type VoiceTokenResponse = { url: string; token: string; room: string };
/** Optional body: `captureId`, a held capture (needs_confirmation) the session opens on to settle where it goes. */
export type VoiceTokenRequest = { captureId?: string };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const SESSION_OPEN = "A voice session is already open in another tab or on another device. Close it, then try again.";

/** Seconds a room with nobody left in it stays open, so a person who dropped off can rejoin. */
const DEPARTURE_TIMEOUT_SECONDS = 20;

/** VOICE_TOKEN_TTL in seconds; an unreadable value falls back to 5 minutes (logged). */
function tokenTtlSeconds(): number {
  const raw = env.voiceTokenTtl();
  const seconds = durationSeconds(raw);
  if (seconds === null) console.warn(`[voice] VOICE_TOKEN_TTL is not a duration like 5m or 300s; using ${DEFAULT_TTL_SECONDS}s`);
  return seconds ?? DEFAULT_TTL_SECONDS;
}

/**
 * One voice session per user (./voice-session.ts): true when one of the user's rooms has the user in it, or was created
 * less than a token lifetime ago (its token may still be joined). Rooms are left alone here: a person reconnecting
 * after a network blip is briefly not listed, and their room must survive that. LiveKit unreachable: logged and treated
 * as no session (the rate limit still applies, and creating the room fails the request).
 */
async function hasOpenSession(rooms: RoomServiceClient, userId: string, ttlSeconds: number): Promise<boolean> {
  try {
    const prefix = roomPrefix(userId);
    // ListRooms filters only by exact room names (no prefix or participant filter in the LiveKit API), and a user's
    // room names carry a random suffix, so the open rooms are listed and narrowed to this user's here.
    const mine = (await rooms.listRooms()).filter((r) => r.name.startsWith(prefix));
    const now = Date.now();
    for (const room of mine) {
      if (withinTokenLifetime(createdAtMs(room), now, ttlSeconds)) return true;
      const people = await rooms.listParticipants(room.name);
      if (people.some((p) => p.identity === userId)) return true;
    }
    return false;
  } catch (e) {
    console.error("[voice] could not list the user's rooms", e);
    return false;
  }
}

/**
 * Runs `fn` while holding a per-user Postgres advisory lock (transaction-scoped, so it works behind PgBouncer in
 * transaction mode), so two token requests of one user at the same moment cannot both pass the open-session check.
 */
async function oneAtATime<T>(userId: string, fn: () => Promise<T>): Promise<T> {
  return db.transaction(async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${`storelah:voice-token:${userId}`}, 0))`);
    return fn();
  });
}

/**
 * POST -> { url, token, room }: a fresh LiveKit room for one voice session of the signed-in user. The room is created
 * here, with the ingest agent dispatched into it, before the token is returned, so an issued token always has a room
 * that the one-session check sees, used or not. The dispatch metadata ({tenantId, userId, captureId?}) is set by this
 * server, so the agent can trust which workspace it writes to. The capture is read under that tenant (RLS), so another
 * workspace's id finds nothing. The token carries no room configuration: if its room is gone (the session ended), a
 * join makes an empty room with no agent, which costs nothing.
 *
 * Cost guards: per-user rate limits ("voice", src/lib/rate-limit.ts: 429), one open session per user (409 while the
 * user is in another room or another token is still unexpired), and a short token lifetime (VOICE_TOKEN_TTL, 5
 * minutes: the time to join, not the session's length). The agent ends a session itself after AGENT_MAX_SESSION_MS or
 * AGENT_IDLE_MS (agent/session/limits.ts), and deletes its room when the person leaves.
 *
 * Same gate as /api/capture: guardApi() refuses visitors (401), users without the pre-release code (403) and, as a
 * POST, any request while an admin simulates an account (read-only, 403).
 */
export async function POST(req: Request) {
  const denied = await guardApi();
  if (denied) return denied;
  try {
    const [{ userId, name }, tenantId] = await Promise.all([requireAccess(), currentTenantId()]);
    const limited = await rateLimit("voice", userId);
    if (limited) return limited;
    const lk = livekitEnv();
    const ttl = tokenTtlSeconds();
    const asked = ((await req.json().catch(() => ({}))) as VoiceTokenRequest).captureId;
    const captureId = typeof asked === "string" && UUID.test(asked) ? asked : undefined;
    const metadata: DispatchMetadata = { tenantId, userId, ...(captureId ? { captureId } : {}) };
    const room = `${roomPrefix(userId)}${randomBytes(4).toString("hex")}`;

    const rooms = new RoomServiceClient(lk.serverUrl, lk.apiKey, lk.apiSecret);
    const created = await oneAtATime(userId, async () => {
      if (await hasOpenSession(rooms, userId, ttl)) return false;
      await rooms.createRoom({
        name: room,
        // Kept until the token has expired even if nobody joins (the agent's idle limit usually closes it sooner).
        emptyTimeout: ttl + 30,
        departureTimeout: DEPARTURE_TIMEOUT_SECONDS,
        agents: [new RoomAgentDispatch({ agentName: lk.agentName, metadata: JSON.stringify(metadata) })],
      });
      return true;
    });
    if (!created) return NextResponse.json({ error: SESSION_OPEN }, { status: 409, headers: { "cache-control": "no-store" } });

    const at = new AccessToken(lk.apiKey, lk.apiSecret, { identity: userId, name, ttl });
    at.addGrant({ room, roomJoin: true, canPublish: true, canSubscribe: true, canPublishData: true });

    const body: VoiceTokenResponse = { url: lk.publicUrl, token: await at.toJwt(), room };
    return NextResponse.json(body, { headers: { "cache-control": "no-store" } });
  } catch (e) {
    // Never the raw error: it can name configuration (missing variables) or LiveKit internals.
    console.error("[voice] could not start a session", e);
    return NextResponse.json({ error: "Could not start a voice session. Try again." }, { status: 500 });
  }
}
