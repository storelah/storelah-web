/**
 * Pure decisions for scripts/migrate.ts, apart so the tests can import them without opening a database.
 *
 * Drizzle's migrator (drizzle-orm/pg-core/dialect.js) reads only the NEWEST row of drizzle.__drizzle_migrations and runs
 * every journal entry whose `when` is greater than that row's created_at. It never compares hashes or tags. So a
 * database migrated with the old 0000-0030 chain (production until the squash) looks like it has never seen the
 * baseline, whose `when` is newer than 0030's, and the baseline's first CREATE TABLE fails on an existing table.
 *
 * The baseline is schema-equal to the old chain at 0030 (the one difference, UNIQUE(auth_users.tenant_id), is
 * migration 0001), so such a database "adopts" the baseline: one bookkeeping row records it as applied, and drizzle then
 * runs only what comes after it.
 */

/** The last migration of the old chain, as drizzle recorded it: its journal `when` and the sha256 of its file. */
export const LEGACY_TAIL = {
  tag: "0030_tenant_parent_checks",
  createdAt: 1791918645422,
  hash: "78dadcf19f8a64280abbf8d8dac22c8b01d55e5caa1af080da7b3d6235a64531",
} as const;

/** The old chain's first `when` (0000_*). Any created_at from here up to LEGACY_TAIL is an old-chain row. */
export const LEGACY_FIRST_CREATED_AT = 1790787032858;

export type LastRow = { hash: string; createdAt: number } | null;

export type DbState =
  /** No bookkeeping rows: drizzle runs every migration, baseline first. */
  | { kind: "fresh" }
  /** Already on the baseline chain: drizzle runs only what is newer. */
  | { kind: "current" }
  /** Migrated with the old chain up to 0030: record the baseline as applied, then drizzle runs what is newer. */
  | { kind: "legacy" }
  /** Anything else: stop before writing, with the reason. */
  | { kind: "unknown"; reason: string };

/**
 * Where a database stands, from its newest drizzle row, the baseline's `when`, and whether public.auth_users exists
 * (a sanity check that the old chain's tables are really there).
 */
export function classify(last: LastRow, baselineWhen: number, hasAuthUsers: boolean): DbState {
  if (!last) {
    if (hasAuthUsers) return { kind: "unknown", reason: "public.auth_users exists but drizzle has no migration rows: the schema was not made by these migrations" };
    return { kind: "fresh" };
  }
  if (last.createdAt >= baselineWhen) return { kind: "current" };
  if (last.createdAt === LEGACY_TAIL.createdAt) {
    if (last.hash !== LEGACY_TAIL.hash) return { kind: "unknown", reason: `the newest drizzle row has ${LEGACY_TAIL.tag}'s timestamp but another hash` };
    if (!hasAuthUsers) return { kind: "unknown", reason: `drizzle recorded ${LEGACY_TAIL.tag} but public.auth_users is missing` };
    return { kind: "legacy" };
  }
  if (last.createdAt >= LEGACY_FIRST_CREATED_AT && last.createdAt < LEGACY_TAIL.createdAt) {
    return {
      kind: "unknown",
      reason: `migrated with the old chain but not up to ${LEGACY_TAIL.tag} (newest created_at ${last.createdAt}). Bring it to 0030 first (check out 0635279 and run pnpm db:migrate there), or reset it if its data is disposable`,
    };
  }
  return { kind: "unknown", reason: `the newest drizzle row (created_at ${last.createdAt}) matches neither the old chain nor this one` };
}

/** The journal entries drizzle will run after `last` (after adoption, `last` is the baseline row). */
export function pendingAfter<M extends { folderMillis: number }>(migrations: M[], lastCreatedAt: number | null): M[] {
  return migrations.filter((m) => lastCreatedAt === null || lastCreatedAt < m.folderMillis);
}

/**
 * A Postgres error, as drizzle wraps it (the driver's error is the cause), described without row data: the message,
 * SQLSTATE and the object names, never `detail` (which can quote key values).
 */
export function describeDbError(e: unknown): string {
  const lines: string[] = [];
  const seen = new Set<unknown>();
  let cur: unknown = e;
  while (cur && typeof cur === "object" && !seen.has(cur)) {
    seen.add(cur);
    const err = cur as { message?: string; code?: string; table?: string; constraint?: string; column?: string; hint?: string; cause?: unknown };
    const where = [err.table && `table=${err.table}`, err.column && `column=${err.column}`, err.constraint && `constraint=${err.constraint}`].filter(Boolean).join(" ");
    // drizzle's own message is "Failed query: <the whole migration statement> params: ..."; keep its first line.
    const msg = (err.message ?? String(cur)).split("\n")[0].slice(0, 300);
    lines.push(`${err.code ? `[${err.code}] ` : ""}${msg}${where ? ` (${where})` : ""}${err.hint ? ` hint: ${err.hint}` : ""}`);
    cur = err.cause;
  }
  return lines.length ? lines.join("\n  caused by: ") : String(e);
}

/**
 * Indexes built after drizzle's migration transaction, with CREATE INDEX CONCURRENTLY (which cannot run inside a
 * transaction): drizzle runs every pending migration in ONE transaction, so a plain CREATE INDEX there blocks writes to
 * its table for the whole build, and holds every lock the earlier migrations of the batch took until it ends. Each is
 * declared in src/lib/db/schema.ts (and so in the drizzle snapshot) like any index; its migration creates what it
 * needs (an extension) and leaves the index to this list. Idempotent: an index already there and valid is skipped, an
 * invalid one (a build that was interrupted) is dropped and built again.
 */
export const CONCURRENT_INDEXES: { name: string; table: string; create: string }[] = [
  {
    // Migration 0004 (pg_trgm): memory's similar past captures (src/lib/ingest/memory.ts).
    name: "captures_transcript_trgm",
    table: "captures",
    create: 'CREATE INDEX CONCURRENTLY IF NOT EXISTS "captures_transcript_trgm" ON "captures" USING gin ("transcript" gin_trgm_ops)',
  },
];

/**
 * How long a migration statement may wait for a table lock before the step fails (DB_MIGRATE_LOCK_TIMEOUT, Postgres
 * interval syntax; default 10s; 0 waits forever). An ALTER TABLE queued behind a long transaction otherwise stalls every
 * reader of that table while it waits; failing the pre-deploy instead leaves the old deployment serving, and the
 * deploy can simply be retried.
 */
export function migrateLockTimeout(raw: string | undefined): string {
  const v = raw?.trim();
  return v && /^\d+\s*(ms|s|min)?$/.test(v) ? v : "10s";
}
