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
import { livekitConfigured, livekitEnv } from "../livekit-env";
import { DEFAULT_TTL_SECONDS, durationSeconds, livekitUnreachable, roomPrefix } from "../voice-session";
import { jsonObject } from "@/lib/route-checks";

export type VoiceTokenResponse = { url: string; token: string; room: string };
/** Optional body: `captureId`, a held capture (needs_confirmation) the session opens on to settle where it goes. */
export type VoiceTokenRequest = { captureId?: string };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const SESSION_OPEN = "A voice session is already open in another tab or on another device. Close it, then try again.";

const SERVER_UNREACHABLE = "The voice server is not reachable right now. Try again in a moment.";

/** Seconds a room with nobody left in it stays open, so a person who dropped off can rejoin. */
const DEPARTURE_TIMEOUT_SECONDS = 20;

/** Longest one LiveKit API call may take here (the SDK's default is 10 s), while the request holds a pooled connection. */
const LIVEKIT_REQUEST_TIMEOUT_S = 5;

/** VOICE_TOKEN_TTL in seconds; an unreadable value falls back to 5 minutes (logged). */
function tokenTtlSeconds(): number {
  const raw = env.voiceTokenTtl();
  const seconds = durationSeconds(raw);
  if (seconds === null) console.warn(`[voice] VOICE_TOKEN_TTL is not a duration like 5m or 300s; using ${DEFAULT_TTL_SECONDS}s`);
  return seconds ?? DEFAULT_TTL_SECONDS;
}

/**
 * One voice session per user (./voice-session.ts): true when the user is in one of their rooms. Otherwise every room of
 * theirs is deleted, since the session starting now supersedes it: a room whose token was never used (the connect
 * failed, the page went away) neither blocks the person nor keeps its agent running, and a later join with that old
 * token makes an empty room with no agent. A LiveKit error while listing is logged and treated as no session (the rate
 * limit still applies, and creating the room fails the request); a server that cannot be reached at all ends the
 * request with a 503 (POST).
 */
async function sessionOpen(rooms: RoomServiceClient, userId: string): Promise<boolean> {
  let mine: string[];
  try {
    const prefix = roomPrefix(userId);
    // ListRooms filters only by exact room names (no prefix or participant filter in the LiveKit API), and a user's
    // room names carry a random suffix, so the open rooms are listed and narrowed to this user's here.
    mine = (await rooms.listRooms()).filter((r) => r.name.startsWith(prefix)).map((r) => r.name);
    for (const name of mine) {
      const people = await rooms.listParticipants(name);
      if (people.some((p) => p.identity === userId)) return true;
    }
  } catch (e) {
    // Not reachable at all: creating the room fails the same way, so the request ends here (a 503, see POST).
    if (livekitUnreachable(e)) throw e;
    console.error("[voice] could not list the user's rooms", e);
    return false;
  }
  await Promise.all(mine.map((name) => rooms.deleteRoom(name).catch((e: Error) => console.warn(`[voice] superseded room not deleted: ${e.message}`))));
  return false;
}

/**
 * Runs `fn` while holding a per-user Postgres advisory lock (transaction-scoped, so it works behind PgBouncer in
 * transaction mode), so two token requests of one user at the same moment cannot both pass the open-session check.
 * The lock is only tried, never waited for: null when another request of this user holds it (it is starting a session
 * right now), so a burst of requests never queues up pooled connections behind one that is talking to LiveKit. The
 * holder's LiveKit calls are bounded by LIVEKIT_REQUEST_TIMEOUT_S.
 */
async function oneAtATime<T>(userId: string, fn: () => Promise<T>): Promise<T | null> {
  return db.transaction(async (tx) => {
    const { rows } = await tx.execute<{ locked: boolean }>(
      sql`select pg_try_advisory_xact_lock(hashtextextended(${`storelah:voice-token:${userId}`}, 0)) as locked`,
    );
    return rows[0]?.locked ? fn() : null;
  });
}

/**
 * POST -> { url, token, room }: a fresh LiveKit room for one voice session of the signed-in user. The room is created
 * here, with the ingest agent dispatched into it, before the token is returned, and any earlier room of the user's that
 * they are not in is deleted first, so at most one room with an agent exists per user. The dispatch metadata ({tenantId, userId, captureId?}) is set by this
 * server, so the agent can trust which workspace it writes to. The capture is read under that tenant (RLS), so another
 * workspace's id finds nothing. The token carries no room configuration: if its room is gone (the session ended), a
 * join makes an empty room with no agent, which costs nothing.
 *
 * Cost guards: per-user rate limits ("voice", src/lib/rate-limit.ts: 429), one open session per user (409 while the
 * user is in another room, or another request of theirs is starting one), and a short token lifetime (VOICE_TOKEN_TTL,
 * 5 minutes: the time to join, not the session's length). The agent ends a session itself after AGENT_MAX_SESSION_MS or
 * AGENT_IDLE_MS (agent/session/limits.ts), and deletes its room when the person leaves.
 *
 * Same gate as /api/capture: guardApi() refuses visitors (401), users without the pre-release code (403) and, as a
 * POST, any request while an admin simulates an account (read-only, 403).
 */
export async function POST(req: Request) {
  const denied = await guardApi();
  if (denied) return denied;
  // No LiveKit server on this deployment (agent/README.md, Deploying on Railway): say so instead of a retryable 500.
  if (!livekitConfigured()) {
    return NextResponse.json({ error: "Voice conversations are not available yet." }, { status: 503, headers: { "cache-control": "no-store" } });
  }
  try {
    const [{ userId, name }, tenantId] = await Promise.all([requireAccess(), currentTenantId()]);
    const limited = await rateLimit("voice", userId);
    if (limited) return limited;
    const lk = livekitEnv();
    const ttl = tokenTtlSeconds();
    const asked = (((await jsonObject(req)) ?? {}) as VoiceTokenRequest).captureId;
    const captureId = typeof asked === "string" && UUID.test(asked) ? asked : undefined;
    const metadata: DispatchMetadata = { tenantId, userId, ...(captureId ? { captureId } : {}) };
    const room = `${roomPrefix(userId)}${randomBytes(4).toString("hex")}`;

    const rooms = new RoomServiceClient(lk.serverUrl, lk.apiKey, lk.apiSecret, { requestTimeout: LIVEKIT_REQUEST_TIMEOUT_S });
    // false: a session is open; null: another request of this user is starting one right now. Both are a 409.
    const created = await oneAtATime(userId, async () => {
      if (await sessionOpen(rooms, userId)) return false;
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
    // LiveKit down or not answering: the service is unavailable (503, as with no server configured), not this request
    // broken. Both clients show the message and keep Start Talking for another try.
    if (livekitUnreachable(e)) {
      console.warn(`[voice] LiveKit server not reachable: ${e instanceof Error ? e.message : String(e)}`);
      return NextResponse.json({ error: SERVER_UNREACHABLE }, { status: 503, headers: { "cache-control": "no-store" } });
    }
    // Never the raw error: it can name configuration (missing variables) or LiveKit internals.
    console.error("[voice] could not start a session", e);
    return NextResponse.json({ error: "Could not start a voice session. Try again." }, { status: 500 });
  }
}
