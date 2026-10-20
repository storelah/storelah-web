import { NextResponse } from "next/server";
import { guardApi } from "@/lib/access";
import { getTableContext } from "@/lib/apps";
import { currentTenantId } from "@/lib/db/tenant";
import { parsePageFilters, PAGE_FILTER_PARAM } from "@/lib/page-filters";
import { tablePage } from "@/lib/records";
import { failureCode } from "@/lib/ingest/capture-log";

/**
 * GET ?cursor=<opaque>[&f=<page filter>...] -> { rows, nextCursor }. The next page of a table component.
 * Columns and sort come from the stored component config, never from the client. Page filters (src/lib/page-filters.ts)
 * are validated against the table's collection like on the app page.
 */
export async function GET(req: Request, ctx: RouteContext<"/api/components/[id]/rows">) {
  const denied = await guardApi();
  if (denied) return denied;
  const { id } = await ctx.params;
  const tenantId = await currentTenantId();
  try {
    const table = await getTableContext(tenantId, id);
    if (!table) return NextResponse.json({ error: "Table not found" }, { status: 404 });
    const params = new URL(req.url).searchParams;
    const filters = parsePageFilters(params.getAll(PAGE_FILTER_PARAM), [table.collection]);
    return NextResponse.json(await tablePage(tenantId, table.collection, table.config, params.get("cursor"), filters));
  } catch (e) {
    // Never the raw error: a database error carries the SQL and the caller's tenant id.
    console.error(`[components/rows] could not load a page of ${id}: ${failureCode(e)}`);
    return NextResponse.json({ error: "Could not load more. Try again." }, { status: 500 });
  }
}
