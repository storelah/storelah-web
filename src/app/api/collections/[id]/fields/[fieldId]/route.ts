import { NextResponse } from "next/server";
import { guardApi } from "@/lib/access";
import { currentTenantId } from "@/lib/db/tenant";
import { removeField } from "@/lib/schema-edit";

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
    return NextResponse.json({ ok: false, error: (e as Error).message }, { status: 400 });
  }
}
