/**
 * What a widget reads from the database (src/lib/widget-data.ts, the web view's `load` and so GET /api/apps/[slug]/data)
 * for the three widget templates (Finance, To-do list, Exercise), on entries written relative to today:
 *  - the figures each kind returns (the last 7 days' spend, open to-dos soonest first with their due time, done ones
 *    after, each lift's best weight on the first day it was reached, "N exercises" per workout day);
 *  - the same data as the template preview computes in memory from the same entries (previewWidget), where the two are
 *    meant to agree;
 *  - a to-do ticked off and back (src/lib/record-change.ts, PATCH /api/records/[id], with records/mark-done.ts's patches):
 *    merged and checked, another tenant's is not found.
 *
 * Needs a real, migrated Postgres, so it is skipped unless TEST_DATABASE_URL is set (see tenant-isolation.test.ts).
 */
import { after, before, describe, test } from "node:test";
import assert from "node:assert/strict";
import type { WidgetConfig } from "@storelah/shared/registry/types/widget";
import type { SampleRow } from "@storelah/shared/templates/sample";
import type { WidgetData } from "@storelah/shared/widgets/data";
import type { AppBundle } from "@/lib/apps";

const url = process.env.TEST_DATABASE_URL;
const skip = url ? false : "set TEST_DATABASE_URL to a migrated throwaway Postgres to run it";
// The db client reads DATABASE_URL when it is loaded: point it at the test database first.
if (url) process.env.DATABASE_URL = url;

async function load() {
  const [client, t, drizzle, apps, blueprint, spec, defaults, widgets, change, markDone, format, preview] = await Promise.all([
    import("@/lib/db/client"),
    import("@/lib/db/schema"),
    import("drizzle-orm"),
    import("@/lib/apps"),
    import("@/lib/ai/blueprint"),
    import("@/lib/templates/spec"),
    import("@/lib/templates/defaults"),
    import("@/lib/widget-data"),
    import("@/lib/record-change"),
    import("@storelah/shared/records/mark-done"),
    import("@/lib/format"),
    import("@storelah/shared/templates/preview-data"),
  ]);
  const records = await import("@/lib/records");
  return {
    ...client,
    t,
    ...drizzle,
    ...apps,
    ...blueprint,
    ...spec,
    ...defaults,
    ...widgets,
    ...change,
    ...markDone,
    ...format,
    ...preview,
    relatedDayCounts: records.relatedDayCounts,
  };
}

type Lib = Awaited<ReturnType<typeof load>>;

describe("widget data for the three widget templates", { skip }, () => {
  let lib: Lib;
  const tenantIds: string[] = [];
  const bundles = new Map<string, AppBundle>();
  const rows = new Map<string, Record<string, SampleRow[]>>();
  let today: string;
  const day = (n: number) => lib.addLocalDays(today, n);
  const at = (n: number, hhmm: string) => `${day(n)}T${hhmm}:00+08:00`;

  before(async () => {
    lib = await load();
    today = lib.localToday();
    const { db, t, withTenant, and, eq } = lib;
    for (const name of ["a", "b"]) {
      const [tenant] = await db.insert(t.tenants).values({ name: `widget-data ${name}` }).returning({ id: t.tenants.id });
      tenantIds.push(tenant.id);
    }
    rows.set("personal-finance", {
      expenses: [
        { date: day(-10), item: "Rent share", amount: 900, category: "bills", payment: "online_banking" },
        { date: day(-3), item: "Groceries", amount: 150, category: "shopping", payment: "card" },
        { date: day(-1), item: "Grab", amount: 20, category: "transport", payment: "ewallet" },
        { date: today, item: "Lunch", amount: 12.5, category: "food", payment: "cash" },
      ],
    });
    rows.set("todo-list", {
      tasks: [
        { title: "Pay the TNB bill", due: at(-2, "09:00"), done: false },
        { title: "Call the bank", due: at(0, "18:00"), done: false },
        { title: "Book the dentist", due: at(1, "10:30"), done: false },
        { title: "Fix the tap", done: false },
        { title: "Send the invoice", due: at(-1, "12:00"), done: true, done_at: at(0, "08:15") },
      ],
    });
    rows.set("exercise", {
      workouts: [
        { date: day(-5), name: "Push day", muscle_group: "chest", duration: 55 },
        { date: day(-2), name: "Leg day", muscle_group: "legs", duration: 60 },
        { date: today, name: "Morning run", muscle_group: "cardio", duration: 30 },
      ],
      lifts: [
        { date: day(-5), exercise: "Bench press", sets: 4, reps: 8, weight: 60, workout: "Push day" },
        { date: day(-2), exercise: "Squat", sets: 5, reps: 5, weight: 100, workout: "Leg day" },
        { date: day(-2), exercise: "Bench press", sets: 3, reps: 5, weight: 60, workout: "Leg day" },
        { date: today, exercise: "Deadlift", sets: 3, reps: 5, weight: 120, workout: "Morning run" },
        { date: today, exercise: "Bench press", sets: 3, reps: 8, weight: 55, workout: "Morning run" },
        { date: today, exercise: "Squat", sets: 3, reps: 8, weight: 90, workout: "Morning run" },
      ],
    });
    for (const [slug, data] of rows) {
      const d = lib.DEFAULT_TEMPLATES.find((x) => x.slug === slug);
      assert.ok(d, slug);
      const app = await lib.applyBlueprint(tenantIds[0], "test", lib.toBlueprint(d.spec));
      await withTenant(tenantIds[0], async (tx) => {
        const cols = await tx.select().from(t.collections).where(and(eq(t.collections.tenantId, tenantIds[0]), eq(t.collections.appId, app.appId)));
        for (const col of cols) {
          // One at a time, so the entry numbers follow the list (the preview numbers them the same way).
          for (const r of data[col.key] ?? []) await tx.insert(t.records).values({ tenantId: tenantIds[0], collectionId: col.id, data: r, source: "form" });
        }
      });
      const bundle = await lib.getAppBundle(tenantIds[0], app.slug);
      assert.ok(bundle);
      bundles.set(slug, bundle);
    }
  });

  after(async () => {
    if (!lib) return;
    const { db, t, inArray, pool } = lib;
    if (tenantIds.length) await db.delete(t.tenants).where(inArray(t.tenants.id, tenantIds));
    await pool.end();
  });

  const widgetsOf = (slug: string) => bundles.get(slug)!.components.filter((c) => c.type === "widget");
  async function read(slug: string, title: string): Promise<{ data: WidgetData; cfg: WidgetConfig }> {
    const bundle = bundles.get(slug)!;
    const comp = widgetsOf(slug).find((c) => c.title === title);
    assert.ok(comp, `${slug}: ${title}`);
    const cfg = comp.config as WidgetConfig;
    const col = bundle.collections.find((c) => c.key === cfg.collection)!;
    const related = (key: string) => {
      const other = bundle.collections.find((c) => c.key === key);
      return other ? { col: other, filters: [] } : undefined;
    };
    return { data: await lib.widgetData({ tenantId: tenantIds[0], col, config: cfg, filters: [], today, related }), cfg };
  }
  const byDay = <T extends { day: string }>(list: T[]) => [...list].sort((a, b) => a.day.localeCompare(b.day));

  test("Finance: the last 7 days' spend by day, and the month's total against last month's", async () => {
    const { data } = await read("personal-finance", "Last 7 days");
    assert.equal(data.kind, "daily_bars");
    if (data.kind !== "daily_bars") return;
    assert.deepEqual(
      byDay(data.days).map((d) => [d.day, d.value]),
      [
        [day(-3), 150],
        [day(-1), 20],
        [day(0), 12.5],
      ],
    );
    const total = (await read("personal-finance", "Spent this month")).data;
    assert.equal(total.kind, "total");
    if (total.kind !== "total") return;
    const inMonth = rows.get("personal-finance")!.expenses.filter((r) => String(r.date) >= total.range.from && String(r.date) < total.range.to);
    assert.equal(total.value, inMonth.reduce((s, r) => s + Number(r.amount), 0));
    assert.equal(total.count, inMonth.length);
    assert.equal(typeof total.previous, "number");
  });

  test("To-do: open ones soonest due first with their time, no due date last; the done one after with its raw done time", async () => {
    const { data } = await read("todo-list", "Tasks");
    assert.equal(data.kind, "item_board");
    if (data.kind !== "item_board") return;
    assert.deepEqual(
      data.items.map((i) => [i.title, i.due, i.time, i.done]),
      [
        ["Pay the TNB bill", day(-2), "09:00", false],
        ["Call the bank", day(0), "18:00", false],
        ["Book the dentist", day(1), "10:30", false],
        ["Fix the tap", null, null, false],
        ["Send the invoice", day(-1), "12:00", true],
      ],
    );
    assert.equal(data.items[4].doneAt, at(0, "08:15"));
    assert.equal(data.total, 4, "every open one");
    const home = (await read("todo-list", "Today")).data;
    assert.ok(home.kind === "open_items" && home.items.every((i) => !i.done) && home.items.length === 4);
    const week = (await read("todo-list", "Done this week")).data;
    assert.ok(week.kind === "week_bars");
    assert.deepEqual(
      week.days.map((d) => [d.day, d.count]),
      [[today, 1]],
      "done this week, by when it was done",
    );
  });

  test("Exercise: best weight per lift on the first day it was reached; lifts counted beside each workout's day", async () => {
    const tops = (await read("exercise", "Personal bests")).data;
    assert.ok(tops.kind === "top_values");
    assert.deepEqual(tops.tops, [
      { group: "Deadlift", value: 120, day: today },
      { group: "Squat", value: 100, day: day(-2) },
      { group: "Bench press", value: 60, day: day(-5) },
    ]);
    const recent = (await read("exercise", "Recent workouts")).data;
    assert.ok(recent.kind === "entries");
    assert.deepEqual(
      recent.rows.map((r) => r.data.name),
      ["Morning run", "Leg day", "Push day"],
    );
    assert.equal(recent.total, 3);
    assert.deepEqual(recent.related, { [today]: 3, [day(-2)]: 2, [day(-5)]: 1 });
    const week = (await read("exercise", "This week")).data;
    assert.ok(week.kind === "week_days");
    assert.ok(week.streak.current >= 1 && week.streak.lastDay === today);
  });

  test("lifts are counted on exactly the days shown, however far apart (no span cut), and only the reader's own", async () => {
    const { withTenant, t, and, eq } = lib;
    const d = lib.DEFAULT_TEMPLATES.find((x) => x.slug === "exercise")!;
    const app = await lib.applyBlueprint(tenantIds[1], "test", lib.toBlueprint(d.spec));
    const lifts = (await lib.getAppBundle(tenantIds[1], app.slug))!.collections.find((c) => c.key === "lifts")!;
    await withTenant(tenantIds[1], async (tx) => {
      const [col] = await tx.select().from(t.collections).where(and(eq(t.collections.tenantId, tenantIds[1]), eq(t.collections.id, lifts.id)));
      for (const [n, k] of [[-700, 2], [-300, 1], [0, 1]] as const)
        for (let i = 0; i < k; i++)
          await tx.insert(t.records).values({ tenantId: tenantIds[1], collectionId: col.id, data: { date: day(n), exercise: "Squat", weight: 50 }, source: "form" });
    });
    // Two shown days 700 days apart (past the 400-day span a range read is cut to), and one with none.
    const counts = await lib.relatedDayCounts(tenantIds[1], lifts, { days: [day(-700), day(0), day(-100)] });
    assert.deepEqual(counts, { [day(-700)]: 2, [today]: 1 });
    // Tenant a's lifts on today are not counted for tenant b, and tenant b's not for a.
    const own = (await lib.getAppBundle(tenantIds[0], bundles.get("exercise")!.app.slug))!.collections.find((c) => c.key === "lifts")!;
    assert.deepEqual(await lib.relatedDayCounts(tenantIds[0], own, { days: [day(-700)] }), {});
  });

  test("every widget reads what the template preview computes from the same entries", async () => {
    for (const [slug, data] of rows) {
      const d = lib.DEFAULT_TEMPLATES.find((x) => x.slug === slug)!;
      const tables = lib.previewTables(d.spec, data, today);
      for (const comp of widgetsOf(slug)) {
        const cfg = comp.config as WidgetConfig;
        const live = (await read(slug, comp.title)).data;
        const shown = lib.previewWidget(tables.get(cfg.collection)!, cfg, today, tables);
        const what = `${slug} ${comp.title} (${cfg.kind})`;
        assert.equal(live.kind, shown.kind, what);
        switch (live.kind) {
          case "entries": {
            assert.ok(shown.kind === "entries");
            assert.deepEqual(
              live.rows.map((r) => r.data),
              shown.rows.map((r) => r.data),
              what,
            );
            assert.equal(live.total, shown.total, what);
            assert.deepEqual(live.related, shown.related, what);
            break;
          }
          case "open_items":
          case "item_board": {
            assert.ok(shown.kind === live.kind);
            const items = (list: typeof live.items) => list.map(({ title, due, time, done, doneAt }) => ({ title, due, time, done, doneAt }));
            assert.deepEqual(items(live.items), items(shown.items), what);
            assert.equal(live.total, shown.total, what);
            break;
          }
          case "daily_bars":
          case "heatmap":
            assert.deepEqual(byDay(live.days), byDay((shown as typeof live).days), what);
            break;
          case "week_bars":
          case "week_days": {
            const s = shown as typeof live;
            assert.deepEqual(byDay(live.days), byDay(s.days), what);
            assert.deepEqual({ ...live, days: [] }, { ...s, days: [] }, what);
            break;
          }
          default:
            assert.deepEqual(live, shown, what);
        }
      }
    }
  });

  test("a text group is one lift whatever its case and spaces, shown as last written", async () => {
    const bundle = bundles.get("exercise")!;
    const lifts = bundle.collections.find((c) => c.key === "lifts")!;
    await lib.withTenant(tenantIds[0], (tx) =>
      tx.insert(lib.t.records).values({ tenantId: tenantIds[0], collectionId: lifts.id, data: { date: today, exercise: "bench press ", weight: 62.5 }, source: "form" }),
    );
    const tops = (await read("exercise", "Personal bests")).data;
    assert.ok(tops.kind === "top_values");
    assert.deepEqual(tops.tops.find((x) => x.group.toLowerCase() === "bench press"), { group: "bench press", value: 62.5, day: today });
    assert.equal(tops.tops.length, 3);
  });

  test("a to-do ticked off merges its done flag and when, unticked clears them, and the whole entry is checked", async () => {
    const { data, cfg } = await read("todo-list", "Tasks");
    assert.ok(data.kind === "item_board");
    const id = data.items.find((i) => i.title === "Call the bank")!.id;
    const rule = lib.flagRule(cfg)!;
    assert.equal(rule.atField, "done_at");
    const doneAt = at(0, "19:00");
    const stored = async () => {
      const [row] = await lib.withTenant(tenantIds[0], (tx) => tx.select({ data: lib.t.records.data }).from(lib.t.records).where(lib.eq(lib.t.records.id, id)));
      return row.data as Record<string, unknown>;
    };
    assert.deepEqual(await lib.changeRecord(tenantIds[0], id, { ...lib.donePatch(rule, doneAt), nonsense: 1 }), { ok: true, id });
    const done = await stored();
    assert.equal(done.done, true);
    assert.equal(done.title, "Call the bank", "the other values are kept");
    assert.equal(done.due, at(0, "18:00"));
    assert.equal("nonsense" in done, false);
    const after = (await read("todo-list", "Tasks")).data;
    assert.ok(after.kind === "item_board");
    assert.equal(after.total, 3);
    assert.equal(after.items.find((i) => i.id === id)?.done, true);

    assert.deepEqual(await lib.changeRecord(tenantIds[0], id, lib.undonePatch(rule)), { ok: true, id });
    const undone = await stored();
    assert.equal(undone.done, false);
    assert.equal(undone.done_at ?? null, null);

    assert.deepEqual(await lib.changeRecord(tenantIds[0], id, { nonsense: 1 }), { ok: false, errors: ["Change at least one field."] });
    const bad = await lib.changeRecord(tenantIds[0], id, { due: "not a date" });
    assert.ok(bad && !bad.ok && bad.errors.length > 0);
    assert.equal(await lib.changeRecord(tenantIds[1], id, { done: true }), null, "another tenant's entry is not found");
    assert.equal(await lib.changeRecord(tenantIds[0], "00000000-0000-4000-8000-000000000000", { done: true }), null);
  });
});
