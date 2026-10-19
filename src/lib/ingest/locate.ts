/**
 * POST /api/captures/:id { action: "locate", location }: the device's position, sent by the web and the Expo app once a
 * capture was filed into a table that has a location field (`shouldLocate` in @storelah/shared/location). Each entry's
 * empty location field gets the device's place; a place the person said keeps its words and gets the coordinates only
 * when the device is at that same place (`fillLocation`). Nothing is stored for a table without a location field, and
 * the position itself is never kept anywhere else (not on the capture row): only the entries carry it.
 *
 *  - saved / confirmed: the capture's records are updated in place (only the location keys change);
 *  - needs_confirmation: the held rows (capture.entries, and each suggestion's rows for its own table) are updated, so
 *    saving it later keeps the place;
 *  - anything else (still processing, failed, discarded): nothing happens.
 */
import { and, asc, eq, inArray, sql } from "drizzle-orm";
import { fillLocation, LOCATE_WINDOW_MS, wantsLocation, type DevicePosition } from "@storelah/shared/location";
import { withTenant } from "@/lib/db/client";
import * as t from "@/lib/db/schema";
import { validateRecord } from "@/lib/registry/validate";
import type { CaptureSuggestion } from "@/lib/ai/pipeline";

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
    // A suggestion written by an older pipeline may lack its rows: treated as none, never a crash.
    const suggestions = saved
      ? []
      : (((cap.decision as { suggestions?: unknown }).suggestions ?? []) as Partial<CaptureSuggestion>[])
          .filter((s): s is CaptureSuggestion => !!s && typeof s.collectionId === "string")
          .map((s) => ({ ...s, entries: Array.isArray(s.entries) ? s.entries : [] }));
    const tableIds = [...new Set([cap.collectionId, ...suggestions.map((s) => s.collectionId)].filter((id): id is string => !!id))];
    if (tableIds.length === 0) return 0;
    const rows = await tx
      .select({ collectionId: t.fields.collectionId, key: t.fields.key, type: t.fields.type, options: t.fields.options, required: t.fields.required })
      .from(t.fields)
      .where(and(eq(t.fields.tenantId, tenantId), inArray(t.fields.collectionId, tableIds)))
      .orderBy(asc(t.fields.position));
    const fieldsOf = (id: string | null) => rows.filter((f) => f.collectionId === id);
    // Privacy: a capture filed in a table without a location field never stores the position.
    if (!tableIds.some((id) => wantsLocation(fieldsOf(id)))) return 0;

    if (saved) {
      const fields = fieldsOf(cap.collectionId);
      if (!wantsLocation(fields) || cap.recordIds.length === 0) return 0;
      const recs = await tx
        .select({ id: t.records.id, data: t.records.data })
        .from(t.records)
        .where(and(eq(t.records.tenantId, tenantId), inArray(t.records.id, cap.recordIds)));
      let n = 0;
      const patches = new Map<string, Record<string, unknown>>();
      for (const r of recs) {
        const next = located(fields, r.data as Record<string, unknown>, pos);
        if (!next) continue;
        // Only the location keys are written, so an edit made meanwhile to another value is kept.
        const patch = Object.fromEntries(fields.filter((f) => f.type === "location").map((f) => [f.key, next[f.key]]));
        await tx
          .update(t.records)
          .set({ data: sql`${t.records.data} || ${JSON.stringify(patch)}::jsonb`, updatedAt: sql`now()` })
          .where(and(eq(t.records.tenantId, tenantId), eq(t.records.id, r.id)));
        patches.set(r.id, patch);
        n++;
      }
      if (n > 0) {
        // The capture's own copy of what was saved (Notifications' "View saved data") shows the place too.
        const next = (cap.entries ?? []).map((e, i) => ({ ...e, ...patches.get(cap.recordIds[i]) }));
        await tx.update(t.captures).set({ entries: next, updatedAt: sql`now()` }).where(and(eq(t.captures.tenantId, tenantId), eq(t.captures.id, captureId)));
      }
      return n;
    }

    // Held: the rows waiting to be saved, for the held table and each suggested one.
    let n = 0;
    const heldFields = fieldsOf(cap.collectionId);
    const entries = (cap.entries ?? []).map((e) => {
      const next = located(heldFields, e, pos);
      if (next) n++;
      return next ?? e;
    });
    let m = 0;
    const nextSuggestions = suggestions.map((s) => ({
      ...s,
      entries: s.entries.map((e) => {
        const next = located(fieldsOf(s.collectionId), e, pos);
        if (next) m++;
        return next ?? e;
      }),
    }));
    if (n === 0 && m === 0) return 0;
    await tx
      .update(t.captures)
      .set({ entries, decision: { ...cap.decision, suggestions: nextSuggestions }, updatedAt: sql`now()` })
      .where(and(eq(t.captures.tenantId, tenantId), eq(t.captures.id, captureId), eq(t.captures.status, "needs_confirmation")));
    return n || m;
  });
}
