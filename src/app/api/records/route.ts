import { NextResponse } from "next/server";
import { guardApi } from "@/lib/access";
import { and, eq } from "drizzle-orm";
import { withTenant } from "@/lib/db/client";
import * as t from "@/lib/db/schema";
import { currentTenantId } from "@/lib/db/tenant";
import { limitErrorMessage, tableRoomError } from "@/lib/record-limits";
import { validateRecord } from "@/lib/registry/validate";

/** POST { collectionId, data } -> { id } — the typed-form path. Same validator as the voice path. */
export async function POST(req: Request) {
  const denied = await guardApi();
  if (denied) return denied;
  const tenantId = await currentTenantId();
  const { collectionId, data } = (await req.json()) as { collectionId: string; data: Record<string, unknown> };
  try {
    const result = await withTenant(tenantId, async (tx) => {
      const fieldRows = await tx.select().from(t.fields).where(and(eq(t.fields.tenantId, tenantId), eq(t.fields.collectionId, collectionId)));
      if (fieldRows.length === 0) throw new Error("Unknown collection");
      // Blank strings from an HTML form mean "not provided".
      const cleaned = Object.fromEntries(Object.entries(data ?? {}).filter(([, v]) => v !== "" && v != null));
      // No field is mandatory, but an entry with nothing in it is not an entry.
      if (Object.keys(cleaned).length === 0) return { ok: false as const, errors: ["Fill in at least one field."] };
      for (const f of fieldRows) {
        if ((f.type === "date" || f.type === "datetime") && cleaned[f.key] == null && f.options.defaultNow) {
          cleaned[f.key] = f.type === "date" ? new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kuala_Lumpur" }).format(new Date()) : new Date().toISOString();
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
    return NextResponse.json(result, { status: result.ok ? 200 : 400 });
  } catch (e) {
    return NextResponse.json({ error: limitErrorMessage(e) ?? (e as Error).message }, { status: 400 });
  }
}
