import { NextResponse } from "next/server";
import { guardApi } from "@/lib/access";
import { and, eq } from "drizzle-orm";
import { withTenant } from "@/lib/db/client";
import { localToday } from "@/lib/format";
import * as t from "@/lib/db/schema";
import { currentTenantId } from "@/lib/db/tenant";
import { limitErrorMessage, tableRoomError } from "@/lib/record-limits";
import { isUuid, jsonObject } from "@/lib/route-checks";
import { givenValues } from "@/lib/form-entry";
import { isBlankRecord, validateRecord } from "@/lib/registry/validate";
import { failureCode } from "@/lib/ingest/capture-log";

/** POST { collectionId, data } -> { id } — the typed-form path. Same validator as the voice path. */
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
    const result = await withTenant(tenantId, async (tx) => {
      const fieldRows = await tx.select().from(t.fields).where(and(eq(t.fields.tenantId, tenantId), eq(t.fields.collectionId, collectionId)));
      if (fieldRows.length === 0) return null;
      // Only this table's fields count; blank strings from an HTML form mean "not provided".
      const cleaned = givenValues(fieldRows, data as Record<string, unknown> | null | undefined);
      // No field is mandatory, but an entry with nothing in it is not an entry.
      if (isBlankRecord(cleaned)) return { ok: false as const, errors: ["Fill in at least one field."] };
      for (const f of fieldRows) {
        if ((f.type === "date" || f.type === "datetime") && cleaned[f.key] == null && f.options.defaultNow) {
          cleaned[f.key] = f.type === "date" ? localToday() : new Date().toISOString();
        }
      }
      const v = validateRecord(fieldRows, cleaned);
      if (!v.ok) return { ok: false as const, errors: v.errors };
      // A full table (MAX_ROWS_PER_TABLE) says so; the insert trigger refuses it anyway.
      const full = await tableRoomError(tx, tenantId, collectionId);
      if (full) return { ok: false as const, errors: [full] };
      const [rec] = await tx.insert(t.records).values({ tenantId, collectionId, data: v.value, source: "form" }).returning({ id: t.records.id });
      return { ok: true as const, id: rec.id };
    });
    if (!result) return NextResponse.json({ error: "Table not found" }, { status: 404 });
    return NextResponse.json(result, { status: result.ok ? 200 : 400 });
  } catch (e) {
    // A full table is said as it is; anything else is logged, never sent raw (a database error carries the SQL).
    const limit = limitErrorMessage(e);
    if (limit) return NextResponse.json({ error: limit }, { status: 400 });
    console.error(`[records] could not save an entry in ${collectionId}: ${failureCode(e)}`);
    return NextResponse.json({ error: "Could not save it. Try again." }, { status: 500 });
  }
}
