/**
 * The demo-tenant scripts (db:seed, db:seed-sample, smoke) run only against a local database and never with
 * NODE_ENV=production, unless ALLOW_SEED=1 (scripts/local-only.ts). The mobile test scripts (smoke:mobile, dev-session)
 * run only against the test database on localhost:5499, with no override.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { seedRefusal, testDatabaseRefusal } from "../../scripts/local-only";

const local = "postgres://postgres:postgres@localhost:5432/storelah";

test("a local database may be seeded", () => {
  assert.equal(seedRefusal({ DATABASE_URL: local }), null);
  assert.equal(seedRefusal({ DATABASE_URL: "postgres://u:p@127.0.0.1:5499/x", NODE_ENV: "development" }), null);
});

test("production and remote databases are refused, without printing the password", () => {
  assert.match(seedRefusal({ DATABASE_URL: local, NODE_ENV: "production" }) ?? "", /production/);
  const remote = seedRefusal({ DATABASE_URL: "postgresql://app:s3cret@db.example.railway.internal:5432/railway" });
  assert.match(remote ?? "", /db\.example\.railway\.internal/);
  assert.doesNotMatch(remote ?? "", /s3cret/);
  assert.ok(seedRefusal({ DATABASE_URL: "postgres://u:p@10.0.0.5/x" }));
  assert.ok(seedRefusal({ DATABASE_URL: "postgres:///x?host=/var/run/postgresql" }));
  assert.match(seedRefusal({ DATABASE_URL: "postgres://u:p@localhost/x?host=db.example.com" }) ?? "", /query parameter/);
  assert.ok(seedRefusal({ DATABASE_URL: "postgres://u:p@127.0.0.1/x?hostaddr=10.0.0.5" }));
  assert.ok(seedRefusal({}));
  assert.ok(seedRefusal({ DATABASE_URL: "not a url" }));
});

test("ALLOW_SEED=1 overrides, and nothing else does", () => {
  assert.equal(seedRefusal({ DATABASE_URL: "postgres://u:p@db.example.com/x", NODE_ENV: "production", ALLOW_SEED: "1" }), null);
  assert.ok(seedRefusal({ DATABASE_URL: "postgres://u:p@db.example.com/x", ALLOW_SEED: "true" }));
});

const testDb = "postgres://postgres:postgres@localhost:5499/storelah_test";

test("the mobile test scripts run against localhost:5499, with or without a direct URL", () => {
  assert.equal(testDatabaseRefusal({ DATABASE_URL: testDb }), null);
  assert.equal(testDatabaseRefusal({ DATABASE_URL: testDb, DATABASE_DIRECT_URL: "postgres://u:p@127.0.0.1:5499/storelah_test" }), null);
});

test("the mobile test scripts refuse every other port, host or override, without printing the password", () => {
  // The dev Postgres, its PgBouncer (the .env.example default) and another project's default install.
  for (const port of ["5434", "6434", "5432"]) {
    const why = testDatabaseRefusal({ DATABASE_URL: `postgres://postgres:s3cret@localhost:${port}/dataapp` });
    assert.match(why ?? "", new RegExp(`localhost:${port}`));
    assert.doesNotMatch(why ?? "", /s3cret/);
  }
  assert.ok(testDatabaseRefusal({ DATABASE_URL: "postgres://u:p@localhost/storelah_test" }), "no port means 5432");
  assert.match(testDatabaseRefusal({ DATABASE_URL: testDb, DATABASE_DIRECT_URL: "postgres://u:p@localhost:5434/dataapp" }) ?? "", /DATABASE_DIRECT_URL/);
  assert.ok(testDatabaseRefusal({ DATABASE_URL: "postgres://u:p@db.example.com:5499/x" }));
  assert.match(testDatabaseRefusal({ DATABASE_URL: `${testDb}?port=5434` }) ?? "", /query parameter/);
  assert.ok(testDatabaseRefusal({ DATABASE_URL: `${testDb}?host=db.example.com` }));
  assert.ok(testDatabaseRefusal({ DATABASE_URL: testDb, NODE_ENV: "production" }));
  assert.ok(testDatabaseRefusal({ DATABASE_URL: "postgres://u:p@localhost:6434/dataapp", ALLOW_SEED: "1" }));
  assert.ok(testDatabaseRefusal({}));
  assert.ok(testDatabaseRefusal({ DATABASE_URL: "not a url" }));
});
