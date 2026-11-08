import { NextResponse } from "next/server";
import { guardApi } from "@/lib/access";
import { getCollectionContext, tableRowsPage } from "@/lib/apps";
import { parseDataQuery } from "@/lib/data-query";
import { currentTenantId } from "@/lib/db/tenant";
import { failureCode } from "@/lib/ingest/capture-log";

/**
 * GET ?cursor=<opaque>&q=<words>&order=added -> { rows, nextCursor, matched? }. The next page of a collection's "My data"
 * table (every field, newest first, or in its `data.sort`). `q` looks through every row, in the words Data shows.
 * `order=added` reads newest added first instead: Home's Recently added, each list's first page.
 *
 * The web's Data page adds, in the format src/lib/data-query.ts describes: `f=<field>:<value>` (repeatable, the page
 * filters), `period=this_month|last_30_days|this_year` on the table's own date, and `sort=<field>:<asc|desc>`. Each is
 * checked against the table's fields and dropped when it doesn't resolve. A first page narrowed by `q`, `f` or `period`
 * says how many rows match in `matched`.
 */
export async function GET(req: Request, ctx: RouteContext<"/api/collections/[id]/rows">) {
  const denied = await guardApi();
  if (denied) return denied;
  const { id } = await ctx.params;
  const tenantId = await currentTenantId();
  try {
    const col = await getCollectionContext(tenantId, id);
    if (!col) return NextResponse.json({ error: "Table not found" }, { status: 404 });
    const params = new URL(req.url).searchParams;
    const order = params.get("order") === "added" ? "added" : undefined;
    const narrow = parseDataQuery({ f: params.getAll("f"), period: params.get("period"), sort: params.get("sort") }, col);
    return NextResponse.json(await tableRowsPage(tenantId, col, params.get("cursor"), params.get("q"), order, narrow));
  } catch (e) {
    // Never the raw error: a database error carries the SQL and the caller's tenant id.
    console.error(`[collections/rows] could not load a page of ${id}: ${failureCode(e)}`);
    return NextResponse.json({ error: "Could not load more. Try again." }, { status: 500 });
  }
}
