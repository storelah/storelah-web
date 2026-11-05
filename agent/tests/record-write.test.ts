/**
 * The one writer of entries (src/lib/record-write.ts).
 *
 * The source test fails on any other write to records in src or agent. It reads files only, so it always runs. The rest
 * runs each write through the function that wraps it, against Postgres, and is skipped unless TEST_DATABASE_URL is set
 * (see tenant-isolation.test.ts): `updated_at` is "last edited", so a PATCH that changes nothing, a place filled in by
 * the device and a column taken away all leave it, and a row that really changes moves it.
 */
import { after, before, describe, test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";

const ROOT = join(import.meta.dirname, "..", "..");
const WRITER = "src/lib/record-write.ts";

/** A drizzle write to the table, whatever its schema import is called, on one line or several. */
const BUILDER_WRITE = /\.\s*(?:insert|update|delete)\s*\(\s*(?:\w+\s*\.\s*)?records\b/;
/** Raw SQL writing to the table. deleted_records and record_edits are other tables. */
const RAW_WRITE = /\b(?:update|insert\s+into|delete\s+from)\s+(?:only\s+)?(?:"?public"?\s*\.\s*)?"?records"?(?![\w"])/i;
const writesRecords = (source: string) => BUILDER_WRITE.test(source) || RAW_WRITE.test(source);

function sourceFiles(dir: string, out: string[] = []): string[] {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) {
      if (entry.name !== "node_modules" && relative(ROOT, path) !== join("agent", "tests")) sourceFiles(path, out);
    } else if (/\.(?:ts|tsx|mts|cts|js|mjs)$/.test(entry.name)) {
      out.push(path);
    }
  }
  return out;
}

describe("one writer", () => {
  test("nothing but record-write.ts writes to records, in src or agent", () => {
    const files = [...sourceFiles(join(ROOT, "src")), ...sourceFiles(join(ROOT, "agent"))];
    const writers = files.filter((f) => writesRecords(readFileSync(f, "utf8"))).map((f) => relative(ROOT, f));
    assert.deepEqual(writers, [WRITER]);
  });

  test("the search knows every way of writing and leaves the other tables alone", () => {
    for (const write of [
      "tx.insert(t.records).values(row)",
      "tx\n  .update(t.records)\n  .set(row)",
      "await tx.delete(t.records)",
      "tx.update(records).set(row)",
      "sql`update records set data = data - ${key}`",
      'sql`UPDATE "records" SET data = ${data}`',
      "sql`update public.records set data = ${data}`",
      "sql`insert into records (data) values (${data})`",
      "sql`insert\n  into records (data) values (${data})`",
      "sql`DELETE FROM records where id = ${id}`",
    ]) {
      assert.equal(writesRecords(write), true, write);
    }
    for (const other of [
      "tx.select().from(t.records)",
      "tx.delete(t.deletedRecords)",
      "tx.insert(t.recordEdits).values(row)",
      "sql`delete from deleted_records where id = ${id}`",
      "sql`select id from records`",
      "sql`update records_archive set data = ${data}`",
    ]) {
      assert.equal(writesRecords(other), false, other);
    }
  });
});

const url = process.env.TEST_DATABASE_URL;
const skip = url ? false : "set TEST_DATABASE_URL to a migrated throwaway Postgres to run it";
// The db client reads DATABASE_URL when it is loaded: point it at the test database first.
if (url) process.env.DATABASE_URL = url;

async function load() {
  const [{ db, withTenant }, t, drizzle, change, create, trash, locate, schemaEdit, records, agentWrite] = await Promise.all([
    import("@/lib/db/client"),
    import("@/lib/db/schema"),
    import("drizzle-orm"),
    import("@/lib/record-change"),
    import("@/lib/record-create"),
    import("@/lib/record-trash"),
    import("@/lib/ingest/locate"),
    import("@/lib/schema-edit"),
    import("@/lib/records"),
    import("../db/write"),
  ]);
  return { db, withTenant, t, ...drizzle, ...change, ...create, ...trash, ...locate, ...schemaEdit, ...records, agentWrite };
}
type Lib = Awaited<ReturnType<typeof load>>;

/** Long before any test ran: a row still showing it was not touched, whatever the clock's resolution. */
const OLD = new Date("2020-01-02T03:04:05.000Z");
const place = { lat: 3.139, lng: 101.687, accuracy: 20, label: "KLCC" };
/** The batch a delete made. A refused or empty one fails the test here. */
function batchOf(gone: { batchId: string; count: number } | { error: string } | null): string {
  assert.ok(gone && "batchId" in gone);
  return gone.batchId;
}
/** The values an entry holds: the validator stores every other field of its table as null. */
const held = (data: Record<string, unknown>) => Object.fromEntries(Object.entries(data).filter(([, v]) => v != null));

describe("what each write does to a row", { skip }, () => {
  let lib: Lib;
  let tenantId: string;
  let appId: string;
  let runs: string;
  let notes: string;
  const fieldIds = new Map<string, string>();

  before(async () => {
    lib = await load();
    const { db, withTenant, t } = lib;
    const [tenant] = await db.insert(t.tenants).values({ name: "record-write test" }).returning({ id: t.tenants.id });
    tenantId = tenant.id;
    await withTenant(tenantId, async (tx) => {
      const [app] = await tx.insert(t.apps).values({ tenantId, slug: `writes-${tenantId.slice(0, 8)}`, name: "Writes", prompt: "writes" }).returning({ id: t.apps.id });
      appId = app.id;
      const [r] = await tx.insert(t.collections).values({ tenantId, appId, key: "runs", label: "Runs", dateFieldKey: "day" }).returning({ id: t.collections.id });
      const [n] = await tx.insert(t.collections).values({ tenantId, appId, key: "notes", label: "Notes" }).returning({ id: t.collections.id });
      runs = r.id;
      notes = n.id;
      const added = await tx
        .insert(t.fields)
        .values([
          { tenantId, collectionId: runs, key: "distance", label: "Distance", description: "Distance", type: "number", position: 0 },
          { tenantId, collectionId: runs, key: "day", label: "Day", description: "Day", type: "date", position: 1 },
          { tenantId, collectionId: runs, key: "where", label: "Where", description: "Where", type: "location", position: 2 },
          { tenantId, collectionId: runs, key: "note", label: "Note", description: "Note", type: "text", position: 3 },
          { tenantId, collectionId: runs, key: "other_day", label: "Other day", description: "Other day", type: "date", position: 4 },
          { tenantId, collectionId: notes, key: "distance", label: "Distance", description: "Distance", type: "number", position: 0 },
        ])
        .returning({ id: t.fields.id, key: t.fields.key, collectionId: t.fields.collectionId });
      for (const f of added) if (f.collectionId === runs) fieldIds.set(f.key, f.id);
    });
  });

  after(async () => {
    if (tenantId) await lib.db.delete(lib.t.tenants).where(lib.eq(lib.t.tenants.id, tenantId));
    await lib.db.$client.end();
  });

  /** A saved entry last edited long ago, added the same way a form adds one. */
  async function oldEntry(data: Record<string, unknown>, collectionId = runs) {
    const made = await lib.createRecord(tenantId, collectionId, data, "form", "person");
    assert.ok(made?.ok);
    await lib.withTenant(tenantId, (tx) => tx.update(lib.t.records).set({ updatedAt: OLD }).where(lib.eq(lib.t.records.id, made.id)));
    return made.id;
  }
  const stored = async (id: string) => {
    const [row] = await lib.withTenant(tenantId, (tx) => tx.select().from(lib.t.records).where(lib.eq(lib.t.records.id, id)));
    return row;
  };

  test("insert gives the row its number, and the day it happened", async () => {
    const made = await lib.createRecord(tenantId, runs, { distance: 5, day: "2026-03-04" }, "form", "person");
    assert.ok(made?.ok);
    assert.ok(made.seq > 0);
    const row = await stored(made.id);
    assert.equal(row.source, "form");
    assert.deepEqual(held(row.data), { distance: 5, day: "2026-03-04" });
    assert.equal(row.occurredAt.toISOString().slice(0, 7), "2026-03");
  });

  test("a PATCH that changes nothing leaves last edited alone", async () => {
    const id = await oldEntry({ distance: 5, day: "2026-03-04" });
    assert.deepEqual(await lib.changeRecord(tenantId, id, { distance: 5 }, "person"), { ok: true, id });
    // A blank on a value that was never given is no change either, and neither is the same number as text.
    assert.deepEqual(await lib.changeRecord(tenantId, id, { note: "" }, "person"), { ok: true, id });
    assert.deepEqual(await lib.changeRecord(tenantId, id, { distance: "5" }, "person"), { ok: true, id });
    const row = await stored(id);
    assert.equal(row.updatedAt.getTime(), OLD.getTime());
    assert.deepEqual(held(row.data), { distance: 5, day: "2026-03-04" });
  });

  test("a column added after the row was saved is no change to it", async () => {
    const id = await oldEntry({ distance: 5 });
    await lib.withTenant(tenantId, (tx) => tx.update(lib.t.records).set({ data: { distance: 5 } }).where(lib.eq(lib.t.records.id, id)));
    assert.deepEqual(await lib.changeRecord(tenantId, id, { distance: 5 }, "person"), { ok: true, id });
    const row = await stored(id);
    assert.equal(row.updatedAt.getTime(), OLD.getTime());
    assert.deepEqual(row.data, { distance: 5 });
  });

  test("clearing a value is a change", async () => {
    const id = await oldEntry({ distance: 5, note: "park" });
    assert.deepEqual(await lib.changeRecord(tenantId, id, { note: null }, "person"), { ok: true, id });
    const row = await stored(id);
    assert.ok(row.updatedAt.getTime() > OLD.getTime());
    assert.deepEqual(held(row.data), { distance: 5 });
  });

  test("a PATCH that changes a value moves last edited, and the date follows", async () => {
    const id = await oldEntry({ distance: 5, day: "2026-03-04" });
    assert.deepEqual(await lib.changeRecord(tenantId, id, { distance: 6, day: "2026-05-06" }, "person"), { ok: true, id });
    const row = await stored(id);
    assert.ok(row.updatedAt.getTime() > OLD.getTime());
    assert.deepEqual(held(row.data), { distance: 6, day: "2026-05-06" });
    assert.equal(row.occurredAt.toISOString().slice(0, 7), "2026-05");
  });

  test("the voice agent's edit follows the same rule", async () => {
    const id = await oldEntry({ distance: 5 });
    const same = await lib.agentWrite.updateRecord(tenantId, id, { distance: 5 });
    assert.deepEqual(held(same!.data), { distance: 5 });
    assert.equal((await stored(id)).updatedAt.getTime(), OLD.getTime());
    const changed = await lib.agentWrite.updateRecord(tenantId, id, { distance: 7 });
    assert.deepEqual(held(changed!.data), { distance: 7 });
    assert.ok((await stored(id)).updatedAt.getTime() > OLD.getTime());
  });

  test("the device's place fills in and last edited stays", async () => {
    const id = await oldEntry({ distance: 5, note: "park" });
    const [cap] = await lib.withTenant(tenantId, (tx) =>
      tx.insert(lib.t.captures).values({ tenantId, kind: "text", status: "saved", transcript: "ran", collectionId: runs, entries: [{ distance: 5 }], recordIds: [id] }).returning({ id: lib.t.captures.id }),
    );
    assert.equal(await lib.locateCapture(tenantId, cap.id, place), 1);
    const row = await stored(id);
    assert.equal(row.updatedAt.getTime(), OLD.getTime());
    assert.equal((row.data.where as { lat?: number }).lat, place.lat);
    assert.equal(row.data.note, "park");
  });

  test("taking a column away clears its values and last edited stays", async () => {
    const holds = await oldEntry({ distance: 5, note: "park" });
    const without = await oldEntry({ distance: 6 });
    const removed = await lib.removeField(tenantId, runs, fieldIds.get("note")!);
    assert.ok(removed.ok);
    assert.equal(removed.clearedRecords >= 1, true);
    const row = await stored(holds);
    assert.equal("note" in row.data, false);
    assert.deepEqual(held(row.data), { distance: 5 });
    assert.equal(row.updatedAt.getTime(), OLD.getTime());
    assert.equal((await stored(without)).updatedAt.getTime(), OLD.getTime());
  });

  test("taking the date column away hands the role on: every row's date follows and last edited stays", async () => {
    const id = await oldEntry({ distance: 5, day: "2026-03-04", other_day: "2026-07-08" });
    const none = await oldEntry({ distance: 6 });
    const { rows } = await lib.withTenant(tenantId, (tx) => tx.execute<{ n: number }>(lib.sql`select count(*)::int as n from records where collection_id = ${runs}::uuid`));
    const removed = await lib.removeField(tenantId, runs, fieldIds.get("day")!);
    assert.ok(removed.ok);
    assert.equal(removed.clearedRecords, rows[0].n);
    const row = await stored(id);
    assert.equal("day" in row.data, false);
    assert.deepEqual(held(row.data), { distance: 5, other_day: "2026-07-08" });
    assert.equal(row.occurredAt.toISOString().slice(0, 7), "2026-07");
    assert.equal(row.updatedAt.getTime(), OLD.getTime());
    assert.equal((await stored(none)).updatedAt.getTime(), OLD.getTime());
  });

  test("trash and restore keep the id, number and timestamps", async () => {
    const first = await oldEntry({ distance: 1 }, notes);
    const second = await oldEntry({ distance: 2 }, notes);
    const [before1, before2] = [await stored(first), await stored(second)];
    const gone = await lib.trashRecords(tenantId, notes, [first, second], "person");
    assert.deepEqual(gone && "count" in gone ? gone.count : gone, 2);
    assert.equal(await stored(first), undefined);
    const restored = await lib.restoreRecords(tenantId, batchOf(gone), "person");
    assert.equal(restored, 2);
    for (const was of [before1, before2]) {
      const row = await stored(was.id);
      assert.equal(row.seq, was.seq);
      assert.deepEqual(row.data, was.data);
      assert.equal(row.source, was.source);
      assert.equal(row.createdAt.getTime(), was.createdAt.getTime());
      assert.equal(row.updatedAt.getTime(), OLD.getTime());
    }
    assert.equal(await lib.trashRecords(tenantId, notes, [crypto.randomUUID()], "person"), null);
  });

  test("a number taken while its row was in the trash moves on, and never onto one still waiting to come back", async () => {
    const lower = await stored(await oldEntry({ distance: 1 }, notes));
    const higher = await stored(await oldEntry({ distance: 2 }, notes));
    const gone = await lib.trashRecords(tenantId, notes, [lower.id, higher.id], "person");
    const taken = await lib.createRecord(tenantId, notes, { distance: 3 }, "form", "person");
    assert.ok(taken?.ok);
    assert.equal(taken.seq, lower.seq);
    assert.equal(await lib.restoreRecords(tenantId, batchOf(gone), "person"), 2);
    assert.equal((await stored(higher.id)).seq, higher.seq);
    assert.equal((await stored(lower.id)).seq, higher.seq + 1);
  });

  test("the voice agent's save is one row however often the turn is retried", async () => {
    const table = {
      collectionId: notes,
      collectionKey: "notes",
      label: "Notes",
      fields: [{ key: "distance", label: "Distance", type: "number", options: {}, required: false }],
      app: { id: appId, name: "Writes" },
    } as unknown as Parameters<Lib["agentWrite"]["writeRecord"]>[0]["table"];
    const save = { tenantId, sessionId: crypto.randomUUID(), turnId: "turn-1", table, data: { distance: 9 }, source: "voice" as const, transcript: "nine", routeInfo: {}, confidence: 1, timings: {} };
    const once = await lib.agentWrite.writeRecord(save);
    const twice = await lib.agentWrite.writeRecord(save);
    assert.equal(once.created, true);
    assert.equal(twice.created, false);
    assert.equal(twice.recordId, once.recordId);
    assert.equal((await stored(once.recordId)).source, "voice");
  });

  test("moving a row to another table keeps its id, origin and when it was added; the new table numbers it", async () => {
    const id = await oldEntry({ distance: 3 });
    const was = await stored(id);
    const fields = await lib.withTenant(tenantId, (tx) => tx.select().from(lib.t.fields).where(lib.eq(lib.t.fields.collectionId, notes)));
    const table = { collectionId: notes, collectionKey: "notes", label: "Notes", fields, app: { id: appId, name: "Writes" } } as unknown as Parameters<Lib["agentWrite"]["moveRecord"]>[3];
    const moved = await lib.agentWrite.moveRecord(tenantId, id, notes, table);
    assert.equal(moved?.fromCollectionId, runs);
    const row = await stored(id);
    assert.equal(row.collectionId, notes);
    assert.deepEqual(row.data, { distance: 3 });
    assert.equal(row.source, was.source);
    assert.equal(row.createdAt.getTime(), was.createdAt.getTime());
    assert.ok(row.updatedAt.getTime() > OLD.getTime());
    const { rows } = await lib.withTenant(tenantId, (tx) => tx.execute<{ n: number }>(lib.sql`select count(*)::int as n from records where id = ${id}::uuid`));
    assert.equal(rows[0].n, 1);
  });

  test("another tenant's row is out of every write's reach", async () => {
    const id = await oldEntry({ distance: 11 });
    const [other] = await lib.db.insert(lib.t.tenants).values({ name: "record-write other" }).returning({ id: lib.t.tenants.id });
    try {
      assert.equal(await lib.changeRecord(other.id, id, { distance: 12 }, "person"), null);
      assert.equal(await lib.trashRecords(other.id, runs, [id], "person"), null);
      const row = await stored(id);
      assert.deepEqual(held(row.data), { distance: 11 });
      assert.equal(row.updatedAt.getTime(), OLD.getTime());
    } finally {
      await lib.db.delete(lib.t.tenants).where(lib.eq(lib.t.tenants.id, other.id));
    }
  });

  test("a table page says when each row was last edited", async () => {
    const id = await oldEntry({ distance: 21 }, notes);
    const page = await lib.tablePage(tenantId, { id: notes, tenantId, dateFieldKey: null, fields: [] } as unknown as Parameters<Lib["tablePage"]>[1], { collection: "notes", columns: ["distance"] } as unknown as Parameters<Lib["tablePage"]>[2]);
    const row = page.rows.find((r) => r.id === id);
    assert.equal(row?.updatedAt, OLD.toISOString());
  });
});
