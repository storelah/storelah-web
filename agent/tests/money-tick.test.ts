/**
 * The payday job on Postgres (src/lib/money/tick.ts) over the engine app fixture, and the Notifications list it feeds
 * (src/lib/notifications-page.ts): catch-up oldest first, two ticks at once, a stop and a move landed between two
 * paydays, a move then a tick, a restore after a tick, a full table, a held source fixed by a command, today's figures
 * before and after, and each row's line at the live row's date as the list pages.
 *
 * Needs a real, migrated Postgres, so it is skipped unless TEST_DATABASE_URL is set (see tenant-isolation.test.ts).
 */
import { after, before, describe, test } from "node:test";
import assert from "node:assert/strict";
import { Value } from "@sinclair/typebox/value";
import { NotificationsPage } from "@storelah/shared/api/contracts";
import { audit } from "@storelah/shared/money/audit";
import { moveBounds, type CommandFacts } from "@storelah/shared/money/commands";
import { today as figures } from "@storelah/shared/money/values";
import type { EngineApp } from "./fixtures/engine-app";

const url = process.env.TEST_DATABASE_URL;
const skip = url ? false : "set TEST_DATABASE_URL to a migrated throwaway Postgres to run it";
// The db client reads DATABASE_URL when it is loaded: point it at the test database first.
if (url) process.env.DATABASE_URL = url;

/** The fixture is made on this day: Salary's next row is due on 25 Nov. */
const MADE = "2026-11-15";
/** Three paydays later than that: 25 Nov, 25 Dec and 25 Jan. */
const LATER = "2027-01-26";

async function load() {
  const [client, t, drizzle, store, tick, fixture, page, limits] = await Promise.all([
    import("@/lib/db/client"),
    import("@/lib/db/schema"),
    import("drizzle-orm"),
    import("@/lib/money/store"),
    import("@/lib/money/tick"),
    import("./fixtures/engine-app"),
    import("@/lib/notifications-page"),
    import("@/lib/limits"),
  ]);
  return { ...client, t, ...drizzle, ...store, ...tick, ...fixture, ...page, ...limits };
}
type Lib = Awaited<ReturnType<typeof load>>;

describe("the payday job", { skip }, () => {
  let lib: Lib;
  const tenants: string[] = [];

  before(async () => {
    lib = await load();
  });

  after(async () => {
    if (tenants.length) await lib.db.delete(lib.t.tenants).where(lib.inArray(lib.t.tenants.id, tenants));
    await lib.pool.end();
  });

  /** A tenant of its own for each test, so one test's app never shows in another's list. */
  const fresh = async () => {
    const [{ id }] = await lib.db.insert(lib.t.tenants).values({ name: "money tick test" }).returning({ id: lib.t.tenants.id });
    tenants.push(id);
    return { tenantId: id, app: await lib.makeEngineApp(id, MADE) };
  };
  const facts = async (tenantId: string, app: EngineApp, today = LATER): Promise<CommandFacts> => (await lib.loadMoney(tenantId, app.slug, today))!;
  const tick = (tenantId: string, app: EngineApp, today = LATER, between?: () => Promise<void>) => lib.tickApp(tenantId, app.appId, { today, between });
  /** What a command said, without the rows it touched, which data-rows.test.ts reads. */
  const said = (outcome: Awaited<ReturnType<Lib["runCommand"]>>) => {
    if (!outcome?.ok) return outcome;
    const { rows, ...rest } = outcome;
    void rows;
    return rest;
  };
  const run = (tenantId: string, app: EngineApp, command: Parameters<Lib["runCommand"]>[2], today = LATER) => lib.runCommand(tenantId, app.slug, command, "person", today).then(said);
  /** The rows the job added after the fixture's two, oldest natural date first, as [date, natural]. */
  const posted = (f: CommandFacts, app: EngineApp) => {
    const old = new Set(app.salaryRows.map((r) => r.id));
    return f.postings
      .filter((p) => p.kind === "repeat" && !old.has(p.recordId))
      .map((p) => [f.moneyIn.find((r) => r.id === p.recordId)?.date, p.natural])
      .sort((a, b) => String(a[1]).localeCompare(String(b[1])));
  };
  const source = async (app: EngineApp) => {
    const [row] = await lib.db.select().from(lib.t.repeatSources).where(lib.eq(lib.t.repeatSources.id, app.salaryId));
    return row;
  };
  const notices = (app: EngineApp) => lib.db.select().from(lib.t.notices).where(lib.eq(lib.t.notices.appId, app.appId));

  test("catches up a payday at a time, oldest first, each with its posting, its notice and the cursor on", async () => {
    const { tenantId, app } = await fresh();
    assert.deepEqual(await tick(tenantId, app), { posted: 3, busy: false });
    const f = await facts(tenantId, app);
    assert.deepEqual(posted(f, app), [
      ["2026-11-25", "2026-11-25"],
      ["2026-12-25", "2026-12-25"],
      ["2027-01-25", "2027-01-25"],
    ]);
    assert.deepEqual(audit(f), []);
    const s = await source(app);
    assert.deepEqual([s.nextNatural, s.nextDue, s.heldReason, s.attempts], ["2027-02-25", "2027-02-25", null, 0]);
    const lines = await notices(app);
    assert.deepEqual(lines.map((n) => [n.kind, n.actor]), [["row_added", "app"], ["row_added", "app"], ["row_added", "app"]]);
    // Each one's row came from the app, and a second run has nothing to do.
    const rows = await lib.db.select({ source: lib.t.records.source }).from(lib.t.records).where(lib.inArray(lib.t.records.id, lines.map((n) => n.recordId!)));
    assert.deepEqual(rows.map((r) => r.source), ["app", "app", "app"]);
    assert.deepEqual(await tick(tenantId, app), { posted: 0, busy: false });
  });

  test("today's figures are the same before and after a payday is posted", async () => {
    const { tenantId, app } = await fresh();
    const payday = "2026-11-25";
    const before = figures(await facts(tenantId, app, payday));
    await tick(tenantId, app, payday);
    const after = await facts(tenantId, app, payday);
    assert.equal(posted(after, app).length, 1);
    assert.deepEqual(figures(after), before);
  });

  test("two ticks at once post each payday once", async () => {
    const { tenantId, app } = await fresh();
    const [a, b] = await Promise.all([tick(tenantId, app), tick(tenantId, app)]);
    assert.ok(a.posted + b.posted <= 3);
    // One may have found the other holding the app and left it; a third run finishes whatever is left.
    await tick(tenantId, app);
    assert.equal(posted(await facts(tenantId, app), app).length, 3);
    assert.equal((await notices(app)).length, 3);
  });

  test("a stop landed between two paydays is seen by the next one", async () => {
    const { tenantId, app } = await fresh();
    let once = false;
    await tick(tenantId, app, LATER, async () => {
      if (once) return;
      once = true;
      assert.deepEqual(await run(tenantId, app, { kind: "stopSource", sourceId: app.salaryId, last: "2026-11-25" }), { ok: true, changed: true });
    });
    assert.deepEqual(posted(await facts(tenantId, app), app), [["2026-11-25", "2026-11-25"]]);
    assert.equal((await source(app)).nextDue, null);
  });

  test("a move landed between two paydays dates the next row where its month now starts", async () => {
    const { tenantId, app } = await fresh();
    let moved = "";
    await tick(tenantId, app, LATER, async () => {
      if (moved) return;
      // Pay month 3 is the one that starts on 25 Dec.
      moved = moveBounds(await facts(tenantId, app), 3).first;
      assert.notEqual(moved, "2026-12-25");
      assert.deepEqual(await run(tenantId, app, { kind: "moveStart", pm: 3, date: moved }), { ok: true, changed: true });
    });
    const f = await facts(tenantId, app);
    assert.deepEqual(posted(f, app), [
      ["2026-11-25", "2026-11-25"],
      [moved, "2026-12-25"],
      ["2027-01-25", "2027-01-25"],
    ]);
    assert.deepEqual(audit(f), []);
  });

  test("a start moved earlier posts its row on the moved day, before its natural date", async () => {
    const { tenantId, app } = await fresh();
    const day = moveBounds(await facts(tenantId, app, MADE), 2).first;
    assert.ok(day < "2026-11-25");
    assert.deepEqual(await run(tenantId, app, { kind: "moveStart", pm: 2, date: day }, MADE), { ok: true, changed: true });
    assert.equal((await source(app)).nextDue, day);
    assert.deepEqual(await tick(tenantId, app, day), { posted: 1, busy: false });
    const f = await facts(tenantId, app, day);
    assert.deepEqual(posted(f, app), [[day, "2026-11-25"]]);
    assert.deepEqual(audit(f), []);
  });

  test("a row deleted before a payday comes back after it", async () => {
    const { tenantId, app } = await fresh();
    const gone = await run(tenantId, app, { kind: "deleteRow", table: "commitments", id: app.rentId }, MADE);
    assert.ok(gone?.ok && gone.changed);
    await tick(tenantId, app);
    assert.ok(!(await facts(tenantId, app)).commitments.some((c) => c.id === app.rentId));
    const back = await run(tenantId, app, { kind: "restoreRow", table: "commitments", id: app.rentId });
    assert.deepEqual(back, { ok: true, changed: true });
    const f = await facts(tenantId, app);
    assert.ok(f.commitments.some((c) => c.id === app.rentId));
    assert.equal(posted(f, app).length, 3);
    assert.deepEqual(audit(f), []);
  });

  test("a full table holds the payday for an hour with one notice, and the retry catches up", async () => {
    const { tenantId, app } = await fresh();
    const full = (count: number) => lib.db.update(lib.t.collections).set({ recordCount: count }).where(lib.eq(lib.t.collections.id, app.tables.moneyIn));
    await full(lib.MAX_ROWS_PER_TABLE);
    assert.deepEqual(await tick(tenantId, app), { posted: 0, busy: false });
    const held = await source(app);
    assert.equal(held.heldReason, "table_full");
    assert.ok(held.retryAt && held.retryAt.getTime() > Date.now() + 50 * 60_000);
    assert.equal(posted(await facts(tenantId, app), app).length, 0);
    // Held, a run leaves it alone and says nothing more.
    await tick(tenantId, app);
    const lines = await notices(app);
    assert.deepEqual(lines.map((n) => [n.kind, n.payload]), [["source_held", { what: "Salary", reason: "table_full", table: "Money in" }]]);
    const page = await lib.notificationsPage(tenantId);
    assert.equal(page.rows.find((r) => r.type === "notice")?.type === "notice" && page.rows.find((r) => r.type === "notice")!.text, "Money in is full. Salary wasn't added.");
    // An hour on, with room again.
    await full(2);
    await lib.db.update(lib.t.repeatSources).set({ retryAt: new Date(Date.now() - 1000) }).where(lib.eq(lib.t.repeatSources.id, app.salaryId));
    assert.deepEqual(await tick(tenantId, app), { posted: 3, busy: false });
    assert.deepEqual((await posted(await facts(tenantId, app), app)).map((r) => r[1]), ["2026-11-25", "2026-12-25", "2027-01-25"]);
    const s = await source(app);
    assert.deepEqual([s.heldReason, s.retryAt], [null, null]);
  });

  test("a source that fails the audit is held, and once a command puts it right, catches up oldest first", async () => {
    const { tenantId, app } = await fresh();
    const s0 = await source(app);
    // Two steps on one date: nothing should build on that.
    await lib.db.update(lib.t.repeatSources).set({ steps: [...s0.steps, s0.steps[0]] }).where(lib.eq(lib.t.repeatSources.id, app.salaryId));
    assert.deepEqual(await tick(tenantId, app), { posted: 0, busy: false });
    assert.equal((await source(app)).heldReason, "audit_failed");
    const lines = await notices(app);
    assert.deepEqual(lines.map((n) => [n.kind, n.payload, n.dedupeKey]), [["source_held", { what: "Salary", reason: "audit_failed" }, `audit_failed:${app.salaryId}:2026-11-25`]]);
    assert.equal((await lib.notificationsPage(tenantId)).rows.map((r) => (r.type === "notice" ? r.text : ""))[0], "Salary wasn't added. We'll try again.");
    // While it's wrong, a command that leaves it wrong is refused, and the hold stays.
    const refused = await run(tenantId, app, { kind: "changeSave", from: "2027-02-25", save: 25_000 });
    assert.equal(refused?.ok, false);
    assert.equal((await source(app)).heldReason, "audit_failed");
    // Put right, a command passes the audit and lifts the hold, and the next run catches up.
    await lib.db.update(lib.t.repeatSources).set({ steps: s0.steps }).where(lib.eq(lib.t.repeatSources.id, app.salaryId));
    assert.deepEqual(await run(tenantId, app, { kind: "changeSave", from: "2027-02-25", save: 25_000 }), { ok: true, changed: true });
    assert.deepEqual([(await source(app)).heldReason, (await source(app)).retryAt], [null, null]);
    assert.deepEqual(await tick(tenantId, app), { posted: 3, busy: false });
    assert.deepEqual(posted(await facts(tenantId, app), app).map((r) => r[1]), ["2026-11-25", "2026-12-25", "2027-01-25"]);
  });

  test("the scan finds an app with a payday due, and a run posts it", async () => {
    const { tenantId, app } = await fresh();
    assert.deepEqual(await lib.dueApps(MADE, { tenantId }), []);
    assert.deepEqual(await lib.dueApps(LATER, { tenantId }), [{ tenantId, appId: app.appId }]);
    assert.equal(await lib.runMoneyTick(LATER, { tenantId }), 3);
    assert.deepEqual(await lib.dueApps(LATER, { tenantId }), []);
  });

  test("a run goes on reading due apps until none are left, past one read's worth", async () => {
    const { tenantId } = await fresh();
    await lib.makeEngineApp(tenantId, MADE);
    await lib.makeEngineApp(tenantId, MADE);
    // Two at a time: three apps take two reads in the one run.
    assert.equal(await lib.runMoneyTick(LATER, { tenantId, batch: 2 }), 9);
    assert.deepEqual(await lib.dueApps(LATER, { tenantId }), []);
  });

  test("Notifications lists each row's line at the live row's date, merged with captures, and pages through it", async () => {
    const { tenantId, app } = await fresh();
    await lib.db.insert(lib.t.captures).values({ tenantId, kind: "text", status: "saved", transcript: "nasi lemak 14", createdAt: new Date("2026-12-01T04:00:00Z") });
    await tick(tenantId, app);
    const first = await lib.notificationsPage(tenantId);
    // As the route sends it.
    const wire = JSON.parse(JSON.stringify(first));
    assert.ok(Value.Check(NotificationsPage, wire), [...Value.Errors(NotificationsPage, wire)].map((e) => `${e.path}: ${e.message}`).join("\n"));
    assert.equal(first.unsaved, 0);
    const said = (rows: typeof first.rows) => rows.map((r) => (r.type === "notice" ? `${r.text} ${r.date}` : `capture ${r.transcript}`));
    assert.deepEqual(said(first.rows), ["RM 3,300 Salary added 2027-01-25", "RM 3,300 Salary added 2026-12-25", "capture nasi lemak 14", "RM 3,300 Salary added 2026-11-25"]);

    // Moving the pay month under way takes its row, and its line follows.
    const moved = moveBounds(await facts(tenantId, app), 4).first;
    assert.deepEqual(await run(tenantId, app, { kind: "moveStart", pm: 4, date: moved }), { ok: true, changed: true });
    const after = await lib.notificationsPage(tenantId);
    const line = after.rows.find((r) => r.type === "notice" && r.date === moved);
    assert.ok(line && line.type === "notice" && line.text === "RM 3,300 Salary added");
    assert.equal(line.shownAt.slice(0, 10) <= moved, true);

    // Two at a time, every row once, in the same order.
    const seen: string[] = [];
    let cursor: string | null = null;
    do {
      const p: Awaited<ReturnType<Lib["notificationsPage"]>> = await lib.notificationsPage(tenantId, { cursor, limit: 2 });
      seen.push(...p.rows.map((r) => r.id));
      assert.equal(p.unsaved === undefined, cursor !== null);
      cursor = p.nextCursor;
    } while (cursor);
    assert.deepEqual(seen, after.rows.map((r) => r.id));
  });
});
