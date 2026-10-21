import { NextResponse } from "next/server";
import { guardApi } from "@/lib/access";
import { currentTenantId } from "@/lib/db/tenant";
import { fieldContextInput, jsonObject } from "@/lib/route-checks";
import { removeField, updateFieldContext } from "@/lib/schema-edit";
import { failureCode } from "@/lib/ingest/capture-log";

/** DELETE -> { key, removedComponents, clearedRecords }. Removes the column, its values, and the components that needed it. */
export async function DELETE(_req: Request, ctx: RouteContext<"/api/collections/[id]/fields/[fieldId]">) {
  const denied = await guardApi();
  if (denied) return denied;
  const { id, fieldId } = await ctx.params;
  const tenantId = await currentTenantId();
  try {
    const result = await removeField(tenantId, id, fieldId);
    return NextResponse.json(result, { status: result.ok ? 200 : 400 });
  } catch (e) {
    // Never the raw error: a database error carries the SQL and the caller's tenant id.
    console.error(`[fields] could not remove ${fieldId} from ${id}: ${failureCode(e)}`);
    return NextResponse.json({ ok: false, error: "Could not remove the column. Try again." }, { status: 500 });
  }
}

/**
 * PATCH { description } -> { field }. Sets the column's context, the line the capture's extraction reads to fill it.
 * Only the context: a column's key, name and type never change. Blank asks for one to be written from the table.
 */
export async function PATCH(req: Request, ctx: RouteContext<"/api/collections/[id]/fields/[fieldId]">) {
  const denied = await guardApi();
  if (denied) return denied;
  const { id, fieldId } = await ctx.params;
  const tenantId = await currentTenantId();
  const input = fieldContextInput(await jsonObject(req));
  if (!input.ok) return NextResponse.json({ ok: false, error: input.error }, { status: 400 });
  try {
    const result = await updateFieldContext(tenantId, id, fieldId, input.description);
    return NextResponse.json(result, { status: result.ok ? 200 : 400 });
  } catch (e) {
    // Never the raw error: a database error carries the SQL and the caller's tenant id.
    console.error(`[fields] could not change the context of ${fieldId} in ${id}: ${failureCode(e)}`);
    return NextResponse.json({ ok: false, error: "Could not save the column's context. Try again." }, { status: 500 });
  }
}
