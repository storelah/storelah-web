import { NextResponse } from "next/server";
import { guardApi, requireAccess } from "@/lib/access";
import { currentTenantId } from "@/lib/db/tenant";
import { listConnections, recentActivity } from "@/lib/mcp/connections";

/** GET -> { connections, activity }: the person's connected AI apps and their last tool calls (src/lib/mcp/connections.ts). */
export async function GET() {
  const denied = await guardApi();
  if (denied) return denied;
  const [{ userId }, tenantId] = await Promise.all([requireAccess(), currentTenantId()]);
  const [connections, activity] = await Promise.all([listConnections(userId, tenantId), recentActivity(userId, tenantId)]);
  return NextResponse.json({ connections, activity });
}
