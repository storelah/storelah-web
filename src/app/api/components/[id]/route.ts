import { NextResponse } from "next/server";
import { guardApi } from "@/lib/access";
import { removeComponent } from "@/lib/apps";
import { currentTenantId } from "@/lib/db/tenant";
import { LAYOUT_FIXED_REASON } from "@/lib/templates/spec";

/** DELETE -> removes one component from its app's page (any type). Its table and entries are kept. 400 when the app's layout is its template's. */
export async function DELETE(_req: Request, ctx: RouteContext<"/api/components/[id]">) {
  const denied = await guardApi();
  if (denied) return denied;
  const { id } = await ctx.params;
  const removed = await removeComponent(await currentTenantId(), id);
  if (removed === "fixed") return NextResponse.json({ error: LAYOUT_FIXED_REASON }, { status: 400 });
  if (!removed) return NextResponse.json({ error: "Component not found" }, { status: 404 });
  return NextResponse.json({ ok: true });
}
