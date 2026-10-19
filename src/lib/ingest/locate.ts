/**
 * POST /api/captures/:id { action: "locate", location }: the device's position, sent by the web and the Expo app once a
 * capture was filed into a table that has a location field (`shouldLocate` in @storelah/shared/location). Each entry's
 * empty location field gets the device's place; a place the person said keeps its words and gets the coordinates only
 * when the device is at that same place (`fillLocation`). Nothing is stored for a table without a location field.
 *
 * Where the position is kept (the privacy page: "stored with that entry only"):
 *  - saved / confirmed: only in the capture's records (only the location keys change). The capture row is not touched:
 *    its Notifications detail reads the place from the linked record (captureView), so deleting the entry deletes it;
 *  - needs_confirmation: in the held rows that saving would write (capture.entries, for the held table only; other
 *    suggested tables get no place). Saving moves it into the records and leaves the capture row without device places
 *    (stripDevicePlaces in confirmCapture); discarding strips it (discardCapture);
 *  - anything else (still processing, failed, discarded, or made over LOCATE_WINDOW_MS ago): nothing happens.
 */
import { and, asc, eq, inArray, sql } from "drizzle-orm";
import { fillLocation, LOCATE_WINDOW_MS, wantsLocation, type DevicePosition } from "@storelah/shared/location";
import { withTenant } from "@/lib/db/client";
import * as t from "@/lib/db/schema";
import { validateRecord } from "@/lib/registry/validate";

type Fields = Pick<t.Field, "key" | "type" | "options" | "required">[];

/** The row with the position attached and validated, or null when it does not change. */
function located(fields: Fields, row: Record<string, unknown>, pos: DevicePosition): Record<string, unknown> | null {
  const next = fillLocation(fields, row, pos);
  if (!next) return null;
  const v = validateRecord(fields, next);
  return v.ok ? v.value : null;
}

/** How many entries got a place (records updated, or held rows changed). */
export async function locateCapture(tenantId: string, captureId: string, pos: DevicePosition): Promise<number> {
  return withTenant(tenantId, async (tx) => {
    const [cap] = await tx.select().from(t.captures).where(and(eq(t.captures.tenantId, tenantId), eq(t.captures.id, captureId))).limit(1);
    // Only while where the device is now is still where the capture was made (the client's own window, shouldLocate):
    // a position sent for an older capture is ignored.
    if (!cap || Date.now() - cap.createdAt.getTime() > LOCATE_WINDOW_MS) return 0;
    const saved = cap.status === "saved" || cap.status === "confirmed";
    if (!saved && cap.status !== "needs_confirmation") return 0;
    if (!cap.collectionId) return 0;
    const fields = await tx
      .select({ key: t.fields.key, type: t.fields.type, options: t.fields.options, required: t.fields.required })
      .from(t.fields)
      .where(and(eq(t.fields.tenantId, tenantId), eq(t.fields.collectionId, cap.collectionId)))
      .orderBy(asc(t.fields.position));
    // Privacy: a capture filed in a table without a location field never stores the position.
    if (!wantsLocation(fields)) return 0;

    if (saved) {
      if (cap.recordIds.length === 0) return 0;
      const recs = await tx
        .select({ id: t.records.id, data: t.records.data })
        .from(t.records)
        .where(and(eq(t.records.tenantId, tenantId), inArray(t.records.id, cap.recordIds)));
      let n = 0;
      for (const r of recs) {
        const next = located(fields, r.data as Record<string, unknown>, pos);
        if (!next) continue;
        // Only the location keys are written, so an edit made meanwhile to another value is kept.
        const patch = Object.fromEntries(fields.filter((f) => f.type === "location").map((f) => [f.key, next[f.key]]));
        await tx
          .update(t.records)
          .set({ data: sql`${t.records.data} || ${JSON.stringify(patch)}::jsonb`, updatedAt: sql`now()` })
          .where(and(eq(t.records.tenantId, tenantId), eq(t.records.id, r.id)));
        n++;
      }
      return n;
    }

    // Held: the rows saving would write (confirmCapture saves capture.entries for the held table).
    let n = 0;
    const entries = (cap.entries ?? []).map((e) => {
      const next = located(fields, e, pos);
      if (next) n++;
      return next ?? e;
    });
    if (n === 0) return 0;
    await tx
      .update(t.captures)
      .set({ entries, updatedAt: sql`now()` })
      .where(and(eq(t.captures.tenantId, tenantId), eq(t.captures.id, captureId), eq(t.captures.status, "needs_confirmation")));
    return n;
  });
}
