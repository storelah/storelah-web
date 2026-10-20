import { NextResponse } from "next/server";
import { guardApi } from "@/lib/access";
import { fullTableConfig, getCollectionContext } from "@/lib/apps";
import { currentTenantId } from "@/lib/db/tenant";
import { tablePage } from "@/lib/records";
import { failureCode } from "@/lib/ingest/capture-log";

/** GET ?cursor=<opaque> -> { rows, nextCursor }. The next page of a collection's "My data" table (every field, newest first). */
export async function GET(req: Request, ctx: RouteContext<"/api/collections/[id]/rows">) {
  const denied = await guardApi();
  if (denied) return denied;
  const { id } = await ctx.params;
  const tenantId = await currentTenantId();
  try {
    const col = await getCollectionContext(tenantId, id);
    if (!col) return NextResponse.json({ error: "Table not found" }, { status: 404 });
    return NextResponse.json(await tablePage(tenantId, col, fullTableConfig(col), new URL(req.url).searchParams.get("cursor")));
  } catch (e) {
    // Never the raw error: a database error carries the SQL and the caller's tenant id.
    console.error(`[collections/rows] could not load a page of ${id}: ${failureCode(e)}`);
    return NextResponse.json({ error: "Could not load more. Try again." }, { status: 500 });
  }
}
