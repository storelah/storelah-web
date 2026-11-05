import { NextResponse } from "next/server";
import { guardApi, requireAccess } from "@/lib/access";
import { currentTenantId } from "@/lib/db/tenant";
import { failureCode } from "@/lib/ingest/capture-log";
import { changeRecord } from "@/lib/record-change";
import { isUuid, jsonObject } from "@/lib/route-checks";

/**
 * PATCH { data, intent? } -> { ok, id }: changes some of an entry's values and keeps the rest (the phone's Home marks a to-do
 * done with it: its status field set to the value its Upcoming card says means done). The merge and its checks are
 * changeRecord (src/lib/record-change.ts), which logs a change to a captured entry as the person's (a capture miss,
 * src/lib/admin/misses.ts; `intent: "tick"` marks a quick-set, logged as a tick). Scoped to the caller's tenant: another tenant's entry is "not found".
 */
export async function PATCH(req: Request, ctx: RouteContext<"/api/records/[id]">) {
  const denied = await guardApi();
  if (denied) return denied;
  const { id } = await ctx.params;
  if (!isUuid(id)) return NextResponse.json({ error: "Entry not found" }, { status: 404 });
  const body = (await jsonObject(req)) as { data?: unknown; intent?: unknown } | null;
  const patch = body?.data;
  if (patch == null || typeof patch !== "object" || Array.isArray(patch)) {
    return NextResponse.json({ ok: false, errors: ["Change at least one field."] }, { status: 400 });
  }
  const [{ userId }, tenantId] = await Promise.all([requireAccess(), currentTenantId()]);
  try {
    const result = await changeRecord(tenantId, id, patch as Record<string, unknown>, "person", { userId, intent: body?.intent === "tick" ? "tick" : undefined });
    if (!result) return NextResponse.json({ error: "Entry not found" }, { status: 404 });
    return NextResponse.json(result, { status: result.ok ? 200 : 400 });
  } catch (e) {
    // Logged by its code, never sent raw (a database error carries the SQL).
    console.error(`[records] could not change entry ${id}: ${failureCode(e)}`);
    return NextResponse.json({ error: "Could not save it. Try again." }, { status: 500 });
  }
}
