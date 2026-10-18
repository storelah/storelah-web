/**
 * The deploy's migration step (scripts/migrate.ts) must tell a fresh database, one on the baseline chain and one
 * migrated with the old 0000-0030 chain (production before the squash) apart, and stop on anything else.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { classify, CONCURRENT_INDEXES, describeDbError, LEGACY_TAIL, migrateLockTimeout, pendingAfter } from "../../scripts/migrate-plan";

const drizzleDir = path.resolve(import.meta.dirname, "../../drizzle");
const journal = JSON.parse(fs.readFileSync(path.join(drizzleDir, "meta/_journal.json"), "utf8")) as { entries: { tag: string; when: number }[] };
const BASELINE_WHEN = 1791955647100;

test("the baseline keeps its tag and timestamp, and stays first", () => {
  // Databases record the baseline under this created_at; changing it makes drizzle run the baseline again.
  assert.equal(journal.entries[0].tag, "0000_baseline");
  assert.equal(journal.entries[0].when, BASELINE_WHEN);
  assert.ok(journal.entries.every((e, i) => i === 0 || e.when > journal.entries[i - 1].when), "journal timestamps must increase");
});

test("the baseline stays schema-equal to the old chain: the tenant unique constraint lives in 0001", () => {
  const baseline = fs.readFileSync(path.join(drizzleDir, "0000_baseline.sql"), "utf8");
  assert.doesNotMatch(baseline, /auth_users_tenant_id_unique/);
  const later = journal.entries.slice(1).map((e) => fs.readFileSync(path.join(drizzleDir, `${e.tag}.sql`), "utf8")).join("\n");
  assert.match(later, /auth_users_tenant_id_unique/);
});

test("fresh, current and legacy databases are recognised", () => {
  assert.deepEqual(classify(null, BASELINE_WHEN, false), { kind: "fresh" });
  assert.deepEqual(classify({ hash: "x", createdAt: BASELINE_WHEN }, BASELINE_WHEN, true), { kind: "current" });
  assert.deepEqual(classify({ hash: "x", createdAt: BASELINE_WHEN + 5 }, BASELINE_WHEN, true), { kind: "current" });
  assert.deepEqual(classify({ hash: LEGACY_TAIL.hash, createdAt: LEGACY_TAIL.createdAt }, BASELINE_WHEN, true), { kind: "legacy" });
});

test("anything else is refused before a write", () => {
  // Tables without bookkeeping.
  assert.equal(classify(null, BASELINE_WHEN, true).kind, "unknown");
  // 0030's timestamp with another file.
  assert.equal(classify({ hash: "other", createdAt: LEGACY_TAIL.createdAt }, BASELINE_WHEN, true).kind, "unknown");
  // Bookkeeping says 0030 but the tables are gone.
  assert.equal(classify({ hash: LEGACY_TAIL.hash, createdAt: LEGACY_TAIL.createdAt }, BASELINE_WHEN, false).kind, "unknown");
  // Old chain short of 0030 (0029_rate_limits).
  const short = classify({ hash: "x", createdAt: 1791914235179 }, BASELINE_WHEN, true);
  assert.equal(short.kind, "unknown");
  assert.match(short.kind === "unknown" ? short.reason : "", /not up to 0030/);
  // Between 0030 and the baseline: neither chain.
  assert.equal(classify({ hash: "x", createdAt: LEGACY_TAIL.createdAt + 1 }, BASELINE_WHEN, true).kind, "unknown");
});

test("pending migrations are those newer than the newest recorded one", () => {
  const ms = [{ folderMillis: 10 }, { folderMillis: 20 }, { folderMillis: 30 }];
  assert.deepEqual(pendingAfter(ms, null), ms);
  assert.deepEqual(pendingAfter(ms, 10), [{ folderMillis: 20 }, { folderMillis: 30 }]);
  assert.deepEqual(pendingAfter(ms, 30), []);
});

test("database errors are described with code and object names, without the detail (row values)", () => {
  const pgError = Object.assign(new Error('duplicate key value violates unique constraint "x"'), {
    code: "23505",
    table: "auth_users",
    constraint: "auth_users_tenant_id_unique",
    detail: "Key (tenant_id)=(secret-value) already exists.",
  });
  const wrapped = Object.assign(new Error('Failed query: ALTER TABLE "auth_users"\nparams: '), { cause: pgError });
  const text = describeDbError(wrapped);
  assert.match(text, /\[23505\]/);
  assert.match(text, /constraint=auth_users_tenant_id_unique/);
  assert.doesNotMatch(text, /secret-value/);
  assert.doesNotMatch(text, /params/);
});

test("concurrent indexes: declared in the schema, built only after drizzle's transaction, never inside a migration", () => {
  const schema = fs.readFileSync(path.resolve(import.meta.dirname, "../../src/lib/db/schema.ts"), "utf8");
  const migrations = journal.entries.map((e) => fs.readFileSync(path.join(drizzleDir, `${e.tag}.sql`), "utf8")).join("\n");
  for (const index of CONCURRENT_INDEXES) {
    assert.match(schema, new RegExp(`index\\("${index.name}"\\)`), `${index.name} is declared in schema.ts`);
    assert.match(index.create, /^CREATE INDEX CONCURRENTLY IF NOT EXISTS /);
    assert.ok(index.create.includes(`"${index.name}"`) && index.create.includes(`ON "${index.table}"`));
    assert.doesNotMatch(migrations, new RegExp(`CREATE INDEX[^;]*"${index.name}"`), `${index.name} is not built inside the migrator's transaction`);
  }
});

test("the migration lock timeout: a Postgres duration, else 10s", () => {
  assert.equal(migrateLockTimeout(undefined), "10s");
  assert.equal(migrateLockTimeout(""), "10s");
  assert.equal(migrateLockTimeout("5s"), "5s");
  assert.equal(migrateLockTimeout("1500ms"), "1500ms");
  assert.equal(migrateLockTimeout("0"), "0");
  assert.equal(migrateLockTimeout("5s'; drop table x; --"), "10s");
});
