/**
 * Adding one entry with known values: the typed form (POST /api/records) and an AI client's add_entry over MCP
 * (src/lib/mcp/write-tools.ts) share this one path, so both store exactly what the other would.
 */
import type { WriteActor } from "@storelah/shared/records/write-policy";
import { and, eq } from "drizzle-orm";
import { withTenant } from "@/lib/db/client";
import * as t from "@/lib/db/schema";
import { givenValues } from "@/lib/form-entry";
import { localToday } from "@/lib/format";
import { noteClaudeChange } from "@/lib/money/store";
import { tableRoomError } from "@/lib/record-limits";
import { signedKey, writeRecords, writeRefusal } from "@/lib/record-write";
import { isBlankRecord, validateRecord } from "@/lib/registry/validate";

export type RecordCreate = { ok: true; id: string; seq: number } | { ok: false; errors: string[] };

/**
 * Inserts an entry into the tenant's collection: only the collection's own fields count, blanks ("" or null) mean "not
 * given", a date field with defaultNow left blank becomes today (a date-time one, now) unless a person sent it as null,
 * their own "No date" (To-do's drawer; Claude's null is a blank, as add_entry says), the values go through the same
 * validator as every other write (a person or Claude may give the table's signed amount a negative), and a full table says so. `source` is how it came in ("form", "mcp"), and `actor` who
 * is adding it, which a locked table refuses in words. Claude's entry on a money app posts its notice in the same
 * transaction. Null when the collection is not the tenant's. A table filling up
 * between the check and the insert is refused by the trigger: that error is thrown, for the caller to translate with
 * limitErrorMessage.
 */
export async function createRecord(tenantId: string, collectionId: string, data: Readonly<Record<string, unknown>> | null | undefined, source: string, actor: WriteActor): Promise<RecordCreate | null> {
  return withTenant(tenantId, async (tx) => {
    const fieldRows = await tx.select().from(t.fields).where(and(eq(t.fields.tenantId, tenantId), eq(t.fields.collectionId, collectionId)));
    if (fieldRows.length === 0) return null;
    const refused = await writeRefusal(tx, tenantId, collectionId, actor, "insert", [source]);
    if (refused) return { ok: false, errors: [refused] };
    // Only this table's fields count; blank strings from an HTML form mean "not provided".
    const cleaned = givenValues(fieldRows, data);
    // A date a person sent as null was cleared on purpose (To-do's "No date"), so it isn't dated today. Only a person picks
    // that: Claude's add_entry drops a null as a blank and fills the day (docs/architecture/mcp.md).
    const cleared = new Set(actor === "person" ? Object.entries(data ?? {}).flatMap(([k, v]) => (v === null ? [k] : [])) : []);
    // No field is mandatory, but an entry with nothing in it is not an entry.
    if (isBlankRecord(cleaned)) return { ok: false, errors: ["Fill in at least one field."] };
    for (const f of fieldRows) {
      if ((f.type === "date" || f.type === "datetime") && cleaned[f.key] == null && f.options.defaultNow && !cleared.has(f.key)) {
        cleaned[f.key] = f.type === "date" ? localToday() : new Date().toISOString();
      }
    }
    const v = validateRecord(fieldRows, cleaned, { signed: await signedKey(tx, tenantId, collectionId, actor) });
    if (!v.ok) return { ok: false, errors: v.errors };
    // A full table (MAX_ROWS_PER_TABLE) says so; the insert trigger refuses it anyway.
    const full = await tableRoomError(tx, tenantId, collectionId);
    if (full) return { ok: false, errors: [full] };
    const [rec] = await writeRecords(tx, { tenantId }, { op: "insert", rows: [{ collectionId, data: v.value, source }] });
    if (actor === "claude") await noteClaudeChange(tx, tenantId, collectionId);
    return { ok: true, id: rec.id, seq: rec.seq };
  }, { actor });
}
