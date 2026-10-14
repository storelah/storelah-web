/**
 * The product limits (src/lib/limits.ts) as the write paths meet them: a friendly check before inserting entries, and a
 * translation of the database's own refusal (the triggers in drizzle/0026_record_count.sql) for the race the check
 * cannot see. Both answer with the same words, so a full table reads the same from a form, a capture or an undo.
 */
import { and, eq } from "drizzle-orm";
import type { Tx } from "@/lib/db/client";
import * as t from "@/lib/db/schema";
import { MAX_FIELDS_PER_TABLE, MAX_ROWS_PER_TABLE, MAX_TABLES_PER_APP } from "@/lib/limits";

const fmt = (n: number) => n.toLocaleString("en-US");

export const TABLE_FULL_MESSAGE = `This table is full: ${fmt(MAX_ROWS_PER_TABLE)} entries max.`;
export const FIELDS_FULL_MESSAGE = `A table can have at most ${MAX_FIELDS_PER_TABLE} columns.`;
export const TABLES_FULL_MESSAGE = `An app can have at most ${MAX_TABLES_PER_APP} tables.`;

/** Why `adding` more entries do not fit in the collection, or null when they do (or the collection is not visible). */
export async function tableRoomError(tx: Tx, tenantId: string, collectionId: string, adding = 1): Promise<string | null> {
  const [row] = await tx.select({ count: t.collections.recordCount }).from(t.collections).where(and(eq(t.collections.tenantId, tenantId), eq(t.collections.id, collectionId))).limit(1);
  if (!row) return null;
  const room = MAX_ROWS_PER_TABLE - row.count;
  if (room >= adding) return null;
  if (room <= 0) return TABLE_FULL_MESSAGE;
  return `This table only has room for ${fmt(room)} more ${room === 1 ? "entry" : "entries"} (${fmt(MAX_ROWS_PER_TABLE)} max).`;
}

/** Thrown inside a transaction to roll it back when a pre-check finds the table full; carries the message to show. */
export class TableFullError extends Error {}

const BY_CONSTRAINT: Record<string, string> = {
  records_per_table_limit: TABLE_FULL_MESSAGE,
  fields_per_table_limit: FIELDS_FULL_MESSAGE,
  tables_per_app_limit: TABLES_FULL_MESSAGE,
};

/**
 * The friendly message when `e` is one of the limit triggers refusing a write, else null. Drizzle wraps the driver's
 * error, so the cause chain is searched for the constraint name the trigger raises with.
 */
export function limitErrorMessage(e: unknown): string | null {
  if (e instanceof TableFullError) return e.message;
  for (let cur: unknown = e, depth = 0; cur && typeof cur === "object" && depth < 5; cur = (cur as { cause?: unknown }).cause, depth++) {
    const constraint = (cur as { constraint?: unknown }).constraint;
    if (typeof constraint === "string" && BY_CONSTRAINT[constraint]) return BY_CONSTRAINT[constraint];
  }
  return null;
}
