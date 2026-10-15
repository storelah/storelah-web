import { NextResponse, type NextRequest } from "next/server";
import type { ResponseOf } from "@storelah/shared/api/contracts";
import { guardApi } from "@/lib/access";
import { overviewData } from "@/lib/component-data";
import { currentTenantId } from "@/lib/db/tenant";
import { PAGE_FILTER_PARAM } from "@/lib/page-filters";

const NO_STORE = { "cache-control": "no-store" };

/**
 * GET ?f=… -> {components: {[id]: {ok, data} | {ok: false, error}}, today, filters}: the data of every Overview card,
 * as the web Renderer loads it, narrowed by the page filters (`?f=`, repeatable); 404 when the app is not this tenant's.
 */
export async function GET(req: NextRequest, ctx: RouteContext<"/api/apps/[slug]/data">) {
  const denied = await guardApi();
  if (denied) return denied;
  const { slug } = await ctx.params;
  const tenantId = await currentTenantId();
  const body = await overviewData(tenantId, slug, req.nextUrl.searchParams.getAll(PAGE_FILTER_PARAM));
  if (!body) return NextResponse.json({ error: "Not found" }, { status: 404, headers: NO_STORE });
  return NextResponse.json(body satisfies ResponseOf<"appData">, { headers: NO_STORE });
}
