/**
 * The Drizzle migration step of the deploy (pnpm db:migrate, first step of pnpm release). Replaces a bare
 * `drizzle-kit migrate`, which hides the database error behind its spinner (a failed pre-deploy logged only
 * "applying migrations... ELIFECYCLE exit code 1"), and makes the step correct for every database it can meet:
 *
 *   - fresh: drizzle runs the baseline and everything after it.
 *   - on the baseline chain: drizzle runs only what is newer.
 *   - migrated with the old 0000-0030 chain (production before the squash): the baseline is recorded as applied, in
 *     the same transaction-safe way drizzle records a migration, and drizzle runs only what comes after it
 *     (scripts/migrate-plan.ts explains why drizzle cannot tell on its own).
 *   - anything else (an old chain short of 0030, foreign bookkeeping): stops before writing anything.
 *
 * Before migration 0001 (UNIQUE auth_users.tenant_id) can run, no tenant may have two users. When one does, it stops
 * with the counts and the remedy (scripts/split-shared-tenants.ts) instead of failing on a unique violation.
 *
 * Migration statements wait at most DB_MIGRATE_LOCK_TIMEOUT (10s) for a table lock, so an ALTER TABLE queued behind a
 * long transaction fails the step (the old deployment keeps serving; retry the deploy) instead of stalling every reader
 * of that table. After drizzle's transaction, the indexes of scripts/migrate-plan.ts CONCURRENT_INDEXES are built with
 * CREATE INDEX CONCURRENTLY, which does not block writes and cannot run inside that transaction.
 *
 * Holds a session advisory lock while it reads and migrates, so two deploys at once take turns, and releases it before
 * the concurrent index builds: CREATE INDEX CONCURRENTLY waits for every older transaction, including another deploy's
 * session waiting for that lock, which would wait forever for this one. The builds take a second lock with a try
 * instead: a deploy that finds it held leaves the (idempotent) builds to the one holding it. Connects with DATABASE_DIRECT_URL
 * (DDL and the lock need a real session, not PgBouncer), else DATABASE_URL. Prints counts and object names only.
 *
 * Usage: pnpm db:migrate            adopt (when needed) and migrate
 *        pnpm db:migrate --dry-run  report what it would do; writes nothing
 */
import "dotenv/config";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { drizzle } from "drizzle-orm/node-postgres";
import { readMigrationFiles } from "drizzle-orm/migrator";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { Client } from "pg";
import { classify, CONCURRENT_INDEXES, describeDbError, migrateLockTimeout, pendingAfter, type LastRow } from "./migrate-plan";

const MIGRATIONS_FOLDER = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../drizzle");
const BASELINE_TAG = "0000_baseline";
/** An arbitrary, fixed key for pg_advisory_lock: "storelah db:migrate". */
const LOCK_KEY = 7_340_211_905;
/** Another fixed key, taken with a try, for the concurrent index builds after the migration lock is released. */
const INDEX_LOCK_KEY = 7_340_211_906;

const log = (msg: string) => console.log(`db:migrate: ${msg}`);

async function main(): Promise<number> {
  const dryRun = process.argv.includes("--dry-run");
  const connectionString = process.env.DATABASE_DIRECT_URL || process.env.DATABASE_URL;
  if (!connectionString) {
    console.error("db:migrate: set DATABASE_DIRECT_URL or DATABASE_URL.");
    return 1;
  }

  const migrations = readMigrationFiles({ migrationsFolder: MIGRATIONS_FOLDER });
  const journal = JSON.parse(fs.readFileSync(path.join(MIGRATIONS_FOLDER, "meta/_journal.json"), "utf8")) as { entries: { tag: string; when: number }[] };
  const tags = new Map(journal.entries.map((e) => [e.when, e.tag]));
  const baseline = migrations.find((m) => tags.get(m.folderMillis) === BASELINE_TAG);
  if (!baseline || migrations[0] !== baseline) {
    console.error(`db:migrate: ${BASELINE_TAG} must be the first journal entry.`);
    return 1;
  }

  const client = new Client({ connectionString });
  await client.connect();
  let locked = false;
  try {
    await client.query("select pg_advisory_lock($1)", [LOCK_KEY]);
    locked = true;

    const hasTable = async (qualified: string) =>
      (await client.query<{ ok: boolean }>("select to_regclass($1) is not null as ok", [qualified])).rows[0].ok;
    const hasBookkeeping = await hasTable("drizzle.__drizzle_migrations");
    const hasAuthUsers = await hasTable("public.auth_users");
    let last: LastRow = null;
    let rows = 0;
    if (hasBookkeeping) {
      const r = await client.query<{ hash: string; created_at: string; n: number }>(
        `select hash, created_at, (select count(*)::int from drizzle.__drizzle_migrations) as n
           from drizzle.__drizzle_migrations order by created_at desc limit 1`,
      );
      if (r.rows[0]) last = { hash: r.rows[0].hash, createdAt: Number(r.rows[0].created_at) };
      rows = r.rows[0]?.n ?? 0;
    }

    const state = classify(last, baseline.folderMillis, hasAuthUsers);
    log(`database is ${state.kind} (${rows} migration row(s)${last ? `, newest created_at ${last.createdAt}` : ""}).`);
    if (state.kind === "unknown") {
      console.error(`db:migrate: refusing to migrate: ${state.reason}. Nothing was changed.`);
      return 1;
    }

    const effectiveLast = state.kind === "legacy" ? baseline.folderMillis : (last?.createdAt ?? null);
    const pending = pendingAfter(migrations, effectiveLast);
    log(`${pending.length} migration(s) to run${pending.length ? `: ${pending.map((m) => tags.get(m.folderMillis)).join(", ")}` : ""}.`);

    // 0001 cannot go in while a tenant has two users; say so plainly rather than fail on 23505.
    if (hasAuthUsers) {
      const c = await client.query<{ has_unique: boolean; tenants: number; users: number }>(
        `select exists(select 1 from pg_constraint where conname = 'auth_users_tenant_id_unique' and conrelid = 'public.auth_users'::regclass) as has_unique,
                count(*)::int as tenants, coalesce(sum(n), 0)::int as users
           from (select count(*) as n from public.auth_users where tenant_id is not null group by tenant_id having count(*) > 1) s`,
      );
      const { has_unique, tenants, users } = c.rows[0];
      if (!has_unique && tenants > 0) {
        console.error(
          `db:migrate: refusing to migrate: ${tenants} tenant(s) are shared by ${users} users, so UNIQUE(auth_users.tenant_id) (0001) cannot be added ` +
            "and those users can see each other's data. Give each extra user a workspace of their own first: " +
            "pnpm db:split-shared-tenants (dry run), then pnpm db:split-shared-tenants --apply. Nothing was changed.",
        );
        return 1;
      }
    }

    if (dryRun) {
      const missing = await missingIndexes(client);
      if (missing.length) log(`dry run: would build ${missing.length} index(es) concurrently afterwards: ${missing.join(", ")}.`);
      if (state.kind === "legacy") log(`dry run: would record ${BASELINE_TAG} as applied (created_at ${baseline.folderMillis}) without running it.`);
      log("dry run: nothing was changed.");
      return 0;
    }

    if (state.kind === "legacy") {
      // Re-checked inside the transaction (under the advisory lock nobody else migrates, but be exact anyway).
      await client.query("begin");
      try {
        const again = await client.query<{ n: number }>(
          "select count(*)::int as n from drizzle.__drizzle_migrations where created_at >= $1",
          [baseline.folderMillis],
        );
        if (again.rows[0].n === 0) {
          await client.query("insert into drizzle.__drizzle_migrations (hash, created_at) values ($1, $2)", [baseline.hash, baseline.folderMillis]);
        }
        await client.query("commit");
      } catch (e) {
        await client.query("rollback").catch(() => {});
        throw e;
      }
      log(`recorded ${BASELINE_TAG} as applied: this database was migrated with the old 0000-0030 chain, which the baseline equals.`);
    }

    // Only for drizzle's transaction (the advisory lock above may wait as long as it takes).
    const lockTimeout = migrateLockTimeout(process.env.DB_MIGRATE_LOCK_TIMEOUT);
    await client.query(`set lock_timeout = '${lockTimeout}'`);
    await migrate(drizzle(client), { migrationsFolder: MIGRATIONS_FOLDER });
    log(pending.length ? `applied ${pending.length} migration(s).` : "nothing to apply.");
    // Released before the concurrent builds (see the header): a deploy waiting for it would never let them finish.
    await client.query("select pg_advisory_unlock($1)", [LOCK_KEY]);
    locked = false;
    // A concurrent build waits for older transactions to finish but blocks no reads or writes meanwhile.
    await client.query("set lock_timeout = 0");
    const got = (await client.query<{ ok: boolean }>("select pg_try_advisory_lock($1) as ok", [INDEX_LOCK_KEY])).rows[0].ok;
    if (!got) {
      log("another deploy is building the concurrent indexes; leaving them to it.");
      return 0;
    }
    try {
      await buildConcurrentIndexes(client);
    } finally {
      await client.query("select pg_advisory_unlock($1)", [INDEX_LOCK_KEY]).catch(() => {});
    }
    return 0;
  } finally {
    if (locked) await client.query("select pg_advisory_unlock($1)", [LOCK_KEY]).catch(() => {});
    await client.end();
  }
}

/** The CONCURRENT_INDEXES that are missing or invalid, by name. */
async function missingIndexes(client: Client): Promise<string[]> {
  const names = CONCURRENT_INDEXES.map((i) => i.name);
  const { rows } = await client.query<{ name: string }>(
    `select c.relname as name from pg_index i join pg_class c on c.oid = i.indexrelid join pg_namespace n on n.oid = c.relnamespace
      where n.nspname = 'public' and c.relname = any($1::text[]) and i.indisvalid`,
    [names],
  );
  const valid = new Set(rows.map((r) => r.name));
  return names.filter((n) => !valid.has(n));
}

/** Builds each missing CONCURRENT_INDEXES entry; an invalid leftover of an interrupted build is dropped first. */
async function buildConcurrentIndexes(client: Client): Promise<void> {
  const missing = new Set(await missingIndexes(client));
  for (const index of CONCURRENT_INDEXES) {
    if (!missing.has(index.name)) continue;
    const started = Date.now();
    await client.query(`drop index concurrently if exists "public"."${index.name}"`);
    await client.query(index.create);
    log(`built index ${index.name} on ${index.table} concurrently (${Date.now() - started} ms).`);
  }
}

main()
  .then((code) => process.exit(code))
  .catch((e) => {
    console.error(`db:migrate: failed; drizzle runs all pending migrations in one transaction, so none of them was kept:\n  ${describeDbError(e)}`);
    process.exit(1);
  });
