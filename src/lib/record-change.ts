/**
 * Changing some of an entry's values in place (PATCH /api/records/[id]): the phone's Home marks a to-do done with it,
 * and a template's widgets tick a to-do off (its done flag and when), or any other partial edit.
 */
import { and, eq, sql } from "drizzle-orm";
import { withTenant } from "@/lib/db/client";
import * as t from "@/lib/db/schema";
import { editChanges, logsEdit } from "@/lib/record-edits";
import { isBlankRecord, validateRecord } from "@/lib/registry/validate";

export type RecordChange = { ok: true; id: string } | { ok: false; errors: string[] };

/**
 * Merges `patch` over the entry's stored values and keeps the rest. Only the keys of the entry's own table count; the
 * merged entry is checked again against that table's fields, by the same validator as a new entry, and a null or a blank
 * ("", as POST's givenValues drops it) clears a value (left out, as a value that was never given is). The date trigger recomputes `occurred_at`. Scoped to the
 * tenant: null when the entry is not one of theirs. With `editor` (a person's change, PATCH /api/records/[id]; never an
 * AI client's), a change to an entry a capture saved within the last day is logged to record_edits in the same
 * transaction: the admin users page counts those as the capture's misses (src/lib/admin/misses.ts). `editor.intent`
 * "tick" (a card or row's done or status quick-set) logs it as a tick, never a miss, whatever fields it set; any other
 * change, a done switch flipped in the record sheet too, is a correction.
 */
export async function changeRecord(
  tenantId: string,
  id: string,
  patch: Readonly<Record<string, unknown>>,
  editor?: { userId: string; intent?: "tick" },
): Promise<RecordChange | null> {
  return withTenant(tenantId, async (tx) => {
    // Locked until the change is written: two changes at once (a tick and its Undo) never lose one another's values.
    const [row] = await tx.select().from(t.records).where(and(eq(t.records.tenantId, tenantId), eq(t.records.id, id))).limit(1).for("update");
    if (!row) return null;
    const fieldRows = await tx.select().from(t.fields).where(and(eq(t.fields.tenantId, tenantId), eq(t.fields.collectionId, row.collectionId)));
    const known = new Set(fieldRows.map((f) => f.key));
    const given = Object.entries(patch).filter(([k]) => known.has(k));
    if (given.length === 0) return { ok: false, errors: ["Change at least one field."] };
    const merged: Record<string, unknown> = { ...(row.data as Record<string, unknown>), ...Object.fromEntries(given) };
    for (const [k, v] of given) if (v == null || v === "") delete merged[k];
    if (isBlankRecord(merged)) return { ok: false, errors: ["Fill in at least one field."] };
    const v = validateRecord(fieldRows, merged);
    if (!v.ok) return { ok: false, errors: v.errors };
    await tx
      .update(t.records)
      .set({ data: v.value, updatedAt: sql`now()` })
      .where(and(eq(t.records.tenantId, tenantId), eq(t.records.id, id)));
    if (editor && logsEdit(row.source, row.createdAt)) {
      const changes = editChanges(fieldRows, given.map(([k]) => k), row.data as Record<string, unknown>, v.value);
      if (changes.length > 0) {
        await tx.insert(t.recordEdits).values({
          tenantId,
          userId: editor.userId,
          collectionId: row.collectionId,
          recordId: id,
          source: row.source,
          recordCreatedAt: row.createdAt,
          changes,
          tick: editor.intent === "tick",
        });
      }
    }
    return { ok: true, id };
  });
}
