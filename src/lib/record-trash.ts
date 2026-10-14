/**
 * Deleting entries from "My data", with Undo.
 *
 * A delete is final on the server the moment it is pressed: the rows move from records to deleted_records in one
 * transaction, so leaving the page straight away loses nothing and every other view stops counting them at once.
 * Undo moves the same batch back (id, number and timestamps intact). Nothing waits in the browser and no job has to
 * run for the delete to happen; the trash only holds rows for Undo and is emptied lazily: each delete first purges
 * this tenant's rows older than TRASH_HOURS, so the table stays small without a cron.
 */
import { and, eq, inArray, lt, sql } from "drizzle-orm";
import { withTenant } from "@/lib/db/client";
import * as t from "@/lib/db/schema";
import { limitErrorMessage, TableFullError, tableRoomError } from "@/lib/record-limits";

/** How long deleted entries can still be restored. The button and toast offer Undo for seconds; this is the margin. */
export const TRASH_HOURS = 24;

/** Moves the entries to the trash; returns the batch to undo, or null when none of them belong to the collection. */
export async function trashRecords(tenantId: string, collectionId: string, ids: string[]): Promise<{ batchId: string; count: number } | null> {
  const batchId = crypto.randomUUID();
  return withTenant(tenantId, async (tx) => {
    await tx.delete(t.deletedRecords).where(and(eq(t.deletedRecords.tenantId, tenantId), lt(t.deletedRecords.deletedAt, sql`now() - make_interval(hours => ${TRASH_HOURS})`)));
    const gone = await tx
      .delete(t.records)
      .where(and(eq(t.records.tenantId, tenantId), eq(t.records.collectionId, collectionId), inArray(t.records.id, ids)))
      .returning();
    if (gone.length === 0) return null;
    await tx.insert(t.deletedRecords).values(
      gone.map((r) => ({ id: r.id, tenantId, collectionId: r.collectionId, seq: r.seq, data: r.data, source: r.source, createdAt: r.createdAt, updatedAt: r.updatedAt, batchId })),
    );
    return { batchId, count: gone.length };
  });
}

/**
 * Puts a deleted batch back. Returns how many entries came back (0 once the batch has been purged), or the reason when
 * the table filled up meanwhile (MAX_ROWS_PER_TABLE): then nothing comes back and the batch stays in the trash.
 */
export async function restoreRecords(tenantId: string, batchId: string): Promise<number | { error: string }> {
  try {
    return await withTenant(tenantId, async (tx) => {
      const rows = await tx.delete(t.deletedRecords).where(and(eq(t.deletedRecords.tenantId, tenantId), eq(t.deletedRecords.batchId, batchId))).returning();
      if (rows.length === 0) return 0;
      // A batch is one table's entries (trashRecords takes one collection). Throwing rolls the delete back.
      const full = await tableRoomError(tx, tenantId, rows[0].collectionId, rows.length);
      if (full) throw new TableFullError(full);
      // Highest number first: only an entry whose number was taken meanwhile is renumbered (records_assign_seq gives
      // it the next free one), and that new number can never land on one still waiting to come back.
      rows.sort((a, b) => b.seq - a.seq);
      for (const r of rows) {
        await tx.insert(t.records).values({ id: r.id, tenantId, collectionId: r.collectionId, seq: r.seq, data: r.data, source: r.source, createdAt: r.createdAt, updatedAt: r.updatedAt });
      }
      return rows.length;
    });
  } catch (e) {
    const full = limitErrorMessage(e);
    if (full) return { error: full };
    throw e;
  }
}
