import { NextResponse, type NextRequest } from "next/server";
import type { ResponseOf } from "@storelah/shared/api/contracts";
import { guardApi } from "@/lib/access";
import { componentData } from "@/lib/component-data";
import { currentTenantId } from "@/lib/db/tenant";
import { PAGE_FILTER_PARAM } from "@/lib/page-filters";

const NO_STORE = { "cache-control": "no-store" };
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * GET ?f=… -> {type, version, data, today, filters}: one component's data (any type; a form's is null), narrowed by the
 * page filters. 400 {error} when it cannot be drawn or loaded (the web's error card text); 404 when it is not this tenant's.
 * `?page=<key>` is one page of a `blocks` card's pager; 404 for a key outside its window.
 */
export async function GET(req: NextRequest, ctx: RouteContext<"/api/components/[id]/data">) {
  const denied = await guardApi();
  if (denied) return denied;
  const { id } = await ctx.params;
  if (!UUID.test(id)) return NextResponse.json({ error: "Component not found" }, { status: 404, headers: NO_STORE });
  const tenantId = await currentTenantId();
  const out = await componentData(tenantId, id, req.nextUrl.searchParams.getAll(PAGE_FILTER_PARAM), { page: req.nextUrl.searchParams.get("page") });
  if (!out.ok) return NextResponse.json({ error: out.error }, { status: out.status, headers: NO_STORE });
  return NextResponse.json(out.body satisfies ResponseOf<"componentData">, { headers: NO_STORE });
}
