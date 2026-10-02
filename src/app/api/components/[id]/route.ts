import { NextResponse } from "next/server";
import { guardApi } from "@/lib/access";
import { removeView } from "@/lib/apps";
import { currentTenantId } from "@/lib/db/tenant";

/** DELETE -> removes a designed view (a "custom" or "code" component). Built-in components are changed from the Structure tab instead. */
export async function DELETE(_req: Request, ctx: RouteContext<"/api/components/[id]">) {
  const denied = await guardApi();
  if (denied) return denied;
  const { id } = await ctx.params;
  const removed = await removeView(await currentTenantId(), id);
  if (!removed) return NextResponse.json({ error: "View not found" }, { status: 404 });
  return NextResponse.json({ ok: true });
}
