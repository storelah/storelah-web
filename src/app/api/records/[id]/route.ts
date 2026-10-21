import { NextResponse } from "next/server";
import { and, eq, sql } from "drizzle-orm";
import { guardApi } from "@/lib/access";
import { withTenant } from "@/lib/db/client";
import * as t from "@/lib/db/schema";
import { currentTenantId } from "@/lib/db/tenant";
import { failureCode } from "@/lib/ingest/capture-log";
import { isBlankRecord, validateRecord } from "@/lib/registry/validate";
import { isUuid, jsonObject } from "@/lib/route-checks";

/**
 * PATCH { data } -> { ok, id }: changes some of an entry's values and keeps the rest (the phone's Home marks a to-do
 * done with it: its status field set to the value its Upcoming card says means done). Only the keys of the entry's
 * own table count; the merged entry is checked again against that table's fields, by the same validator as a new
 * entry, and a null clears a value. Scoped to the caller's tenant: another tenant's entry is "not found".
 */
export async function PATCH(req: Request, ctx: RouteContext<"/api/records/[id]">) {
  const denied = await guardApi();
  if (denied) return denied;
  const { id } = await ctx.params;
  if (!isUuid(id)) return NextResponse.json({ error: "Entry not found" }, { status: 404 });
  const body = (await jsonObject(req)) as { data?: unknown } | null;
  const patch = body?.data;
  if (patch == null || typeof patch !== "object" || Array.isArray(patch)) {
    return NextResponse.json({ ok: false, errors: ["Change at least one field."] }, { status: 400 });
  }
  const tenantId = await currentTenantId();
  try {
    const result = await withTenant(tenantId, async (tx) => {
      const [row] = await tx.select().from(t.records).where(and(eq(t.records.tenantId, tenantId), eq(t.records.id, id))).limit(1);
      if (!row) return null;
      const fieldRows = await tx.select().from(t.fields).where(and(eq(t.fields.tenantId, tenantId), eq(t.fields.collectionId, row.collectionId)));
      const known = new Set(fieldRows.map((f) => f.key));
      const given = Object.entries(patch as Record<string, unknown>).filter(([k]) => known.has(k));
      if (given.length === 0) return { ok: false as const, errors: ["Change at least one field."] };
      const merged: Record<string, unknown> = { ...(row.data as Record<string, unknown>), ...Object.fromEntries(given) };
      // A cleared value is left out, as a value that was never given is.
      for (const [k, v] of given) if (v == null) delete merged[k];
      if (isBlankRecord(merged)) return { ok: false as const, errors: ["Fill in at least one field."] };
      const v = validateRecord(fieldRows, merged);
      if (!v.ok) return { ok: false as const, errors: v.errors };
      await tx
        .update(t.records)
        .set({ data: v.value, updatedAt: sql`now()` })
        .where(and(eq(t.records.tenantId, tenantId), eq(t.records.id, id)));
      return { ok: true as const, id };
    });
    if (!result) return NextResponse.json({ error: "Entry not found" }, { status: 404 });
    return NextResponse.json(result, { status: result.ok ? 200 : 400 });
  } catch (e) {
    // Logged by its code, never sent raw (a database error carries the SQL).
    console.error(`[records] could not change entry ${id}: ${failureCode(e)}`);
    return NextResponse.json({ error: "Could not save it. Try again." }, { status: 500 });
  }
}
