import { NextResponse } from "next/server";
import { guardApi } from "@/lib/access";
import { removeComponent } from "@/lib/apps";
import { currentTenantId } from "@/lib/db/tenant";

/** DELETE -> removes one component from its app's page (any type). Its table and entries are kept. */
export async function DELETE(_req: Request, ctx: RouteContext<"/api/components/[id]">) {
  const denied = await guardApi();
  if (denied) return denied;
  const { id } = await ctx.params;
  const removed = await removeComponent(await currentTenantId(), id);
  if (!removed) return NextResponse.json({ error: "Component not found" }, { status: 404 });
  return NextResponse.json({ ok: true });
}
