import { NextResponse } from "next/server";
import type { ResponseOf } from "@storelah/shared/api/contracts";
import { guardApi, requireAccess } from "@/lib/access";
import { getConversation, isConversationId } from "@/lib/conversations";
import { currentTenantId } from "@/lib/db/tenant";

const NO_STORE = { "cache-control": "no-store" };

/** GET -> {id, title, templateSlug, messages}: one of the signed-in user's conversations; 404 for anyone else's. */
export async function GET(_req: Request, ctx: RouteContext<"/api/conversations/[id]">) {
  const denied = await guardApi();
  if (denied) return denied;
  const { id } = await ctx.params;
  const notFound = () => NextResponse.json({ error: "Conversation not found" }, { status: 404, headers: NO_STORE });
  if (!isConversationId(id)) return notFound();
  // The user comes from the session, never from the request.
  const [{ userId }, tenantId] = await Promise.all([requireAccess(), currentTenantId()]);
  const found = await getConversation(tenantId, userId, id);
  if (!found) return notFound();
  // Spread so each message reads as the plain JSON object the contract describes (UIMessage is an interface).
  const body = { ...found, messages: found.messages.map((m) => ({ ...m })) };
  return NextResponse.json(body satisfies ResponseOf<"conversation">, { headers: NO_STORE });
}
