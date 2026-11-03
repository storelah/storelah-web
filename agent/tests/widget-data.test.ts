/**
 * What a widget reads from the database (src/lib/widget-data.ts, the web view's `load` and so GET /api/apps/[slug]/data)
 * for the widget templates (To-do, Gym, and the widget Expenses from the fixtures), on entries written relative to today:
 *  - the figures each kind returns (the last 7 days' spend, the things bought most often with their counts, open to-dos
 *    soonest first with their due time, done ones after, today's with the overdue rolled in, the ones waiting longest
 *    by when they were added, each lift's heaviest set a week with its reps);
 *  - the same data as the template preview computes in memory from the same entries (previewWidget), where the two are
 *    meant to agree;
 *  - a to-do ticked off and back (src/lib/record-change.ts, PATCH /api/records/[id], with records/mark-done.ts's patches):
 *    merged and checked, another tenant's is not found.
 *
 * Needs a real, migrated Postgres, so it is skipped unless TEST_DATABASE_URL is set (see tenant-isolation.test.ts).
 */
import { after, before, describe, test } from "node:test";
import assert from "node:assert/strict";
import { WIDGET_EXPENSES } from "../../packages/shared/test/widget-fixtures";
import type { WidgetConfig } from "@storelah/shared/registry/types/widget";
import type { SampleRow } from "@storelah/shared/templates/sample";
import type { WidgetData } from "@storelah/shared/widgets/data";
import type { AppBundle } from "@/lib/apps";
import { periodRange } from "@storelah/shared/records/shape";

/** This month's days (half-open), as the month's cards read them. */
const periodOf = (today: string) => periodRange("month", 0, today)!;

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

/** The widget Expenses from the fixtures: the published one is built from blocks, and these kinds still need a reader. */
const OLD_EXPENSES = "widget-expenses";

describe("widget data for the widget templates", { skip }, () => {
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
    rows.set(OLD_EXPENSES, {
      expenses: [
        { date: day(-10), item: "Room rent", amount: 900, category: "bills" },
        { date: day(-3), item: "Teh tarik", amount: 2.8, category: "food" },
        { date: day(-3), item: "Shopee", amount: 150, category: "shopping" },
        { date: day(-1), item: "teh tarik ", amount: 3, category: "food" },
        { date: day(-1), item: "Grab home", amount: 20, category: "transport" },
        { date: today, item: "Dinner with friends", amount: 30, category: "food" },
      ],
      income: [{ date: day(-2), source: "Salary", amount: 3300 }],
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
      lifts: [
        { date: day(-5), exercise: "Bench press", muscle_group: "chest", sets: 4, reps: 8, weight: 60, weights: "50, 55, 60, 60" },
        { date: day(-2), exercise: "Squat", muscle_group: "legs", sets: 5, reps: 5, weight: 100 },
        { date: day(-2), exercise: "Bench press", muscle_group: "chest", sets: 3, reps: 5, weight: 60 },
        { date: day(-2), exercise: "Treadmill", muscle_group: "cardio", minutes: 20 },
        { date: today, exercise: "Deadlift", muscle_group: "back", sets: 3, reps: 5, weight: 120 },
        { date: today, exercise: "Bench press", muscle_group: "chest", sets: 3, reps: 8, weight: 55 },
        { date: today, exercise: "Squat", muscle_group: "legs", sets: 3, reps: 8, weight: 90 },
      ],
    });
    for (const [slug, data] of rows) {
      const spec = slug === OLD_EXPENSES ? WIDGET_EXPENSES : lib.DEFAULT_TEMPLATES.find((x) => x.slug === slug)?.spec;
      assert.ok(spec, slug);
      const app = await lib.applyBlueprint(tenantIds[0], "test", lib.toBlueprint(spec));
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

  test("The widget kinds Expenses used to have: the last 7 days' spend by day, the month's total, and what was bought most often", async () => {
    const { data } = await read(OLD_EXPENSES, "Last 7 days");
    assert.equal(data.kind, "daily_bars");
    if (data.kind !== "daily_bars") return;
    assert.deepEqual(
      byDay(data.days).map((d) => [d.day, d.value]),
      [
        [day(-3), 152.8],
        [day(-1), 23],
        [day(0), 30],
      ],
    );
    // Teh tarik twice, whatever its case and spaces, shown as last written; the rest once each.
    const adds = (await read(OLD_EXPENSES, "Adds up")).data;
    assert.ok(adds.kind === "group_share");
    const month = periodOf(today);
    const teh = rows.get(OLD_EXPENSES)!.expenses.filter((r) => String(r.item).trim().toLowerCase() === "teh tarik" && String(r.date) >= month.from);
    if (teh.length === 2) assert.deepEqual(adds.groups[0], { label: "teh tarik", value: 5.8, count: 2, last: day(-1) });
    assert.ok(adds.groups.every((g, i) => i === 0 || (g.count ?? 0) <= (adds.groups[i - 1].count ?? 0)));
    const total = (await read(OLD_EXPENSES, "Spent this month")).data;
    assert.equal(total.kind, "total");
    if (total.kind !== "total") return;
    const inMonth = rows.get(OLD_EXPENSES)!.expenses.filter((r) => String(r.date) >= total.range.from && String(r.date) < total.range.to);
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
    // Today: the ones due by today's end, the overdue rolled in first; nothing undated or later.
    const home = (await read("todo-list", "Today")).data;
    assert.ok(home.kind === "open_items");
    assert.deepEqual(
      home.items.map((i) => i.title),
      ["Pay the TNB bill", "Call the bank"],
    );
    assert.equal(home.total, 2);
    // Everything was added just now: nothing has waited a week.
    const waiting = (await read("todo-list", "Putting off")).data;
    assert.ok(waiting.kind === "open_items" && waiting.items.length === 0 && waiting.total === 0);
    const week = (await read("todo-list", "Done this week")).data;
    assert.ok(week.kind === "week_bars");
    assert.deepEqual(
      week.days.map((d) => [d.day, d.count]),
      [[today, 1]],
      "done this week, by when it was done",
    );
  });

  test("Gym: the most-logged lifts' heaviest set a week with its reps; sets per muscle group with its last day; visits", async () => {
    const heaviest = (await read("exercise", "Heaviest set")).data;
    assert.ok(heaviest.kind === "progress");
    // The treadmill holds no weight: no line.
    assert.deepEqual(
      heaviest.lines.map((l) => [l.group, l.count]),
      [
        ["Bench press", 3],
        ["Squat", 2],
        ["Deadlift", 1],
      ],
    );
    const bench = heaviest.lines[0].points;
    assert.deepEqual(bench[bench.length - 1].week, periodRange("week", 0, today)!.from);
    // Today's 55 kg, unless the 60 kg of two days ago was this week too.
    assert.ok([55, 60].includes(bench[bench.length - 1].value));
    const muscles = (await read("exercise", "Muscle groups")).data;
    assert.ok(muscles.kind === "group_share");
    const legs = muscles.groups.find((g) => g.label === "Legs");
    if (legs) assert.equal(legs.last, today);
    const visits = (await read("exercise", "Cost per visit")).data;
    assert.ok(visits.kind === "cost_per_use" && visits.used >= 1 && visits.used <= 3);
    const week = (await read("exercise", "This week")).data;
    assert.ok(week.kind === "week_days");
    assert.ok(week.streak.current >= 1 && week.streak.lastDay === today);
    assert.ok(week.weeks, "a weekly streak is read");
  });

  test("Putting off: the open ones added more than a week ago, longest waiting first, each with when it was added", async () => {
    // Its own To-do app (tenant b's), so the other tests' entries stay as they are.
    const d = lib.DEFAULT_TEMPLATES.find((x) => x.slug === "todo-list")!;
    const app = await lib.applyBlueprint(tenantIds[1], "test", lib.toBlueprint(d.spec));
    const bundle = (await lib.getAppBundle(tenantIds[1], app.slug))!;
    const tasks = bundle.collections.find((c) => c.key === "tasks")!;
    const ago = (n: number) => new Date(Date.now() - n * 86_400_000);
    await lib.withTenant(tenantIds[1], (tx) =>
      tx.insert(lib.t.records).values([
        { tenantId: tenantIds[1], collectionId: tasks.id, data: { title: "Renew road tax", done: false }, source: "form", createdAt: ago(23) },
        { tenantId: tenantIds[1], collectionId: tasks.id, data: { title: "Fix the wardrobe door", done: false }, source: "form", createdAt: ago(40) },
        { tenantId: tenantIds[1], collectionId: tasks.id, data: { title: "Old and done", done: true }, source: "form", createdAt: ago(50) },
        { tenantId: tenantIds[1], collectionId: tasks.id, data: { title: "Six days", done: false }, source: "form", createdAt: ago(6) },
      ]),
    );
    const comp = bundle.components.find((c) => c.title === "Putting off")!;
    const waiting = await lib.widgetData({
      tenantId: tenantIds[1],
      col: tasks,
      config: comp.config as WidgetConfig,
      filters: [],
      today,
      related: () => undefined,
    });
    assert.ok(waiting.kind === "open_items");
    assert.deepEqual(
      waiting.items.map((i) => i.title),
      ["Fix the wardrobe door", "Renew road tax"],
    );
    assert.equal(waiting.total, 2);
    assert.ok(waiting.items.every((i) => !!i.added && Date.parse(i.added) < Date.now() - 7 * 86_400_000));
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
      const spec = slug === OLD_EXPENSES ? WIDGET_EXPENSES : lib.DEFAULT_TEMPLATES.find((x) => x.slug === slug)!.spec;
      const tables = lib.previewTables(spec, data, today);
      for (const comp of widgetsOf(slug)) {
        const cfg = comp.config as WidgetConfig;
        // A sample to-do has no saved time, so the preview stands one in; these entries were saved just now (the
        // test above reads a waiting list against real saved times).
        if (cfg.waitingDays) continue;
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
      tx.insert(lib.t.records).values({ tenantId: tenantIds[0], collectionId: lifts.id, data: { date: today, exercise: "bench press ", weight: 62.5, reps: 6 }, source: "form" }),
    );
    const heaviest = (await read("exercise", "Heaviest set")).data;
    assert.ok(heaviest.kind === "progress");
    assert.equal(heaviest.lines.length, 3);
    const bench = heaviest.lines[0];
    assert.deepEqual([bench.group, bench.count], ["bench press", 4]);
    assert.deepEqual(bench.points[bench.points.length - 1], { week: periodRange("week", 0, today)!.from, value: 62.5, detail: 6 });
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
    assert.deepEqual(await lib.changeRecord(tenantIds[0], id, { ...lib.donePatch(rule, doneAt), nonsense: 1 }, "person"), { ok: true, id });
    const done = await stored();
    assert.equal(done.done, true);
    assert.equal(done.title, "Call the bank", "the other values are kept");
    assert.equal(done.due, at(0, "18:00"));
    assert.equal("nonsense" in done, false);
    const after = (await read("todo-list", "Tasks")).data;
    assert.ok(after.kind === "item_board");
    assert.equal(after.total, 3);
    assert.equal(after.items.find((i) => i.id === id)?.done, true);

    assert.deepEqual(await lib.changeRecord(tenantIds[0], id, lib.undonePatch(rule), "person"), { ok: true, id });
    const undone = await stored();
    assert.equal(undone.done, false);
    assert.equal(undone.done_at ?? null, null);

    assert.deepEqual(await lib.changeRecord(tenantIds[0], id, { nonsense: 1 }, "person"), { ok: false, errors: ["Change at least one field."] });
    const bad = await lib.changeRecord(tenantIds[0], id, { due: "not a date" }, "person");
    assert.ok(bad && !bad.ok && bad.errors.length > 0);
    assert.equal(await lib.changeRecord(tenantIds[1], id, { done: true }, "person"), null, "another tenant's entry is not found");
    assert.equal(await lib.changeRecord(tenantIds[0], "00000000-0000-4000-8000-000000000000", { done: true }, "person"), null);
  });
});
