import { randomBytes } from "node:crypto";
import { NextResponse } from "next/server";
import { AccessToken, RoomAgentDispatch, RoomConfiguration } from "livekit-server-sdk";
import type { DispatchMetadata } from "../../../../../agent/contracts";
import { guardApi, requireAccess } from "@/lib/access";
import { currentTenantId } from "@/lib/db/tenant";
import { livekitEnv } from "../livekit-env";

export type VoiceTokenResponse = { url: string; token: string; room: string };

/**
 * POST -> { url, token, room }: a fresh LiveKit room for one voice session of the signed-in user, with the ingest
 * agent dispatched into it explicitly. The dispatch metadata ({tenantId, userId}) is signed into the token, so the
 * agent can trust which workspace it writes to.
 *
 * Same gate as /api/capture: guardApi() refuses visitors (401), users without the pre-release code (403) and, as a
 * POST, any request while an admin simulates an account (read-only, 403).
 */
export async function POST() {
  const denied = await guardApi();
  if (denied) return denied;
  try {
    const [{ userId, name }, tenantId] = await Promise.all([requireAccess(), currentTenantId()]);
    const lk = livekitEnv();
    const room = `voice-${userId.replace(/[^a-zA-Z0-9]/g, "").slice(0, 8)}-${randomBytes(4).toString("hex")}`;
    const metadata: DispatchMetadata = { tenantId, userId };

    const at = new AccessToken(lk.apiKey, lk.apiSecret, { identity: userId, name, ttl: "15m" });
    at.addGrant({ room, roomJoin: true, canPublish: true, canSubscribe: true, canPublishData: true });
    at.roomConfig = new RoomConfiguration({
      agents: [new RoomAgentDispatch({ agentName: lk.agentName, metadata: JSON.stringify(metadata) })],
    });

    const body: VoiceTokenResponse = { url: lk.publicUrl, token: await at.toJwt(), room };
    return NextResponse.json(body, { headers: { "cache-control": "no-store" } });
  } catch (e) {
    console.error(e);
    return NextResponse.json({ error: (e as Error).message }, { status: 500 });
  }
}
