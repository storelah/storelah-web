/**
 * Deleting entries from "My data", with Undo.
 *
 * A delete is final on the server the moment it is pressed: the rows move from records to deleted_records in one
 * transaction, so leaving the page straight away loses nothing and every other view stops counting them at once.
 * Undo moves the same batch back (id, number and timestamps intact). Nothing waits in the browser and no job has to
 * run for the delete to happen; the trash only holds rows for Undo and is emptied lazily: each delete first purges
 * this tenant's rows older than TRASH_HOURS, so the table stays small without a cron.
 */
import type { WriteActor } from "@storelah/shared/records/write-policy";
import { and, eq, inArray } from "drizzle-orm";
import { withTenant } from "@/lib/db/client";
import * as t from "@/lib/db/schema";
import { noteClaudeChange } from "@/lib/money/store";
import { limitErrorMessage, TableFullError, tableRoomError, WriteRefusedError } from "@/lib/record-limits";
import { writeRecords, writeRefusal } from "@/lib/record-write";

/** How long deleted entries can still be restored. The button and toast offer Undo for seconds; this is the margin. */
export const TRASH_HOURS = 24;

/**
 * Moves the entries to the trash; returns the batch to undo, or null when none of them belong to the collection, or the
 * reason `actor` can't delete them (a locked table, an app row among them): then none of them goes. Claude's delete on a
 * money app posts its notice in the same transaction.
 */
export async function trashRecords(tenantId: string, collectionId: string, ids: string[], actor: WriteActor): Promise<{ batchId: string; count: number } | { error: string } | null> {
  const batchId = crypto.randomUUID();
  try {
    return await withTenant(
      tenantId,
      async (tx) => {
        const rows = await tx.select({ source: t.records.source }).from(t.records).where(and(eq(t.records.tenantId, tenantId), eq(t.records.collectionId, collectionId), inArray(t.records.id, ids)));
        const refused = await writeRefusal(tx, tenantId, collectionId, actor, "delete", rows.map((r) => r.source));
        if (refused) return { error: refused };
        await writeRecords(tx, { tenantId }, { op: "purge", hours: TRASH_HOURS });
        const count = await writeRecords(tx, { tenantId }, { op: "trash", collectionId, ids, batchId });
        if (count > 0 && actor === "claude") await noteClaudeChange(tx, tenantId, collectionId);
        return count === 0 ? null : { batchId, count };
      },
      { actor },
    );
  } catch (e) {
    const refused = limitErrorMessage(e);
    if (refused) return { error: refused };
    throw e;
  }
}

/**
 * Puts a deleted batch back. Returns how many entries came back (0 once the batch has been purged), or the reason when
 * the table filled up meanwhile (MAX_ROWS_PER_TABLE) or `actor` can't add to it: then nothing comes back and the batch
 * stays in the trash.
 */
export async function restoreRecords(tenantId: string, batchId: string, actor: WriteActor): Promise<number | { error: string }> {
  try {
    return await withTenant(
      tenantId,
      async (tx) => {
        const rows = await tx.delete(t.deletedRecords).where(and(eq(t.deletedRecords.tenantId, tenantId), eq(t.deletedRecords.batchId, batchId))).returning();
        if (rows.length === 0) return 0;
        // A batch is one table's entries (trashRecords takes one collection). Throwing rolls the delete back.
        const refused = await writeRefusal(tx, tenantId, rows[0].collectionId, actor, "insert", rows.map((r) => r.source));
        if (refused) throw new WriteRefusedError(refused);
        const full = await tableRoomError(tx, tenantId, rows[0].collectionId, rows.length);
        if (full) throw new TableFullError(full);
        return await writeRecords(tx, { tenantId }, { op: "restore", rows });
      },
      { actor },
    );
  } catch (e) {
    const refused = limitErrorMessage(e);
    if (refused) return { error: refused };
    throw e;
  }
}
