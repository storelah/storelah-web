/**
 * The last step of the upgrade path (.github/workflows/tests.yml): an app made before the migrations ran still takes every
 * write afterwards, with the guards on (drizzle/0015_write_policy.sql). Its tables came in open. Edits a row, deletes one
 * and brings it back, brings back the row deleted before the upgrade, removes a column and deletes the app. And B's
 * To-do from revision 8, where the chain had template apps: the release's templates:upgrade took it to the current
 * revision, adding priority to both lists (revision 9, round 51) and keeping Work's old type and its values. And B's
 * Expenses from revision 9, whose Plan row held a share: the upgrade gave it its amount (revision 10, the savings in RM)
 * and the Plan its Savings column. Exits non-zero on the first thing that doesn't hold. Its ids are the ones the
 * workflow's insert uses.
 */
import "dotenv/config";
import assert from "node:assert/strict";
import { and, eq } from "drizzle-orm";
import { EXPENSES_V2 } from "@storelah/shared/templates/expenses";
import { TO_DO_SPEC } from "@storelah/shared/templates/todo";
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
const TODO_APP = "bbbbbbbb-0000-4000-8000-000000000002";
const TODO_LISTS = { work: "cccccccc-0000-4000-8000-000000000002", personal: "cccccccc-0000-4000-8000-000000000003" };
const TODO_ROW = "eeeeeeee-0000-4000-8000-000000000011";
const EXPENSES_APP = "bbbbbbbb-0000-4000-8000-000000000003";
const PLAN_TABLE = "cccccccc-0000-4000-8000-000000000034";
const PLAN_ROW = "eeeeeeee-0000-4000-8000-000000000033";
/** The legacy chain (tests.yml's FROM_REF for `legacy`): its apps have no template revision, so it holds no To-do. */
const LEGACY_REF = "0635279";

/** B's To-do from revision 8, upgraded by the release: priority on both lists, Work's type and its value kept. */
async function todoFromBefore() {
  const [app] = await db.select().from(t.apps).where(eq(t.apps.id, TODO_APP));
  if (!app) {
    assert.equal(process.env.FROM_REF, LEGACY_REF, "B's To-do from revision 8 was not seeded");
    console.log("upgrade-writes: the legacy chain has no template apps, so no To-do from before to check.");
    return;
  }
  assert.equal(app.templateRevision, TO_DO_SPEC.revision);
  for (const [list, collectionId] of Object.entries(TODO_LISTS)) {
    const spec = TO_DO_SPEC.collections.find((c) => c.key === list)!;
    const want = spec.fields.find((f) => f.key === "priority")!;
    const [got] = await db.select().from(t.fields).where(and(eq(t.fields.collectionId, collectionId), eq(t.fields.key, "priority")));
    assert.ok(got, `${list} has its priority`);
    assert.deepEqual([got.type, got.options, got.description, got.position], [want.type, want.options, want.description, spec.fields.indexOf(want)], list);
  }
  const [type] = await db.select().from(t.fields).where(and(eq(t.fields.collectionId, TODO_LISTS.work), eq(t.fields.key, "type")));
  assert.equal(type?.id, "dddddddd-0000-4000-8000-000000000012", "Work keeps its old type");
  const [row] = await db.select().from(t.records).where(eq(t.records.id, TODO_ROW));
  assert.deepEqual(row.data, { what: "Investor call", type: "meeting", date: "2026-11-12", time: "11:00", done: false });
  const data = (app.config as { data?: Record<string, { columns: { field?: string }[] }> }).data;
  assert.deepEqual(data?.work.columns.map((c) => c.field ?? "when"), ["what", "priority", "when", "done"]);
  console.log(`upgrade-writes: B's To-do went from revision 8 to ${TO_DO_SPEC.revision}, priority added, Work's type kept.`);
}

/**
 * B's Expenses from revision 9, upgraded by the release: its Plan row keeps its 20% and gains the amount it came to in
 * the pay month it starts in (RM 3,300 in, RM 750 of Rent out: 20% of RM 2,550 is RM 510), the Plan its Savings
 * column, and the page its Spending breakdown card.
 */
async function expensesFromBefore() {
  const [app] = await db.select().from(t.apps).where(eq(t.apps.id, EXPENSES_APP));
  if (!app) {
    assert.equal(process.env.FROM_REF, LEGACY_REF, "B's Expenses from revision 9 was not seeded");
    return;
  }
  assert.equal(app.templateRevision, EXPENSES_V2.revision);
  const [row] = await db.select().from(t.records).where(eq(t.records.id, PLAN_ROW));
  assert.deepEqual(row.data, { from: "2026-10-25", keep: 20, save: 510 });
  const [save] = await db.select().from(t.fields).where(and(eq(t.fields.collectionId, PLAN_TABLE), eq(t.fields.key, "save")));
  assert.equal(save?.type, "currency", "the Plan has its Savings column");
  const cards = await db.select().from(t.components).where(eq(t.components.appId, EXPENSES_APP));
  assert.ok(cards.some((c) => (c.config as { key?: string }).key === "spending_breakdown"), "Spending breakdown is on the page");
  console.log(`upgrade-writes: B's Expenses went from revision 9 to ${EXPENSES_V2.revision}, its Plan row saving RM 510.`);
}

async function main() {
  await todoFromBefore();
  await expensesFromBefore();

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
