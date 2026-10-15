import { NextResponse } from "next/server";
import type { ResponseOf } from "@storelah/shared/api/contracts";
import { guardApi, requireAccess } from "@/lib/access";
import { listConversations } from "@/lib/conversations";
import { currentTenantId } from "@/lib/db/tenant";

/** GET -> {conversations: {id, title, updatedAt}[]}: the signed-in user's latest builder conversations, newest first. */
export async function GET() {
  const denied = await guardApi();
  if (denied) return denied;
  // The user comes from the session, never from the request.
  const [{ userId }, tenantId] = await Promise.all([requireAccess(), currentTenantId()]);
  const rows = await listConversations(tenantId, userId);
  const body = { conversations: rows.map((r) => ({ id: r.id, title: r.title, updatedAt: r.updatedAt.toISOString() })) };
  return NextResponse.json(body satisfies ResponseOf<"conversations">, { headers: { "cache-control": "no-store" } });
}
