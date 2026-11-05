/**
 * The two routes behind the phone's Home to-do list, against Postgres:
 *  - PATCH /api/records/[id] (changeRecord, src/lib/record-change.ts): another tenant's entry is not found, only keys of
 *    the entry's own table are kept, the change merges over the stored values, the record check still applies (a value
 *    outside a select's choices is refused), a null clears a value, the date trigger recomputes occurred_at, and the
 *    table's cached record_count does not move.
 *  - GET /api/components/[id]/upcoming?after= (componentUpcomingPage, src/lib/component-data.ts; upcomingPage in
 *    src/lib/records.ts): pages of 50 in the card's order (due, then entry number) with no repeat or gap, done entries
 *    left out, a task checked off between pages skips nothing, another tenant's card or a card that is not an Upcoming
 *    one is not found.
 *
 * Built from a status-select to-do app (TODOS below: the Upcoming and Kanban To-dos template from before the widget
 * templates replaced it) through applyBlueprint, as adopting a template does.
 * Needs a real, migrated Postgres, so it is skipped unless TEST_DATABASE_URL is set (see tenant-isolation.test.ts).
 */
import { after, before, describe, test } from "node:test";
import assert from "node:assert/strict";
import type { TemplateSpec } from "@storelah/shared/templates/spec";

const url = process.env.TEST_DATABASE_URL;
const skip = url ? false : "set TEST_DATABASE_URL to a migrated throwaway Postgres to run it";
// The db client reads DATABASE_URL when it is loaded: point it at the test database first.
if (url) process.env.DATABASE_URL = url;

async function load() {
  const [{ db, withTenant }, t, drizzle, blueprint, spec, format, change, componentData] = await Promise.all([
    import("@/lib/db/client"),
    import("@/lib/db/schema"),
    import("drizzle-orm"),
    import("@/lib/ai/blueprint"),
    import("@storelah/shared/templates/spec"),
    import("@/lib/format"),
    import("@/lib/record-change"),
    import("@/lib/component-data"),
  ]);
  return { db, withTenant, t, ...drizzle, ...blueprint, ...spec, ...format, ...change, ...componentData };
}
type Lib = Awaited<ReturnType<typeof load>>;

/** A to-do table whose Upcoming card finishes a task by its status select (doneValue "done"), over a 30-day window. */
const choices = (...pairs: [string, string][]) => ({ choices: pairs.map(([value, label]) => ({ value, label })) });
const TODOS: TemplateSpec = {
  app: { name: "To-dos", slug: "todos", description: "Tasks by due date and status.", icon: "check", color: "purple", themed: true },
  collections: [
    {
      key: "tasks",
      label: "Tasks",
      description: "Something to do: what, by when, how urgent and how far along.",
      fields: [
        { key: "task", label: "Task", type: "text", description: "What needs doing", options: {} },
        { key: "due", label: "Due", type: "date", description: "Day it is due", options: {} },
        { key: "priority", label: "Priority", type: "select", description: "How urgent", options: choices(["high", "High"], ["medium", "Medium"], ["low", "Low"]) },
        { key: "status", label: "Status", type: "select", description: "Where it is", options: choices(["todo", "To do"], ["doing", "Doing"], ["done", "Done"]) },
      ],
    },
  ],
  components: [
    { type: "upcoming", version: 1, title: "Due next", config: { collection: "tasks", dateField: "due", titleField: "task", subtitleField: "priority", statusField: "status", doneValue: "done", overdueDays: 30, limit: 8 } },
    { type: "kanban", version: 1, title: "Board", config: { collection: "tasks", groupField: "status", titleField: "task", subtitleField: "priority", dateField: "due", order: "date_asc", perColumn: 5 } },
  ],
};

/** One tenant with the To-dos app: its tasks table and the ids of its Upcoming and Kanban components. */
type Todos = { tenantId: string; collectionId: string; upcomingId: string; kanbanId: string };

async function todos(lib: Lib, name: string): Promise<Todos> {
  const { db, withTenant, t, and, eq, toBlueprint, applyBlueprint } = lib;
  const [tenant] = await db.insert(t.tenants).values({ name: `record-change ${name}` }).returning({ id: t.tenants.id });
  const tenantId = tenant.id;
  const { appId } = await applyBlueprint(tenantId, "test", toBlueprint(TODOS));
  return withTenant(tenantId, async (tx) => {
    const [col] = await tx.select().from(t.collections).where(and(eq(t.collections.appId, appId), eq(t.collections.key, "tasks")));
    const comps = await tx.select().from(t.components).where(eq(t.components.appId, appId));
    const upcoming = comps.find((c) => c.type === "upcoming");
    const kanban = comps.find((c) => c.type === "kanban");
    assert.ok(col && upcoming && kanban);
    return { tenantId, collectionId: col.id, upcomingId: upcoming.id, kanbanId: kanban.id };
  });
}

async function insertTask(lib: Lib, w: Todos, data: Record<string, unknown>): Promise<string> {
  const [rec] = await lib.withTenant(w.tenantId, (tx) =>
    tx.insert(lib.t.records).values({ tenantId: w.tenantId, collectionId: w.collectionId, data, source: "form" }).returning({ id: lib.t.records.id }),
  );
  return rec.id;
}

async function stored(lib: Lib, w: Todos, id: string) {
  const [row] = await lib.withTenant(w.tenantId, (tx) => tx.select().from(lib.t.records).where(lib.eq(lib.t.records.id, id)));
  return row;
}

async function recordCount(lib: Lib, w: Todos): Promise<number> {
  const [col] = await lib.withTenant(w.tenantId, (tx) => tx.select({ n: lib.t.collections.recordCount }).from(lib.t.collections).where(lib.eq(lib.t.collections.id, w.collectionId)));
  return col.n;
}

let lib: Lib;
let a: Todos;
let b: Todos;

before(async () => {
  if (!url) return;
  lib = await load();
  a = await todos(lib, "a");
  b = await todos(lib, "b");
});

after(async () => {
  if (!lib) return;
  const ids = [a?.tenantId, b?.tenantId].filter((x): x is string => !!x);
  if (ids.length) await lib.db.delete(lib.t.tenants).where(lib.inArray(lib.t.tenants.id, ids));
  await lib.db.$client.end();
});

describe("PATCH /api/records/[id]: changeRecord", { skip }, () => {
  test("merges over the stored values, keeps only the table's own keys, and leaves record_count alone", async () => {
    const id = await insertTask(lib, a, { task: "Pay rent", due: lib.localToday(), priority: "high", status: "todo" });
    const before = await recordCount(lib, a);
    const r = await lib.changeRecord(a.tenantId, id, { status: "done", nope: "dropped" }, "person");
    assert.deepEqual(r, { ok: true, id });
    const row = await stored(lib, a, id);
    assert.deepEqual(row.data, { task: "Pay rent", due: lib.localToday(), priority: "high", status: "done" });
    assert.equal(await recordCount(lib, a), before);
  });

  test("only keys the table does not have: refused, nothing written", async () => {
    const id = await insertTask(lib, a, { task: "Call mum", status: "todo" });
    const r = await lib.changeRecord(a.tenantId, id, { nope: 1 }, "person");
    assert.equal(r?.ok, false);
    assert.deepEqual((await stored(lib, a, id)).data, { task: "Call mum", status: "todo" });
  });

  test("a value outside a select's choices is refused by the record check; the entry is unchanged", async () => {
    const id = await insertTask(lib, a, { task: "Fix tap", status: "todo" });
    const r = await lib.changeRecord(a.tenantId, id, { status: "finished" }, "person");
    assert.equal(r?.ok, false);
    assert.ok(r && !r.ok && r.errors.length > 0);
    assert.deepEqual((await stored(lib, a, id)).data, { task: "Fix tap", status: "todo" });
  });

  test("a null clears a value; clearing the only value is refused as a blank entry", async () => {
    const id = await insertTask(lib, a, { task: "Buy milk", priority: "low" });
    assert.deepEqual(await lib.changeRecord(a.tenantId, id, { priority: null }, "person"), { ok: true, id });
    // The record check stores a value not given as null (no field is mandatory).
    assert.deepEqual((await stored(lib, a, id)).data, { task: "Buy milk", due: null, priority: null, status: null });
    const blank = await lib.changeRecord(a.tenantId, id, { task: null }, "person");
    assert.equal(blank?.ok, false);
    assert.equal((await stored(lib, a, id)).data.task, "Buy milk");
  });

  test("a blank text value clears it as a null does, never stored as \"\"", async () => {
    const id = await insertTask(lib, a, { task: "Water plants", priority: "low", status: "todo" });
    assert.deepEqual(await lib.changeRecord(a.tenantId, id, { task: "" }, "person"), { ok: true, id });
    assert.deepEqual((await stored(lib, a, id)).data, { task: null, due: null, priority: "low", status: "todo" });
    // Blanking the only value left is a blank entry, refused as a null would be.
    const only = await insertTask(lib, a, { task: "Sweep" });
    const blank = await lib.changeRecord(a.tenantId, only, { task: "" }, "person");
    assert.equal(blank?.ok, false);
    assert.equal((await stored(lib, a, only)).data.task, "Sweep");
  });

  test("changing the date field recomputes occurred_at (the trigger, never the route)", async () => {
    const id = await insertTask(lib, a, { task: "Renew passport", due: "2026-01-05" });
    assert.equal((await stored(lib, a, id)).occurredAt.toISOString(), "2026-01-04T16:00:00.000Z");
    assert.deepEqual(await lib.changeRecord(a.tenantId, id, { due: "2026-03-10" }, "person"), { ok: true, id });
    assert.equal((await stored(lib, a, id)).occurredAt.toISOString(), "2026-03-09T16:00:00.000Z");
  });

  test("another tenant's entry is not found and stays as it was", async () => {
    const id = await insertTask(lib, b, { task: "B's task", status: "todo" });
    assert.equal(await lib.changeRecord(a.tenantId, id, { status: "done" }, "person"), null);
    assert.deepEqual((await stored(lib, b, id)).data, { task: "B's task", status: "todo" });
  });
});

describe("GET /api/components/[id]/upcoming: componentUpcomingPage", { skip }, () => {
  /** The open tasks of tenant B in the card's order, as the SQL should give them: [id, due, entry number]. */
  let expected: string[] = [];
  const doneIds = new Set<string>();

  before(async () => {
    if (!url) return;
    // B's tasks: 130 open over 13 days (ten share each day, so the entry number breaks the ties), plus done ones,
    // one dated before the card's 30-day window and one with no date; inserted out of order. A task with no due date
    // is placed by when it was made (occurred_at falls back to created_at, as on the web card), so it is listed too.
    const today = lib.localToday();
    const days = Array.from({ length: 13 }, (_, i) => lib.addLocalDays(today, 6 - i)); // today+6 .. today-6
    for (let round = 0; round < 10; round++) {
      for (const due of days) {
        const status = round % 3 === 0 ? undefined : "todo";
        await insertTask(lib, b, { task: `t${round}-${due}`, due, ...(status ? { status } : {}) });
        if (round % 4 === 0) {
          const d = await insertTask(lib, b, { task: `done-${round}-${due}`, due, status: "done" });
          doneIds.add(d);
        }
      }
    }
    const old = await insertTask(lib, b, { task: "long ago", due: lib.addLocalDays(today, -45), status: "todo" });
    const undated = await insertTask(lib, b, { task: "no date", status: "todo" });
    // The expected list from B's rows in JS: not done, dated on or after the window's first day, by (date, entry number).
    const from = new Date(`${lib.addLocalDays(today, -30)}T00:00:00+08:00`).getTime();
    const rows = await lib.withTenant(b.tenantId, (tx) => tx.select().from(lib.t.records).where(lib.eq(lib.t.records.collectionId, b.collectionId)));
    expected = rows
      .filter((r) => (r.data as { status?: string }).status !== "done" && r.occurredAt.getTime() >= from)
      .sort((x, y) => x.occurredAt.getTime() - y.occurredAt.getTime() || Number(x.seq) - Number(y.seq))
      .map((r) => r.id);
    assert.equal(expected.length, 132, "130 dated open tasks, the undated one and the other suite's");
    assert.ok(expected.includes(undated));
    assert.ok(!expected.includes(old));
  });

  async function walk(tenantId: string, componentId: string, between?: (rows: { id: string }[]) => Promise<void>) {
    const seen: string[] = [];
    let after: string | null = null;
    for (let page = 0; page < 10; page++) {
      const p = await lib.componentUpcomingPage(tenantId, componentId, after);
      assert.ok(p);
      seen.push(...p.rows.map((r) => r.id));
      if (!p.nextCursor) return seen;
      assert.equal(p.nextCursor, p.rows.at(-1)?.id);
      await between?.(p.rows);
      after = p.nextCursor;
    }
    assert.fail("more pages than there are entries");
  }

  test("pages of 50 in the card's order: every open task once (an undated one by when it was made), no done or out-of-window one", async () => {
    const first = await lib.componentUpcomingPage(b.tenantId, b.upcomingId);
    assert.ok(first);
    assert.equal(first.rows.length, 50);
    assert.equal(first.rows[0].total, expected.length);
    const seen = await walk(b.tenantId, b.upcomingId);
    assert.deepEqual(seen, expected);
    assert.equal(new Set(seen).size, seen.length);
    for (const id of seen) assert.ok(!doneIds.has(id));
  });

  test("checking a task off between pages skips nothing", async () => {
    const checked: string[] = [];
    const seen = await walk(b.tenantId, b.upcomingId, async (rows) => {
      // Tick off the page's last entry (the cursor itself) and an entry already shown on it.
      for (const r of [rows.at(-1)!, rows[0]]) {
        assert.deepEqual(await lib.changeRecord(b.tenantId, r.id, { status: "done" }, "person"), { ok: true, id: r.id });
        checked.push(r.id);
      }
    });
    assert.deepEqual(seen, expected);
    // Put them back for the tests after this one.
    for (const id of checked) await lib.changeRecord(b.tenantId, id, { status: "todo" }, "person");
    const again = await walk(b.tenantId, b.upcomingId);
    assert.deepEqual(again, expected);
    // And a fresh walk after they are done leaves them out.
    for (const id of checked) await lib.changeRecord(b.tenantId, id, { status: "done" }, "person");
    assert.deepEqual(await walk(b.tenantId, b.upcomingId), expected.filter((id) => !checked.includes(id)));
    for (const id of checked) await lib.changeRecord(b.tenantId, id, { status: "todo" }, "person");
  });

  test("another tenant's card, a card that is not an Upcoming one and a missing id are not found", async () => {
    assert.equal(await lib.componentUpcomingPage(a.tenantId, b.upcomingId), null);
    assert.equal(await lib.componentUpcomingPage(b.tenantId, b.kanbanId), null);
    assert.equal(await lib.componentUpcomingPage(b.tenantId, "00000000-0000-4000-8000-000000000000"), null);
    assert.equal(await lib.componentUpcomingPage(b.tenantId, "not-a-uuid"), null);
  });

  test("an `after` from another tenant gives an empty page, never their entries", async () => {
    const aTask = await insertTask(lib, a, { task: "A's", due: lib.localToday(), status: "todo" });
    const p = await lib.componentUpcomingPage(b.tenantId, b.upcomingId, aTask);
    assert.deepEqual(p, { rows: [], nextCursor: null });
    // A's own card does not list B's tasks either.
    const own = await lib.componentUpcomingPage(a.tenantId, a.upcomingId);
    assert.ok(own);
    for (const r of own.rows) assert.ok(!expected.includes(r.id));
  });
});
