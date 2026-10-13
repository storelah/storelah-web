import { createHash, randomBytes } from "node:crypto";
import { NextResponse } from "next/server";
import { AccessToken, RoomAgentDispatch, RoomConfiguration, RoomServiceClient } from "livekit-server-sdk";
import type { DispatchMetadata } from "../../../../../agent/contracts";
import { guardApi, requireAccess } from "@/lib/access";
import { currentTenantId } from "@/lib/db/tenant";
import { env } from "@/lib/env";
import { rateLimit } from "@/lib/rate-limit";
import { livekitEnv } from "../livekit-env";

export type VoiceTokenResponse = { url: string; token: string; room: string };
/** Optional body: `captureId`, a held capture (needs_confirmation) the session opens on to settle where it goes. */
export type VoiceTokenRequest = { captureId?: string };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const SESSION_OPEN = "A voice session is already open in another tab or on another device. Close it, then try again.";

/** Every room of one user starts with this: a hash of the user id, so it names the user without showing the id. */
const roomPrefix = (userId: string) => `voice-${createHash("sha256").update(`storelah:voice-room:${userId}`).digest("hex").slice(0, 16)}-`;

/**
 * One voice session per user: true when one of the user's rooms still has the user in it. Rooms of theirs the user
 * has left (only the agent, or nobody, remains) are deleted on the way, which ends their agent job at once instead of
 * when the room times out. LiveKit unreachable: logged and treated as no session (the rate limit still applies).
 */
async function hasOpenSession(lk: ReturnType<typeof livekitEnv>, userId: string): Promise<boolean> {
  try {
    const rooms = new RoomServiceClient(lk.serverUrl, lk.apiKey, lk.apiSecret);
    const prefix = roomPrefix(userId);
    // ListRooms filters only by exact room names (no prefix or participant filter in the LiveKit API), and a user's
    // room names carry a random suffix, so the open rooms are listed and narrowed to this user's here.
    const mine = (await rooms.listRooms()).filter((r) => r.name.startsWith(prefix));
    let open = false;
    for (const room of mine) {
      const people = await rooms.listParticipants(room.name);
      if (people.some((p) => p.identity === userId)) open = true;
      else await rooms.deleteRoom(room.name).catch((e) => console.warn(`[voice] could not close room ${room.name}`, e));
    }
    return open;
  } catch (e) {
    console.error("[voice] could not list the user's rooms", e);
    return false;
  }
}

/**
 * POST -> { url, token, room }: a fresh LiveKit room for one voice session of the signed-in user, with the ingest
 * agent dispatched into it explicitly. The dispatch metadata ({tenantId, userId, captureId?}) is signed into the token,
 * so the agent can trust which workspace it writes to. The capture is read under that tenant (RLS), so another
 * workspace's id finds nothing.
 *
 * Cost guards: per-user rate limits ("voice", src/lib/rate-limit.ts: 429), one open session per user (409 while the
 * user is still in another room), and a short token lifetime (VOICE_TOKEN_TTL, 5 minutes: the time to join, not the
 * session's length). The agent ends a session itself after AGENT_MAX_SESSION_MS or AGENT_IDLE_MS (agent/session/limits.ts).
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
    if (await hasOpenSession(lk, userId)) return NextResponse.json({ error: SESSION_OPEN }, { status: 409, headers: { "cache-control": "no-store" } });
    const room = `${roomPrefix(userId)}${randomBytes(4).toString("hex")}`;
    const asked = ((await req.json().catch(() => ({}))) as VoiceTokenRequest).captureId;
    const captureId = typeof asked === "string" && UUID.test(asked) ? asked : undefined;
    const metadata: DispatchMetadata = { tenantId, userId, ...(captureId ? { captureId } : {}) };

    const at = new AccessToken(lk.apiKey, lk.apiSecret, { identity: userId, name, ttl: env.voiceTokenTtl() });
    at.addGrant({ room, roomJoin: true, canPublish: true, canSubscribe: true, canPublishData: true });
    at.roomConfig = new RoomConfiguration({
      agents: [new RoomAgentDispatch({ agentName: lk.agentName, metadata: JSON.stringify(metadata) })],
    });

    const body: VoiceTokenResponse = { url: lk.publicUrl, token: await at.toJwt(), room };
    return NextResponse.json(body, { headers: { "cache-control": "no-store" } });
  } catch (e) {
    // Never the raw error: it can name configuration (missing variables) or LiveKit internals.
    console.error("[voice] could not start a session", e);
    return NextResponse.json({ error: "Could not start a voice session. Try again." }, { status: 500 });
  }
}
