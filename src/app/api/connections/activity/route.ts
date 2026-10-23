import { NextResponse } from "next/server";
import { guardApi, requireAccess } from "@/lib/access";
import { currentTenantId } from "@/lib/db/tenant";
import { clearActivity } from "@/lib/mcp/connections";

/** DELETE -> { cleared }: Settings → Connected AIs' "Clear activity" (every mcp_calls row of this person). */
export async function DELETE() {
  const denied = await guardApi();
  if (denied) return denied;
  const [{ userId }, tenantId] = await Promise.all([requireAccess(), currentTenantId()]);
  return NextResponse.json({ cleared: await clearActivity(userId, tenantId) });
}
