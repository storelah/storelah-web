/**
 * The one writer of entries: every row change in `records` goes through writeRecords, inside the caller's transaction,
 * so what a write does to a row reads in one place. agent/tests/record-write.test.ts fails on any other write to the
 * table in src or agent. The functions callers know (createRecord, changeRecord, trashRecords, restoreRecords, the
 * capture pipeline, the voice agent's writes, locateCapture, removeField) decide what to write and wrap this.
 *
 * `updated_at` is when the entry's values were last edited. patch and moveTable move it. silentPatch and stripField
 * leave it: the device's place and a column taken away are nobody editing the entry. A restored row keeps the time it
 * had. `occurred_at` and `seq` are the triggers' (drizzle/0000_baseline.sql), never written here but for restore's seq.
 *
 * Who is writing is the transaction's: withTenant's `actor`, which records_write_guard reads for every row. The functions
 * above ask writeRefusal first, so a refusal comes back in words before the guard has to raise one.
 *
 * A one-off a person put beside an app row in Money in is tied to it by its `repeat_postings` row. Changing its date, or
 * moving it to another table, unties it, so a later move of that pay month's start leaves it where it was, and the trash
 * purge takes the posting with the row. Only the money store moves a row's date and keeps the tie (`keepLinks`).
 */
import { captureRowEntries } from "@storelah/shared/location";
import { decide, originOf, storesNegatives, type WriteActor, type WriteOp } from "@storelah/shared/records/write-policy";
import { and, eq, inArray, lt, sql } from "drizzle-orm";
import type { Tx } from "@/lib/db/client";
import * as t from "@/lib/db/schema";

type Values = Record<string, unknown>;

/** Whose rows. Scopes every write, on top of RLS. */
export type RecordWriter = { tenantId: string };

/**
 * New rows. `skipExisting` is a replayed write's safety: a row whose given id is already there is left as it is, and
 * is not in what comes back.
 */
export type RecordInsert = {
  op: "insert";
  rows: { id?: string; collectionId: string; data: Values; source: string }[];
  skipExisting?: boolean;
};

export type RecordWrite =
  | RecordInsert
  /**
   * The entry's whole new values. Written only when one differs from what is stored, so a no-op stays a no-op. A new
   * date unties a one-off from the row it sat beside, unless `keepLinks`.
   */
  | { op: "patch"; id: string; data: Values; keepLinks?: boolean }
  /** These values merged over the stored ones, with no edit recorded. */
  | { op: "silentPatch"; id: string; values: Values }
  /** Moves the table's rows with these ids to deleted_records as one batch. */
  | { op: "trash"; collectionId: string; ids: string[]; batchId: string }
  /** Empties the tenant's trash of rows deleted more than `hours` ago, with the postings of any among them. */
  | { op: "purge"; hours: number }
  /** Puts trashed rows back with their id, number and timestamps. */
  | { op: "restore"; rows: Pick<t.RecordRow, "id" | "collectionId" | "seq" | "data" | "source" | "createdAt" | "updatedAt">[] }
  /**
   * To another table, as the row it was: same id, origin and added time, numbered by its new table. The capture that
   * saved it follows it, so Notifications stays truthful.
   */
  | { op: "moveTable"; row: Pick<t.RecordRow, "id" | "source" | "createdAt">; toCollectionId: string; data: Values }
  /** Takes a column's values out. `everyRow` touches the rows without one too, so the date trigger reruns on them all. */
  | { op: "stripField"; collectionId: string; key: string; everyRow: boolean };

/**
 * Why `actor` can't do `op` to rows with these sources in this table, in words, or null when it can (or the table isn't
 * the tenant's, which the caller says as not found).
 */
export async function writeRefusal(tx: Tx, tenantId: string, collectionId: string, actor: WriteActor, op: WriteOp, sources: readonly string[]): Promise<string | null> {
  const [table] = await tx.select({ policy: t.collections.writePolicy }).from(t.collections).where(and(eq(t.collections.tenantId, tenantId), eq(t.collections.id, collectionId))).limit(1);
  if (!table) return null;
  for (const source of new Set(sources)) {
    const decision = decide({ policy: table.policy, origin: originOf(source), actor, op });
    if (!decision.ok) return decision.reason;
  }
  return null;
}

/**
 * The column of this table that `actor` may store a negative in, for validateRecord's `signed`: the table's
 * signed_field_key, or null when it has none or `actor` is speech (records_write_guard refuses speech's anyway).
 */
export async function signedKey(tx: Tx, tenantId: string, collectionId: string, actor: WriteActor): Promise<string | null> {
  if (!storesNegatives(actor)) return null;
  return tableSignedKey(tx, tenantId, collectionId);
}

/** The table's signed_field_key, whoever writes: the one column that may hold a negative. */
export async function tableSignedKey(tx: Tx, tenantId: string, collectionId: string): Promise<string | null> {
  const [table] = await tx.select({ key: t.collections.signedFieldKey }).from(t.collections).where(and(eq(t.collections.tenantId, tenantId), eq(t.collections.id, collectionId))).limit(1);
  return table?.key ?? null;
}

/** insert returns the new rows; every other write how many rows it wrote. */
export function writeRecords(tx: Tx, who: RecordWriter, write: RecordInsert): Promise<{ id: string; seq: number }[]>;
export function writeRecords(tx: Tx, who: RecordWriter, write: Exclude<RecordWrite, RecordInsert>): Promise<number>;
export async function writeRecords(tx: Tx, { tenantId }: RecordWriter, write: RecordWrite): Promise<{ id: string; seq: number }[] | number> {
  const mine = eq(t.records.tenantId, tenantId);
  switch (write.op) {
    case "insert": {
      const insert = tx.insert(t.records).values(write.rows.map((row) => ({ ...row, tenantId })));
      const returned = { id: t.records.id, seq: t.records.seq };
      return write.skipExisting ? insert.onConflictDoNothing({ target: t.records.id }).returning(returned) : insert.returning(returned);
    }
    case "patch": {
      // A value never given and a null are the same to a reader, and validateRecord writes every field, so a column
      // added since the row was saved is no change. jsonb compares by value: key order and 5 against 5.0 don't count.
      const differs = sql`jsonb_strip_nulls(${t.records.data}) is distinct from jsonb_strip_nulls(${JSON.stringify(write.data)}::jsonb)`;
      if (!write.keepLinks) {
        await tx.execute(sql`
          delete from ${t.repeatPostings} p using ${t.records} r, ${t.collections} c
           where p.record_id = r.id and p.kind = 'beside' and r.id = ${write.id} and r.tenant_id = ${tenantId}
             and c.id = r.collection_id and c.date_field_key is not null
             and (r.data -> c.date_field_key) is distinct from (${JSON.stringify(write.data)}::jsonb -> c.date_field_key)`);
      }
      const res = await tx
        .update(t.records)
        .set({ data: write.data, updatedAt: sql`now()` })
        .where(and(mine, eq(t.records.id, write.id), differs));
      return res.rowCount ?? 0;
    }
    case "silentPatch": {
      const res = await tx
        .update(t.records)
        .set({ data: sql`${t.records.data} || ${JSON.stringify(write.values)}::jsonb` })
        .where(and(mine, eq(t.records.id, write.id)));
      return res.rowCount ?? 0;
    }
    case "trash": {
      const gone = await tx
        .delete(t.records)
        .where(and(mine, eq(t.records.collectionId, write.collectionId), inArray(t.records.id, write.ids)))
        .returning();
      if (gone.length === 0) return 0;
      await tx.insert(t.deletedRecords).values(
        gone.map((r) => ({ id: r.id, tenantId, collectionId: r.collectionId, seq: r.seq, data: r.data, source: r.source, createdAt: r.createdAt, updatedAt: r.updatedAt, batchId: write.batchId })),
      );
      return gone.length;
    }
    case "purge": {
      const gone = await tx
        .delete(t.deletedRecords)
        .where(and(eq(t.deletedRecords.tenantId, tenantId), lt(t.deletedRecords.deletedAt, sql`now() - make_interval(hours => ${write.hours})`)))
        .returning({ id: t.deletedRecords.id });
      if (gone.length) await tx.delete(t.repeatPostings).where(and(eq(t.repeatPostings.tenantId, tenantId), inArray(t.repeatPostings.recordId, gone.map((r) => r.id))));
      return gone.length;
    }
    case "restore": {
      // Highest number first: only an entry whose number was taken meanwhile is renumbered (records_assign_seq gives
      // it the next free one), and that new number can never land on one still waiting to come back.
      for (const r of [...write.rows].sort((a, b) => b.seq - a.seq)) {
        await tx.insert(t.records).values({ id: r.id, tenantId, collectionId: r.collectionId, seq: r.seq, data: r.data, source: r.source, createdAt: r.createdAt, updatedAt: r.updatedAt });
      }
      return write.rows.length;
    }
    case "moveTable": {
      const { id } = write.row;
      await tx.delete(t.repeatPostings).where(and(eq(t.repeatPostings.tenantId, tenantId), eq(t.repeatPostings.recordId, id), eq(t.repeatPostings.kind, "beside")));
      await tx.delete(t.records).where(and(mine, eq(t.records.id, id)));
      await tx.insert(t.records).values({ id, tenantId, collectionId: write.toCollectionId, data: write.data, source: write.row.source, createdAt: write.row.createdAt });
      // The capture that saved it now points at the new table, and its copy of this row (only this one: a capture can
      // hold several) reads as moved. Never a device place on the capture row.
      const caps = await tx
        .select({ id: t.captures.id, entries: t.captures.entries, recordIds: t.captures.recordIds })
        .from(t.captures)
        .where(and(eq(t.captures.tenantId, tenantId), sql`${id}::uuid = any(${t.captures.recordIds})`, inArray(t.captures.status, ["saved", "confirmed"])));
      for (const c of caps) {
        const at = c.recordIds.indexOf(id);
        const entries = c.recordIds.length <= 1 ? [write.data] : (c.entries ?? []).map((e, i) => (i === at ? write.data : e));
        await tx
          .update(t.captures)
          .set({ collectionId: write.toCollectionId, entries: captureRowEntries(entries) })
          .where(and(eq(t.captures.tenantId, tenantId), eq(t.captures.id, c.id)));
      }
      return 1;
    }
    case "stripField": {
      const res = await tx
        .update(t.records)
        .set({ data: sql`${t.records.data} - ${write.key}::text` })
        .where(and(mine, eq(t.records.collectionId, write.collectionId), write.everyRow ? undefined : sql`${t.records.data} ? ${write.key}::text`));
      return res.rowCount ?? 0;
    }
  }
}
