/**
 * POST /api/captures/:id { action: "locate", location }: the device's position, sent by the web and the Expo app once a
 * capture was saved into a table that has a location field (`shouldLocate` in @storelah/shared/location). Each entry's
 * empty location field gets the device's place; a place the person said keeps its words and gets the coordinates only
 * when the device is at that same place (`fillLocation`). Nothing is stored for a table without a location field.
 *
 * The position is kept in the capture's records only (the privacy page: "stored with that entry only"); the capture row
 * is never written. Every writer of captures.entries goes through captureRowEntries, which drops device places, and
 * the Notifications detail (captureView) reads each row's place from its record, so deleting the entry deletes the place.
 * A held capture is not located: once it is saved (the held picker or a voice answer), the client sees it settle again
 * and locates its records then, within the same window. Anything else (processing, failed, discarded, or made over
 * LOCATE_WINDOW_MS ago) gets nothing.
 */
import { and, asc, eq, inArray } from "drizzle-orm";
import { capturedAt, fillLocation, LOCATE_WINDOW_MS, wantsLocation, type DevicePosition } from "@storelah/shared/location";
import { withTenant } from "@/lib/db/client";
import * as t from "@/lib/db/schema";
import { writeRecords } from "@/lib/record-write";
import { validateRecord } from "@/lib/registry/validate";

type Fields = Pick<t.Field, "key" | "type" | "options" | "required">[];

/**
 * The row's location values with the position attached and validated, or null when none changes. Only the location
 * fields are checked: a stale value elsewhere in the row (a choice since removed) must not cost it its place.
 */
function located(fields: Fields, row: Record<string, unknown>, pos: DevicePosition): Record<string, unknown> | null {
  const places = fields.filter((f) => f.type === "location");
  const next = fillLocation(places, row, pos);
  if (!next) return null;
  const v = validateRecord(places, Object.fromEntries(places.map((f) => [f.key, next[f.key]])));
  return v.ok ? v.value : null;
}

/** How many of the capture's records got a place. */
export async function locateCapture(tenantId: string, captureId: string, pos: DevicePosition): Promise<number> {
  return withTenant(tenantId, async (tx) => {
    const [cap] = await tx.select().from(t.captures).where(and(eq(t.captures.tenantId, tenantId), eq(t.captures.id, captureId))).limit(1);
    // Only while where the device is now is still where the capture was made (the client's own window, shouldLocate):
    // a position sent for an older capture is ignored.
    // When it was recorded, not uploaded (recorded_at): an entry sent from the outbox later is not located at all.
    if (!cap || Date.now() - capturedAt(cap) > LOCATE_WINDOW_MS) return 0;
    if ((cap.status !== "saved" && cap.status !== "confirmed") || !cap.collectionId || cap.recordIds.length === 0) return 0;
    // The person set, changed or cleared the place before saving (a Clear included): theirs, never filled in after.
    if ((cap.decision as { placeSet?: unknown }).placeSet === true) return 0;
    const fields = await tx
      .select({ key: t.fields.key, type: t.fields.type, options: t.fields.options, required: t.fields.required })
      .from(t.fields)
      .where(and(eq(t.fields.tenantId, tenantId), eq(t.fields.collectionId, cap.collectionId)))
      .orderBy(asc(t.fields.position));
    // Privacy: a capture filed in a table without a location field never stores the position.
    if (!wantsLocation(fields)) return 0;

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
      await writeRecords(tx, { tenantId }, { op: "silentPatch", id: r.id, values: patch });
      n++;
    }
    return n;
    // The capture's own rows, filled in for what was said: speech's, as the rest of capture.
  }, { actor: "speech" });
}
