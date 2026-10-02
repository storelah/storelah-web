import { NextResponse } from "next/server";
import { guardApi } from "@/lib/access";
import { currentTenantId } from "@/lib/db/tenant";
import { addField, type NewFieldInput } from "@/lib/schema-edit";

/** POST { label, type, choices?, unit?, currency?, description? } -> { field }. Adds a column: one INSERT, no migration. */
export async function POST(req: Request, ctx: RouteContext<"/api/collections/[id]/fields">) {
  const denied = await guardApi();
  if (denied) return denied;
  const { id } = await ctx.params;
  const tenantId = await currentTenantId();
  try {
    const result = await addField(tenantId, id, (await req.json()) as NewFieldInput);
    return NextResponse.json(result, { status: result.ok ? 200 : 400 });
  } catch (e) {
    return NextResponse.json({ ok: false, error: (e as Error).message }, { status: 400 });
  }
}
