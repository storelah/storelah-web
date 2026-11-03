/**
 * The last step of the upgrade path (.github/workflows/tests.yml): an app made before the migrations ran still takes every
 * write afterwards, with the guards on (drizzle/0015_write_policy.sql). Its tables came in open. Edits a row, deletes one
 * and brings it back, brings back the row deleted before the upgrade, removes a column and deletes the app. Exits non-zero
 * on the first thing that doesn't hold. Its ids are the ones the workflow's insert uses.
 */
import "dotenv/config";
import assert from "node:assert/strict";
import { eq } from "drizzle-orm";
import { deleteApp } from "@/lib/apps";
import { db, pool } from "@/lib/db/client";
import * as t from "@/lib/db/schema";
import { changeRecord } from "@/lib/record-change";
import { restoreRecords, trashRecords } from "@/lib/record-trash";
import { removeField } from "@/lib/schema-edit";

const TENANT = "aaaaaaaa-0000-4000-8000-000000000001";
const TABLE = "cccccccc-0000-4000-8000-000000000001";
const NOTE_FIELD = "dddddddd-0000-4000-8000-000000000002";
const ROW = "eeeeeeee-0000-4000-8000-000000000001";
const OTHER_ROW = "eeeeeeee-0000-4000-8000-000000000002";
const DELETED_BATCH = "ffffffff-0000-4000-8000-000000000001";

async function main() {
  const [table] = await db.select().from(t.collections).where(eq(t.collections.id, TABLE));
  assert.deepEqual([table.writePolicy, table.schemaLocked, table.signedFieldKey], ["open", false, null]);

  assert.deepEqual(await changeRecord(TENANT, ROW, { amount: 12 }, "person"), { ok: true, id: ROW });

  const gone = await trashRecords(TENANT, TABLE, [OTHER_ROW], "person");
  assert.ok(gone && "batchId" in gone);
  assert.equal(await restoreRecords(TENANT, gone.batchId, "person"), 1);
  assert.equal(await restoreRecords(TENANT, DELETED_BATCH, "person"), 1);

  const removed = await removeField(TENANT, TABLE, NOTE_FIELD);
  assert.ok(removed.ok);
  assert.equal(removed.clearedRecords, 1);

  assert.equal(await deleteApp(TENANT, "upgrade-app", { deleteObjects: async () => 0 }), true);
  assert.deepEqual(await db.select().from(t.records).where(eq(t.records.tenantId, TENANT)), []);
  console.log("upgrade-writes: edit, delete, restore, column removal and app delete all held.");
}

main()
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(() => pool.end());
