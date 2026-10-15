/**
 * The demo-tenant scripts (db:seed, db:seed-sample, smoke) run only against a local database and never with
 * NODE_ENV=production, unless ALLOW_SEED=1 (scripts/local-only.ts).
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { seedRefusal } from "../../scripts/local-only";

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
