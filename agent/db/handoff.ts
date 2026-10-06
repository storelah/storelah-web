/**
 * The Postgres side of a handed-off web capture (agent/session/handoff.ts): who sent the capture, and the record a
 * correction targets. Read-only; every query runs inside `withTenant` (RLS on, tenant from the dispatch metadata).
 */
import { and, desc, eq, inArray, isNull, or, sql } from "drizzle-orm";
import { withTenant } from "@/lib/db/client";
import * as t from "@/lib/db/schema";
import type { HandoffStore } from "../session/handoff";

/** How many recent saving captures to look through for one whose record still exists (an undone one is in the trash). */
const LOOK_BACK = 5;

export const pgHandoffStore: HandoffStore = {
  async capture(tenantId, captureId) {
    const [row] = await withTenant(tenantId, (tx) =>
      tx.select({ userId: t.captures.userId, status: t.captures.status }).from(t.captures).where(eq(t.captures.id, captureId)).limit(1),
    );
    return row ?? null;
  },

  async lastSaved(tenantId, userId) {
    return withTenant(tenantId, async (tx) => {
      // The user's own web captures, and the voice agent's (which carry no user id): the newest saved entry either way.
      const caps = await tx
        .select({ id: t.captures.id, recordIds: t.captures.recordIds })
        .from(t.captures)
        .where(
          and(
            inArray(t.captures.status, ["saved", "confirmed"]),
            sql`cardinality(${t.captures.recordIds}) > 0`,
            or(eq(t.captures.userId, userId), isNull(t.captures.userId)),
          ),
        )
        .orderBy(desc(t.captures.createdAt))
        .limit(LOOK_BACK);
      for (const cap of caps) {
        // Several rows from one utterance: the last one is "that".
        const recordId = cap.recordIds[cap.recordIds.length - 1];
        const [rec] = await tx.select({ id: t.records.id, collectionId: t.records.collectionId, data: t.records.data }).from(t.records).where(eq(t.records.id, recordId)).limit(1);
        if (rec) return { captureId: cap.id, recordId: rec.id, collectionId: rec.collectionId, data: rec.data };
      }
      return null;
    });
  },
};
