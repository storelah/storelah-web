/**
 * Product limits. One place so the DB triggers (drizzle/0000_baseline.sql), the write paths (form route, capture
 * pipeline, trash restore), schema editing, the AI build lint and the template checks all agree.
 *
 * Existing apps created before a limit existed keep working: limits only stop them growing further.
 */

/** Most tables (collections) one app may have. */
export const MAX_TABLES_PER_APP = 3;

/** Most fields one table may have. */
export const MAX_FIELDS_PER_TABLE = 10;

/**
 * Most entries (live, non-deleted records) one table may hold. The DB enforces the same number in the
 * records insert trigger (drizzle/0000_baseline.sql); keep the two in step.
 */
export const MAX_ROWS_PER_TABLE = 10_000;
