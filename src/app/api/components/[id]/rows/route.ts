import { NextResponse } from "next/server";
import { guardApi } from "@/lib/access";
import { getTableContext } from "@/lib/apps";
import { currentTenantId } from "@/lib/db/tenant";
import { tablePage } from "@/lib/records";

/**
 * GET ?cursor=<opaque> -> { rows, nextCursor }. The next page of a table component.
 * Columns and sort come from the stored component config, never from the client.
 */
export async function GET(req: Request, ctx: RouteContext<"/api/components/[id]/rows">) {
  const denied = await guardApi();
  if (denied) return denied;
  const { id } = await ctx.params;
  const tenantId = await currentTenantId();
  try {
    const table = await getTableContext(tenantId, id);
    if (!table) return NextResponse.json({ error: "Table not found" }, { status: 404 });
    return NextResponse.json(await tablePage(tenantId, table.collection, table.config, new URL(req.url).searchParams.get("cursor")));
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 400 });
  }
}
