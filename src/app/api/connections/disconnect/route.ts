import { NextResponse } from "next/server";
import { guardApi, requireAccess } from "@/lib/access";
import { currentTenantId } from "@/lib/db/tenant";
import { disconnect } from "@/lib/mcp/connections";
import { jsonObject } from "@/lib/route-checks";

/**
 * POST { clientId } -> { disconnected }: Settings → Connected AIs' Disconnect. The consent goes and the app's tokens are
 * revoked (src/lib/mcp/connections.ts); its next /mcp call is refused. Refused while simulating, like every write.
 */
export async function POST(req: Request) {
  const denied = await guardApi();
  if (denied) return denied;
  const [{ userId }] = await Promise.all([requireAccess(), currentTenantId()]);
  const { clientId } = ((await jsonObject(req)) ?? {}) as { clientId?: unknown };
  if (typeof clientId !== "string" || clientId.length === 0 || clientId.length > 2048) return NextResponse.json({ error: "clientId is required" }, { status: 400 });
  const disconnected = await disconnect(userId, clientId);
  return disconnected ? NextResponse.json({ disconnected: true }) : NextResponse.json({ error: "That app is not connected." }, { status: 404 });
}
