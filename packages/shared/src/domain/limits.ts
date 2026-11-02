/**
 * Product limits. One place so the DB triggers (drizzle/0000_baseline.sql), the write paths (form route, capture
 * pipeline, trash restore), schema editing, the AI build lint and the template checks all agree.
 *
 * Existing apps created before a limit existed keep working: limits only stop them growing further.
 */

/**
 * Most tables (collections) one app may have. The DB enforces the same number in the collections insert trigger
 * (drizzle/0014_collections_limit.sql); keep the two in step.
 */
export const MAX_TABLES_PER_APP = 4;

/** Most fields one table may have. */
export const MAX_FIELDS_PER_TABLE = 10;

/**
 * Most entries (live, non-deleted records) one table may hold. The DB enforces the same number in the
 * records insert trigger (drizzle/0000_baseline.sql); keep the two in step.
 */
export const MAX_ROWS_PER_TABLE = 10_000;

const fmt = (n: number) => n.toLocaleString("en-US");

/** What a full table, table width or app answers with, from a form, a capture or an undo alike (src/lib/record-limits.ts). */
export const TABLE_FULL_MESSAGE = `This table is full: ${fmt(MAX_ROWS_PER_TABLE)} entries max.`;
export const FIELDS_FULL_MESSAGE = `A table can have at most ${MAX_FIELDS_PER_TABLE} columns.`;
export const TABLES_FULL_MESSAGE = `An app can have at most ${MAX_TABLES_PER_APP} tables.`;
