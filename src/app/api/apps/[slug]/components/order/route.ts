import { NextResponse } from "next/server";
import { guardApi } from "@/lib/access";
import { reorderComponents } from "@/lib/apps";
import { currentTenantId } from "@/lib/db/tenant";
import { orderIds } from "@/lib/route-checks";
import { LAYOUT_FIXED_REASON } from "@/lib/templates/spec";

/** PUT { ids: string[] } -> { ok } — the app's components in the order the person dragged them into (SortableBento). 400 when the app's layout is its template's. */
export async function PUT(req: Request, ctx: RouteContext<"/api/apps/[slug]/components/order">) {
  const denied = await guardApi();
  if (denied) return denied;
  const { slug } = await ctx.params;
  const ids = orderIds(await req.json().catch(() => ({})));
  if (!ids) return NextResponse.json({ error: "ids must be a list of component ids" }, { status: 400 });
  const ok = await reorderComponents(await currentTenantId(), slug, ids);
  if (ok === "fixed") return NextResponse.json({ error: LAYOUT_FIXED_REASON }, { status: 400 });
  return ok ? NextResponse.json({ ok: true }) : NextResponse.json({ error: "Not found" }, { status: 404 });
}
