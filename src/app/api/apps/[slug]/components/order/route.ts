import { NextResponse } from "next/server";
import { guardApi } from "@/lib/access";
import { reorderComponents } from "@/lib/apps";
import { currentTenantId } from "@/lib/db/tenant";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** PUT { ids: string[] } -> { ok } — the app's components in the order the person dragged them into (SortableBento). */
export async function PUT(req: Request, ctx: RouteContext<"/api/apps/[slug]/components/order">) {
  const denied = await guardApi();
  if (denied) return denied;
  const { slug } = await ctx.params;
  const { ids } = (await req.json().catch(() => ({}))) as { ids?: unknown };
  if (!Array.isArray(ids) || ids.length === 0 || ids.length > 200 || !ids.every((id) => typeof id === "string" && UUID.test(id))) {
    return NextResponse.json({ error: "ids must be a list of component ids" }, { status: 400 });
  }
  const ok = await reorderComponents(await currentTenantId(), slug, ids as string[]);
  return ok ? NextResponse.json({ ok: true }) : NextResponse.json({ error: "Not found" }, { status: 404 });
}
