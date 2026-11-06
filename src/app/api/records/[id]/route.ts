import { NextResponse } from "next/server";
import { guardApi, requireAccess } from "@/lib/access";
import { currentTenantId } from "@/lib/db/tenant";
import { failureCode } from "@/lib/ingest/capture-log";
import { changeRecord, OTHER_APP_TABLE } from "@/lib/record-change";
import { recordRow } from "@/lib/records";
import { isUuid, jsonObject } from "@/lib/route-checks";

/**
 * GET -> { collectionId, row }: one entry by its id, as a table's rows read gives it (the phone's drawer opens a to-do
 * from a card or Recently added this way, in one read however long its table). Another tenant's entry is "not found".
 */
export async function GET(_req: Request, ctx: RouteContext<"/api/records/[id]">) {
  const denied = await guardApi();
  if (denied) return denied;
  const { id } = await ctx.params;
  if (!isUuid(id)) return NextResponse.json({ error: "Entry not found" }, { status: 404 });
  try {
    const found = await recordRow(await currentTenantId(), id);
    return found ? NextResponse.json(found) : NextResponse.json({ error: "Entry not found" }, { status: 404 });
  } catch (e) {
    console.error(`[records] could not read entry ${id}: ${failureCode(e)}`);
    return NextResponse.json({ error: "Could not load it. Try again." }, { status: 500 });
  }
}

/**
 * PATCH { data, intent?, collectionId? } -> { ok, id }: changes some of an entry's values and keeps the rest (the phone's
 * Home marks a to-do done with it: its status field set to the value its Upcoming card says means done). With
 * `collectionId` it also moves the entry to that table, another open one of its app (a to-do from Work to Personal). The
 * merge, the move and their checks are changeRecord (src/lib/record-change.ts), which logs a change to a captured entry as
 * the person's (a capture miss, src/lib/admin/misses.ts; `intent: "tick"` marks a quick-set, logged as a tick). Scoped to
 * the caller's tenant: another tenant's entry is "not found", and another tenant's table isn't one of its app's.
 */
export async function PATCH(req: Request, ctx: RouteContext<"/api/records/[id]">) {
  const denied = await guardApi();
  if (denied) return denied;
  const { id } = await ctx.params;
  if (!isUuid(id)) return NextResponse.json({ error: "Entry not found" }, { status: 404 });
  const body = (await jsonObject(req)) as { data?: unknown; intent?: unknown; collectionId?: unknown } | null;
  const patch = body?.data;
  if (patch == null || typeof patch !== "object" || Array.isArray(patch)) {
    return NextResponse.json({ ok: false, errors: ["Change at least one field."] }, { status: 400 });
  }
  const to = body?.collectionId;
  if (to !== undefined && !isUuid(to)) return NextResponse.json({ ok: false, errors: [OTHER_APP_TABLE] }, { status: 400 });
  const [{ userId }, tenantId] = await Promise.all([requireAccess(), currentTenantId()]);
  try {
    const result = await changeRecord(tenantId, id, patch as Record<string, unknown>, "person", { userId, intent: body?.intent === "tick" ? "tick" : undefined }, to);
    if (!result) return NextResponse.json({ error: "Entry not found" }, { status: 404 });
    return NextResponse.json(result, { status: result.ok ? 200 : 400 });
  } catch (e) {
    // Logged by its code, never sent raw (a database error carries the SQL).
    console.error(`[records] could not change entry ${id}: ${failureCode(e)}`);
    return NextResponse.json({ error: "Could not save it. Try again." }, { status: 500 });
  }
}
