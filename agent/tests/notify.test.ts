/**
 * The notification rules on Postgres (docs/architecture/notifications.md, src/lib/notify):
 *  - GET /api/home/now's body (homeNow) from an adopted To-do's rules over Lim's to-dos: overdue first, then today's by
 *    time, each app's card, matching its contract; a tick or a delete takes a line off on the next read; tomorrow's
 *    show once today's are all done; another tenant sees none of it;
 *  - from a money app's rules: a commitment on the day it leaves, and today's limit passed; its card says what was spent
 *    today (Expenses revision 11, board round 84);
 *  - the scheduled job (notifyTenant, runNotifyTick) writes each notice once, by its dedupe key: To-do's 08:00 line
 *    "4 due today" and the money app's threshold, nothing before 08:00 or in quiet hours, nothing again on a second
 *    run, and the line reads as its rule worded it in Notifications.
 *
 * Needs a real, migrated Postgres, so it is skipped unless TEST_DATABASE_URL is set (see tenant-isolation.test.ts).
 */
import { after, before, describe, test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { Value } from "@sinclair/typebox/value";
import { HomeNowResponse } from "@storelah/shared/api/contracts";
import type { TemplateSpec } from "@storelah/shared/templates/spec";
import { EXPENSES_CARD, EXPENSES_NOTIFY } from "@storelah/shared/templates/expenses";
import { TO_DO_SPEC } from "@storelah/shared/templates/todo";
import { limSample, TO_DO_TODAY } from "@storelah/shared/templates/todo-sample";

const url = process.env.TEST_DATABASE_URL;
const skip = url ? false : "set TEST_DATABASE_URL to a migrated throwaway Postgres to run it";
// The db client reads DATABASE_URL when it is loaded: point it at the test database first.
if (url) process.env.DATABASE_URL = url;

const TODAY = TO_DO_TODAY;
const MORNING = { date: TODAY, time: "09:41" };

async function load() {
  const [client, t, drizzle, apps, templates, change, trash, rows, engine, now, tick, page] = await Promise.all([
    import("@/lib/db/client"),
    import("@/lib/db/schema"),
    import("drizzle-orm"),
    import("@/lib/apps"),
    import("@/lib/templates/templates"),
    import("@/lib/record-change"),
    import("@/lib/record-trash"),
    import("./fixtures/storelah-row"),
    import("./fixtures/engine-app"),
    import("@/lib/notify/now"),
    import("@/lib/notify/tick"),
    import("@/lib/notifications-page"),
  ]);
  return { ...client, t, ...drizzle, ...apps, ...templates, ...change, ...trash, ...rows, ...engine, ...now, ...tick, ...page };
}
type Lib = Awaited<ReturnType<typeof load>>;

/** To-do as the seed publishes it: its spec carries its rules and its card (revision 4). */
const TODO_WITH_RULES: TemplateSpec = TO_DO_SPEC;

describe("notification rules", { skip }, () => {
  let lib: Lib;
  const tenants: string[] = [];
  const slug = `test-notify-todo-${randomUUID().slice(0, 8)}`;

  before(async () => {
    lib = await load();
    await lib.storelahRow(slug, TODO_WITH_RULES, { name: "To-do" });
  });

  after(async () => {
    if (tenants.length) await lib.db.delete(lib.t.tenants).where(lib.inArray(lib.t.tenants.id, tenants));
    await lib.dropStorelahRows([slug]);
    await lib.pool.end();
  });

  const tenant = async () => {
    const [{ id }] = await lib.db.insert(lib.t.tenants).values({ name: "notify test" }).returning({ id: lib.t.tenants.id });
    tenants.push(id);
    return id;
  };

  /** A tenant of its own with To-do adopted and Lim's to-dos in its lists, by what each is. */
  const todo = async () => {
    const tenantId = await tenant();
    await lib.storelahRow(slug, TODO_WITH_RULES, { name: "To-do" });
    const made = await lib.adoptTemplate(tenantId, slug);
    assert.ok(made.ok, made.ok ? "" : made.errors.join("; "));
    const bundle = (await lib.getAppBundle(tenantId, made.value.slug))!;
    const table = (key: string) => bundle.collections.find((c) => c.key === key)!.id;
    const ids = new Map<string, { id: string; table: string }>();
    const lim = limSample(TODAY);
    for (const list of ["work", "personal"] as const) {
      const inserted = await lib.withTenant(tenantId, (tx) =>
        tx
          .insert(lib.t.records)
          .values(lim[list].rows.map((data) => ({ tenantId, collectionId: table(list), data, source: "form" })))
          .returning({ id: lib.t.records.id, data: lib.t.records.data }),
      );
      for (const r of inserted) ids.set(String(r.data.what), { id: r.id, table: table(list) });
    }
    return { tenantId, slug: made.value.slug, appId: bundle.app.id, ids };
  };

  /** A money app (Rent RM 750 on the 1st, RM 3,300 Salary on the 25th) given Expenses' rules and card. */
  const money = async (today = TODAY) => {
    const tenantId = await tenant();
    const app = await lib.makeEngineApp(tenantId, today);
    await lib.withTenant(tenantId, (tx) =>
      tx
        .update(lib.t.apps)
        .set({ config: lib.sql`${lib.t.apps.config} || ${JSON.stringify({ notify: EXPENSES_NOTIFY, layout: { home: { card: EXPENSES_CARD } } })}::jsonb` })
        .where(lib.eq(lib.t.apps.id, app.appId)),
    );
    return { tenantId, app };
  };
  const spend = (tenantId: string, collectionId: string, amount: number, date = TODAY) =>
    lib.withTenant(tenantId, (tx) => tx.insert(lib.t.records).values({ tenantId, collectionId, data: { item: "Shoes", amount, category: "shopping", date }, source: "form" }));

  const lines = (body: Awaited<ReturnType<Lib["homeNow"]>>) => body.entries.map((e) => [e.appName, e.when, e.subject, e.detail]);
  const stored = (tenantId: string) =>
    lib.db.select({ kind: lib.t.notices.kind, payload: lib.t.notices.payload, key: lib.t.notices.dedupeKey, actor: lib.t.notices.actor }).from(lib.t.notices).where(lib.eq(lib.t.notices.tenantId, tenantId));

  test("Home's list from To-do's rules: overdue first, then today's by time, and its card", async () => {
    const to = await todo();
    const body = await lib.homeNow(to.tenantId, MORNING);
    assert.ok(Value.Check(HomeNowResponse, body), [...Value.Errors(HomeNowResponse, body)].map((e) => `${e.path}: ${e.message}`).join("\n"));
    assert.equal(body.day, TODAY);
    assert.deepEqual(lines(body), [
      ["To-do", "13 Nov", "Fix the login bug on Android", "Work"],
      ["To-do", "8 pm", "Review the pricing deck", "Work"],
      ["To-do", "8 pm", "Call Mum", "Personal"],
      ["To-do", "9 pm", "Plan the week", "Work"],
      ["To-do", "Today", "Buy groceries", "Personal"],
    ]);
    const first = body.entries[0];
    assert.deepEqual([first.late, first.emoji, first.appSlug, first.recordId, first.doneField], [true, "📝", to.slug, to.ids.get("Fix the login bug on Android")!.id, "done"]);
    assert.deepEqual(body.cards, [{ appSlug: to.slug, appName: "To-do", templateSlug: slug, figure: "4", caption: "due today", pill: "1 overdue" }]);
  });

  test("an app whose reads fail holds nothing, and its card shows only its name, never figures it didn't read", async () => {
    const to = await todo();
    const work = to.ids.get("Fix the login bug on Android")!.table;
    await lib.withTenant(to.tenantId, (tx) => tx.update(lib.t.collections).set({ key: "gone" }).where(lib.eq(lib.t.collections.id, work)));
    const body = await lib.homeNow(to.tenantId, MORNING);
    assert.deepEqual(body.entries, []);
    assert.deepEqual(body.cards, [{ appSlug: to.slug, appName: "To-do", templateSlug: slug, figure: null, caption: null, pill: null }]);
  });

  test("a tick or a delete anywhere takes its line off; once today's are done, tomorrow's show", async () => {
    const to = await todo();
    const bug = to.ids.get("Fix the login bug on Android")!;
    assert.deepEqual(await lib.changeRecord(to.tenantId, bug.id, { done: true }, "person", { userId: "u", intent: "tick" }), { ok: true, id: bug.id });
    const deck = to.ids.get("Review the pricing deck")!;
    assert.ok(await lib.trashRecords(to.tenantId, deck.table, [deck.id], "person"));
    let body = await lib.homeNow(to.tenantId, MORNING);
    assert.deepEqual(body.entries.map((e) => e.subject), ["Call Mum", "Plan the week", "Buy groceries"]);
    assert.deepEqual(body.cards[0].pill, "Nothing overdue");

    for (const what of ["Call Mum", "Plan the week", "Buy groceries"]) await lib.changeRecord(to.tenantId, to.ids.get(what)!.id, { done: true }, "person");
    body = await lib.homeNow(to.tenantId, MORNING);
    assert.deepEqual(lines(body), [
      ["To-do", "Tomorrow, 10 am", "Standup", "Work"],
      ["To-do", "Tomorrow, 2 pm", "Design review with Mei", "Work"],
      ["To-do", "Tomorrow", "Collect parcel at Pos Laju", "Personal"],
    ]);
    assert.equal(body.cards[0].figure, "0");
  });

  test("another tenant sees none of it", async () => {
    await todo();
    const other = await tenant();
    assert.deepEqual(await lib.homeNow(other, MORNING), { day: TODAY, entries: [], cards: [] });
  });

  test("a money app's rules: a commitment on the day it leaves, today's limit passed, and its card", async () => {
    const onFirst = await money("2026-12-01");
    const body = await lib.homeNow(onFirst.tenantId, { date: "2026-12-01", time: "09:00" });
    assert.deepEqual(lines(body).filter(([, , subject]) => subject.startsWith("Rent")), [["Expenses", "Today", "Rent RM 750", "Leaves today"]]);
    assert.equal(body.entries.find((e) => e.rule === "leaving")!.emoji, "💸");

    const m = await money();
    const calm = await lib.homeNow(m.tenantId, MORNING);
    assert.equal(calm.entries.some((e) => e.rule === "over_today"), false);
    assert.match(calm.cards[0].figure ?? "", /^RM [\d,]+(\.\d{2})?$/);
    await spend(m.tenantId, m.app.tables.spending, 500);
    const over = await lib.homeNow(m.tenantId, MORNING);
    const line = over.entries.find((e) => e.rule === "over_today")!;
    assert.deepEqual([line.when, line.subject, line.late, line.recordId], ["Today", "Over today's limit", false, null]);
    assert.match(line.detail, /^RM 500 spent of RM \d+$/);
    assert.deepEqual([over.cards[0].figure, over.cards[0].caption], ["RM 500", "spent today"]);
  });

  test("the job writes To-do's 08:00 line once, never before 08:00 or in quiet hours, and Notifications reads it", async () => {
    const to = await todo();
    assert.deepEqual(await lib.notifyTenant(to.tenantId, { date: TODAY, time: "07:30" }), []);
    assert.equal(await lib.runNotifyTick({ date: TODAY, time: "23:00" }, { tenantId: to.tenantId }), 0);
    assert.deepEqual(await stored(to.tenantId), []);

    const pushed: string[] = [];
    const first = await lib.notifyTenant(to.tenantId, { date: TODAY, time: "08:00" }, async (n) => void pushed.push(n.text));
    assert.ok(first !== "busy");
    assert.deepEqual(first.map((n) => [n.kind, n.text]), [["reminder", "4 due today"]]);
    assert.deepEqual(pushed, ["4 due today"]);
    // Again later that day, and from the tick: nothing new.
    assert.deepEqual(await lib.notifyTenant(to.tenantId, { date: TODAY, time: "12:00" }), []);
    assert.equal(await lib.runNotifyTick({ date: TODAY, time: "12:05" }, { tenantId: to.tenantId }), 0);
    assert.deepEqual(await stored(to.tenantId), [{ kind: "reminder", payload: { rule: "today", text: "4 due today" }, key: "notify:today:all:2026-11-15", actor: "app" }]);

    const feed = await lib.notificationsPage(to.tenantId);
    const row = feed.rows.find((r) => r.type === "notice")!;
    assert.ok(row.type === "notice");
    assert.deepEqual([row.kind, row.text, row.appName], ["reminder", "4 due today", "To-do"]);
  });

  test("the job's run finds the tenant and writes a money app's threshold once a day it's crossed, and nothing while it isn't", async () => {
    const m = await money();
    assert.equal(await lib.runNotifyTick(MORNING, { tenantId: m.tenantId }), 0);
    await spend(m.tenantId, m.app.tables.spending, 500);
    assert.deepEqual(await lib.notifyTenants({ tenantId: m.tenantId }), [m.tenantId]);
    assert.equal(await lib.runNotifyTick(MORNING, { tenantId: m.tenantId }), 1);
    const [line] = await stored(m.tenantId);
    assert.equal(line.kind, "threshold");
    assert.match(String(line.payload.text), /^You're RM [\d,]+(\.\d{2})? over today's limit\.$/);
    assert.equal(await lib.runNotifyTick({ date: TODAY, time: "18:00" }, { tenantId: m.tenantId }), 0);
    assert.deepEqual((await stored(m.tenantId)).map((n) => n.key), ["notify:over_today:all:2026-11-15"]);
  });

  test("the caps hold through the database: an app that stored 3 today stores no more", async () => {
    const to = await todo();
    await lib.withTenant(
      to.tenantId,
      (tx) => tx.insert(lib.t.notices).values(["a", "b", "c"].map((k) => ({ tenantId: to.tenantId, appId: to.appId, kind: "reminder" as const, payload: { text: k }, actor: "app", dedupeKey: `notify:x:${k}` }))),
      { actor: "app" },
    );
    assert.deepEqual(await lib.notifyTenant(to.tenantId, { date: TODAY, time: "08:00" }), []);
    assert.equal((await stored(to.tenantId)).length, 3);
  });
});
