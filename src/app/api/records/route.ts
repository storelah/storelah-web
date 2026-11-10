import { NextResponse } from "next/server";
import { guardApi } from "@/lib/access";
import { currentTenantId } from "@/lib/db/tenant";
import { olderBuildBlanks } from "@/lib/form-entry";
import { createRecord } from "@/lib/record-create";
import { limitErrorMessage } from "@/lib/record-limits";
import { isUuid, jsonObject } from "@/lib/route-checks";
import { catalogueOf } from "@/lib/templates/cache";
import { failureCode } from "@/lib/ingest/capture-log";

/**
 * POST { collectionId, data } -> { id } — the typed-form path (src/lib/record-create.ts). Same validator as the voice path.
 * An older phone build's blanks are read as a newer one's nulls (olderBuildBlanks), so its "No date" stays undated.
 */
export async function POST(req: Request) {
  const denied = await guardApi();
  if (denied) return denied;
  const tenantId = await currentTenantId();
  const body = (await jsonObject(req)) as { collectionId?: unknown; data?: unknown } | null;
  const collectionId = body?.collectionId;
  const data = body?.data;
  if (!isUuid(collectionId)) return NextResponse.json({ error: "Table not found" }, { status: 404 });
  if (data != null && (typeof data !== "object" || Array.isArray(data))) return NextResponse.json({ ok: false, errors: ["Fill in at least one field."] }, { status: 400 });
  try {
    const given = data == null ? data : olderBuildBlanks(data as Record<string, unknown>, catalogueOf(req.headers));
    const result = await createRecord(tenantId, collectionId, given, "form", "person");
    if (!result) return NextResponse.json({ error: "Table not found" }, { status: 404 });
    return NextResponse.json(result.ok ? { ok: true, id: result.id } : result, { status: result.ok ? 200 : 400 });
  } catch (e) {
    // A full table is said as it is; anything else is logged, never sent raw (a database error carries the SQL).
    const limit = limitErrorMessage(e);
    if (limit) return NextResponse.json({ error: limit }, { status: 400 });
    console.error(`[records] could not save an entry in ${collectionId}: ${failureCode(e)}`);
    return NextResponse.json({ error: "Could not save it. Try again." }, { status: 500 });
  }
}
