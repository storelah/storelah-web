import { NextResponse } from "next/server";
import { guardApi } from "@/lib/access";
import { currentTenantId } from "@/lib/db/tenant";
import { newFieldInput } from "@/lib/route-checks";
import { addField } from "@/lib/schema-edit";
import { failureCode } from "@/lib/ingest/capture-log";

/** POST { label, type, choices?, unit?, currency?, description? } -> { field }. Adds a column: one INSERT, no migration. */
export async function POST(req: Request, ctx: RouteContext<"/api/collections/[id]/fields">) {
  const denied = await guardApi();
  if (denied) return denied;
  const { id } = await ctx.params;
  const tenantId = await currentTenantId();
  const input = newFieldInput(await req.json().catch(() => null));
  if (!input) return NextResponse.json({ ok: false, error: "Give the column a name and a type." }, { status: 400 });
  try {
    const result = await addField(tenantId, id, input);
    return NextResponse.json(result, { status: result.ok ? 200 : 400 });
  } catch (e) {
    // Never the raw error: a database error carries the SQL and the caller's tenant id.
    console.error(`[fields] could not add a column to ${id}: ${failureCode(e)}`);
    return NextResponse.json({ ok: false, error: "Could not add the column. Try again." }, { status: 500 });
  }
}
