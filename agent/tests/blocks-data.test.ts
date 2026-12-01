/**
 * What a `blocks` card reads on Postgres (src/lib/blocks-data.ts, src/lib/records.ts blockReads, the data route's
 * `?page` and `?surface`):
 *  - the fixtures say what their widgets say (packages/shared/test/blocks-fixtures.ts): Gym's Cost per visit over 30
 *    visits (past the 24 points a series returns), To-do's Done this week with its trend, and To-do's Today;
 *  - Expenses' cards carry today's engine values and the pages around the current one, one page on `?page`, the
 *    current one on Home; the calendar's days read gives each day its count from SQL and its first 24 entries;
 *  - a payday the scheduled job posts between two cards' reads of one request changes neither: the request reads the
 *    app's money facts once;
 *  - a template preview (previewBlocks) over the same entries and facts says what Postgres says;
 *  - `x-catalogue` hides a template a build can't run, after the shared cache, and the web sees every one.
 *
 * Needs a real, migrated Postgres, so it is skipped unless TEST_DATABASE_URL is set (see tenant-isolation.test.ts).
 */
import { after, before, describe, test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import type { BlocksData } from "@storelah/shared/records/component-data";
import type { BlocksConfig } from "@storelah/shared/registry/types/blocks";
import type { WidgetConfig } from "@storelah/shared/registry/types/widget";
import type { WidgetData } from "@storelah/shared/widgets/data";
import type { AppBundle } from "@/lib/apps";
import { minCatalogueOf } from "@storelah/shared/blocks/check";
import { COST_PER_VISIT, DONE_THIS_WEEK, TODAY as TODAY_CARD } from "../../packages/shared/test/blocks-fixtures";
import { AINA_ANSWERS, EXPENSES_V2 } from "../../packages/shared/test/expenses-v2";

const url = process.env.TEST_DATABASE_URL;
const skip = url ? false : "set TEST_DATABASE_URL to a migrated throwaway Postgres to run it";
if (url) process.env.DATABASE_URL = url;

/** A Saturday at the end of a month: 30 days of October behind it, and Monday 26 Oct starts its week. */
const TODAY = "2026-10-31";
/** Expenses is set up mid pay month: her last payday was 25 Oct, the next is 25 Nov. */
const SETUP_DAY = "2026-11-15";

async function load() {
  const [client, t, drizzle, apps, blueprint, spec, defaults, widgets, blocks, templates, setup, tick, cd, money, preview, cache] = await Promise.all([
    import("@/lib/db/client"),
    import("@/lib/db/schema"),
    import("drizzle-orm"),
    import("@/lib/apps"),
    import("@/lib/ai/blueprint"),
    import("@/lib/templates/spec"),
    import("./fixtures/templates"),
    import("@/lib/widget-data"),
    import("@/lib/blocks-data"),
    import("@/lib/templates/templates"),
    import("@/lib/templates/setup"),
    import("@/lib/money/tick"),
    import("@/lib/component-data"),
    import("@/lib/money/store"),
    import("@storelah/shared/templates/preview-data"),
    import("@/lib/templates/cache"),
  ]);
  return { minCatalogueOf, ...client, t, ...drizzle, ...apps, ...blueprint, ...spec, ...defaults, ...widgets, ...blocks, ...templates, ...setup, ...tick, ...cd, ...money, ...preview, ...cache };
}
type Lib = Awaited<ReturnType<typeof load>>;

describe("blocks cards on Postgres", { skip }, () => {
  let lib: Lib;
  const tenants: string[] = [];
  let tenantId: string;
  const bundles = new Map<string, AppBundle>();
  let sampleRows: Record<string, Record<string, Record<string, unknown>[]>> = {};
  /** A read's result without the entry ids, which a preview makes up. */
  const noIds = (data: BlocksData) => JSON.parse(JSON.stringify(data, (k, v) => (k === "id" && typeof v === "string" ? "-" : v))) as unknown;
  const at = (day: string, hhmm = "09:00") => `${day}T${hhmm}:00+08:00`;
  const oct = (d: number) => `2026-10-${String(d).padStart(2, "0")}`;

  before(async () => {
    lib = await load();
    const [{ id }] = await lib.db.insert(lib.t.tenants).values({ name: "blocks data" }).returning({ id: lib.t.tenants.id });
    tenants.push(id);
    tenantId = id;
    const rows: Record<string, Record<string, Record<string, unknown>[]>> = {
      // A visit on each of 1 to 30 Oct, two exercises on the 30th, and one next month that doesn't count yet.
      exercise: {
        lifts: [
          ...Array.from({ length: 30 }, (_, i) => ({ date: oct(i + 1), exercise: "Squat", muscle_group: "legs", sets: 3, reps: 5, weight: 80 })),
          { date: oct(30), exercise: "Bench press", muscle_group: "chest", sets: 3, reps: 8, weight: 60 },
          { date: "2026-11-02", exercise: "Squat", muscle_group: "legs", sets: 3, reps: 5, weight: 80 },
        ],
      },
      "todo-list": {
        tasks: [
          { title: "Pay the TNB bill", due: at(oct(29)), done: false },
          { title: "Call the bank", due: at(TODAY, "18:00"), done: false },
          { title: "Book the dentist", due: at("2026-11-01"), done: false },
          { title: "Fix the tap", done: false },
          { title: "Send the invoice", due: at(oct(27)), done: true, done_at: at(oct(27), "08:15") },
          { title: "Renew road tax", due: at(oct(28)), done: true, done_at: at(oct(30), "10:00") },
          { title: "Water the plants", due: at(oct(20)), done: true, done_at: at(oct(20), "10:00") },
          { title: "Book a car service", due: at(oct(25)), done: true, done_at: at(oct(25), "10:00") },
        ],
      },
    };
    sampleRows = rows;
    for (const [slug, data] of Object.entries(rows)) {
      const d = lib.ALL_TEMPLATES.find((x) => x.slug === slug);
      assert.ok(d, slug);
      const app = await lib.applyBlueprint(tenantId, "test", lib.toBlueprint(d.spec));
      await lib.withTenant(tenantId, async (tx) => {
        const cols = await tx.select().from(lib.t.collections).where(lib.and(lib.eq(lib.t.collections.tenantId, tenantId), lib.eq(lib.t.collections.appId, app.appId)));
        for (const col of cols) for (const r of data[col.key] ?? []) await tx.insert(lib.t.records).values({ tenantId, collectionId: col.id, data: r, source: "form" });
      });
      const bundle = await lib.getAppBundle(tenantId, app.slug);
      assert.ok(bundle);
      bundles.set(slug, bundle);
    }
  });

  after(async () => {
    if (tenants.length) await lib.db.delete(lib.t.tenants).where(lib.inArray(lib.t.tenants.id, tenants));
    await lib.pool.end();
  });

  const ctxFor = (bundle: AppBundle, collection: string, today: string) => {
    const col = bundle.collections.find((c) => c.key === collection)!;
    const related = (key: string) => {
      const other = bundle.collections.find((c) => c.key === key);
      return other ? { col: other, filters: [] } : undefined;
    };
    return { tenantId, col, filters: [], today, related };
  };
  const widget = async (slug: string, title: string): Promise<WidgetData> => {
    const bundle = bundles.get(slug)!;
    const comp = bundle.components.find((c) => c.type === "widget" && c.title === title)!;
    const cfg = comp.config as WidgetConfig;
    return lib.widgetData({ ...ctxFor(bundle, cfg.collection, TODAY), config: cfg });
  };
  const card = (slug: string, config: unknown, today = TODAY): Promise<BlocksData> => {
    const cfg = config as BlocksConfig;
    return lib.loadBlocks({ ...ctxFor(bundles.get(slug)!, cfg.collection, today), config: cfg });
  };

  test("Cost per visit counts 30 visits, past the 24 points a series returns", async () => {
    const w = await widget("exercise", "Cost per visit");
    assert.equal(w.kind, "cost_per_use");
    const b = await card("exercise", COST_PER_VISIT);
    const visits = b.reads.visits;
    assert.equal(visits.kind, "series");
    if (visits.kind !== "series" || w.kind !== "cost_per_use") return;
    assert.equal(w.used, 30);
    assert.equal(visits.count, w.used);
    assert.equal(visits.points.length, 24);
    assert.equal(visits.sum, 31, "31 entries over the 30 days");
  });

  test("Done this week matches its widget, trend included", async () => {
    const w = await widget("todo-list", "Done this week");
    const b = await card("todo-list", DONE_THIS_WEEK);
    assert.equal(w.kind, "week_bars");
    if (w.kind !== "week_bars") return;
    const done = b.reads.done;
    const before = b.reads.before;
    assert.ok(done.kind === "value" && before.kind === "value");
    assert.equal(done.value, w.days.reduce((n, d) => n + d.count, 0));
    assert.equal(done.value, 2);
    assert.equal(before.value, w.previous);
    assert.equal(before.value, 1, "20 Oct: the 25th was last week's Sunday, past Saturday");
  });

  test("Today lists what its widget lists, overdue rolled in, with ids to tick off", async () => {
    const w = await widget("todo-list", "Today");
    const b = await card("todo-list", TODAY_CARD);
    assert.equal(w.kind, "open_items");
    if (w.kind !== "open_items") return;
    const open = b.reads.open;
    const left = b.reads.left;
    assert.ok(open.kind === "rows" && left.kind === "value");
    assert.deepEqual(
      open.rows.map((r) => r.id),
      w.items.map((i) => i.id),
    );
    assert.deepEqual(
      open.rows.map((r) => r.data.title),
      ["Pay the TNB bill", "Call the bank"],
    );
    assert.equal(left.value, w.total);
  });

  test("a preview over the same entries says what Postgres says", async () => {
    for (const [slug, config] of [
      ["exercise", COST_PER_VISIT],
      ["todo-list", DONE_THIS_WEEK],
      ["todo-list", TODAY_CARD],
    ] as const) {
      const d = lib.ALL_TEMPLATES.find((x) => x.slug === slug)!;
      const tables = lib.previewTables(d.spec, sampleRows[slug] as never, TODAY);
      const cfg = config as unknown as BlocksConfig;
      const shown = lib.previewBlocks(tables.get(cfg.collection)!, cfg, TODAY, tables);
      assert.deepEqual(noIds(shown), noIds(await card(slug, config)), `${slug}: ${cfg.key}`);
    }
  });

  test("x-catalogue hides a template a build can't run, after the cache; the web sees every one", () => {
    const listed = [
      { slug: "finance", minCatalogue: lib.minCatalogueOf(EXPENSES_V2) },
      { slug: "exercise", minCatalogue: lib.minCatalogueOf(lib.ALL_TEMPLATES.find((x) => x.slug === "exercise")!.spec) },
    ];
    assert.deepEqual(listed.map((x) => x.minCatalogue), [6, 0]);
    const hidden = (h: Record<string, string>) => [...lib.tooNew(listed, lib.catalogueOf(new Headers(h)))];
    assert.deepEqual(hidden({}), [], "the web");
    assert.deepEqual(hidden({ "x-client": "ios" }), ["finance"], "a build that predates the catalogue");
    assert.deepEqual(hidden({ "x-client": "ios", "x-catalogue": "4" }), ["finance"], "a build that can't draw its pay month's sentence");
    assert.deepEqual(hidden({ "x-client": "ios", "x-catalogue": "5" }), ["finance"], "a build that can't draw Salary breakdown's bar and tree or setup's savings in RM");
    assert.deepEqual(hidden({ "x-client": "ios", "x-catalogue": "6" }), []);
    assert.deepEqual(hidden({ "x-client": "android", "x-catalogue": "zero" }), ["finance"]);
  });

  describe("Expenses", () => {
    let slug: string;
    let bundle: AppBundle;
    const comps = () => bundle.components.filter((c) => c.type === "blocks");
    const config = (key: string) => comps().find((c) => (c.config as BlocksConfig).key === key)!.config as BlocksConfig;

    before(async () => {
      // Expenses as one of Storelah's templates, under a test slug: only those set up.
      const { storelahRow } = await import("./fixtures/storelah-row");
      const template = await storelahRow(`test-blocks-${randomUUID().slice(0, 8)}`, EXPENSES_V2);
      const set = await lib.setupTemplate(tenantId, template, { answers: AINA_ANSWERS, clientKey: `blocks-${randomUUID()}` }, { today: SETUP_DAY });
      assert.ok(set.ok, set.ok ? "" : set.error);
      slug = set.slug;
      bundle = (await lib.getAppBundle(tenantId, slug))!;
      bundles.set(slug, bundle);
      assert.deepEqual(
        comps().map((c) => c.title),
        // Revision 9 leaves the Today card out (board round 51); revision 10 gives Spending breakdown a card of its own
        // (board rounds 76 and 77, spendCard), and revision 11 puts it first and Daily spending last (round 81b).
        ["Pay month", "Spending breakdown", "Calendar", "Salary breakdown", "Daily spending"],
      );
    });

    const withMoney = (key: string, today: string, memo: Lib["moneyMemo"] extends (...a: never[]) => infer M ? M : never, blocks?: { page?: string; surface?: "home" }) => {
      const cfg = config(key);
      return lib.loadBlocks({ ...ctxFor(bundle, cfg.collection, today), config: cfg, money: memo, blocks });
    };

    test("Daily spending carries today's figures and the pay months around this one, six ahead", async () => {
      const memo = lib.moneyMemo(tenantId, bundle.app, SETUP_DAY);
      const data = await withMoney("daily_spending", SETUP_DAY, memo);
      // The first month: RM 1,016 to spend from 25 Oct, shared out over the days left from setup.
      assert.equal(data.now?.free, 1016);
      assert.equal(data.now?.firstMonth, true);
      assert.deepEqual(data.window, { first: 0, current: 0, last: 6 });
      assert.deepEqual(Object.keys(data.pages ?? {}), ["0", "1"]);
      const page = data.pages!["0"].page;
      assert.equal(page.from, "2026-10-25");
      assert.equal(page.to, "2026-11-24");
      assert.equal(page.name, "November");
      assert.equal(page.title, "This November");
      assert.equal(page.forecast, data.now?.limit);
      assert.equal((page.days as unknown[]).length, 31);
      // December is ahead: what's planned a day is its forecast.
      const december = data.pages!["1"].page;
      assert.equal(december.title, "December");
      assert.equal(december.forecast, december.perDay);
    });

    test("Spending breakdown reads its categories for the page it's on, and ?page and Home ask for one page", async () => {
      await lib.withTenant(tenantId, async (tx) => {
        const spending = bundle.collections.find((c) => c.key === "expenses")!;
        for (const r of [
          { item: "Nasi lemak", amount: 8.5, category: "food", date: "2026-11-10" },
          { item: "Grab", amount: 14, category: "transport", date: "2026-11-12" },
          { item: "Teh tarik", amount: 3, category: "food", date: "2026-11-14" },
          { item: "Before her pay month", amount: 99, category: "other", date: "2026-10-20" },
        ])
          await tx.insert(lib.t.records).values({ tenantId, collectionId: spending.id, data: r, source: "form" });
      });
      const memo = lib.moneyMemo(tenantId, bundle.app, SETUP_DAY);
      const data = await withMoney("spending_breakdown", SETUP_DAY, memo);
      const cats = data.pages!["0"].reads.cats;
      assert.ok(cats.kind === "series");
      assert.deepEqual(cats.points, [
        { label: "Food", value: 11.5 },
        { label: "Transport", value: 14 },
      ]);
      assert.equal(data.pages!["0"].page.spent, 25.5);
      const one = await withMoney("calendar", SETUP_DAY, memo, { page: "3" });
      assert.deepEqual(Object.keys(one.pages ?? {}), ["3"]);
      assert.equal(one.pages!["3"].page.name, "February");
      await assert.rejects(withMoney("calendar", SETUP_DAY, memo, { page: "9" }), /No page 9/);
      const home = await withMoney("calendar", SETUP_DAY, memo, { surface: "home" });
      assert.deepEqual(Object.keys(home.pages ?? {}), ["0"]);
    });

    test("Calendar's spent rows: each day with entries, its count from SQL and its first 24, in the order bought", async () => {
      await lib.withTenant(tenantId, async (tx) => {
        const spending = bundle.collections.find((c) => c.key === "expenses")!;
        for (let i = 0; i < 26; i++) await tx.insert(lib.t.records).values({ tenantId, collectionId: spending.id, data: { item: `Kopi ${i}`, amount: 2, category: "food", date: "2026-11-13" }, source: "form" });
      });
      const data = await withMoney("calendar", SETUP_DAY, lib.moneyMemo(tenantId, bundle.app, SETUP_DAY));
      const bought = data.pages!["0"].reads.bought;
      assert.ok(bought.kind === "days");
      assert.deepEqual(
        bought.days.map((d) => [d.day, d.count, d.rows.length]),
        [
          ["2026-11-10", 1, 1],
          ["2026-11-12", 1, 1],
          ["2026-11-13", 26, 24],
          ["2026-11-14", 1, 1],
        ],
      );
      assert.deepEqual(bought.days[2].rows.slice(0, 3).map((r) => r.data.item), ["Kopi 0", "Kopi 1", "Kopi 2"]);
      // December has nothing bought yet.
      const december = data.pages!["1"].reads.bought;
      assert.deepEqual(december, { kind: "days", days: [] });
    });

    test("componentData answers 404 for a page outside the window, and Home's batch has Home's cards only: the pay month's sentence and Daily spending", async () => {
      const id = comps().find((c) => (c.config as BlocksConfig).key === "calendar")!.id;
      const out = await lib.componentData(tenantId, id, [], { page: "99" });
      assert.deepEqual(out, { ok: false, status: 404, error: "No page 99" });
      const home = await lib.overviewData(tenantId, slug, [], { surface: "home" });
      assert.ok(home);
      const homeIds = Object.keys(home.components);
      const idOf = (key: string) => comps().find((c) => (c.config as BlocksConfig).key === key)!.id;
      assert.deepEqual(homeIds, [idOf("pay_month"), idOf("daily_spending")]);
    });

    test("a payday posted between two cards' reads changes neither: the request reads its facts once", async () => {
      const payday = "2026-11-25";
      let reads = 0;
      const real = lib.moneyMemo(tenantId, bundle.app, payday);
      const memo = () => {
        reads += 1;
        return real();
      };
      const first = await withMoney("daily_spending", payday, memo);
      const ticked = await lib.tickApp(tenantId, bundle.app.id, { today: payday });
      assert.equal(ticked.posted, 1);
      const second = await withMoney("salary_breakdown", payday, memo);
      assert.equal(reads, 2, "each card asks the memo");
      assert.equal(first.now?.moneyIn, second.now?.moneyIn);
      assert.equal(first.now?.moneyIn, 3300);
      // A fresh request after the job counts her Salary once, as the expected one was counted before.
      const fresh = await withMoney("daily_spending", payday, lib.moneyMemo(tenantId, bundle.app, payday));
      assert.equal(fresh.now?.moneyIn, 3300);
      assert.equal((await lib.loadMoney(tenantId, slug, payday))?.moneyIn.filter((r) => r.what === "Salary").length, 2);
    });

    test("a preview of each card over the app's own facts and entries says what Postgres says", async () => {
      const facts = await lib.loadMoney(tenantId, slug, SETUP_DAY);
      assert.ok(facts);
      const rows = await lib.withTenant(tenantId, async (tx) => {
        const out: Record<string, Record<string, unknown>[]> = {};
        for (const col of bundle.collections)
          out[col.key] = (await tx.select({ data: lib.t.records.data }).from(lib.t.records).where(lib.eq(lib.t.records.collectionId, col.id)).orderBy(lib.t.records.seq)).map((r) => r.data);
        return out;
      });
      const tables = lib.previewTables(EXPENSES_V2, rows as never, SETUP_DAY);
      for (const key of ["pay_month", "daily_spending", "calendar", "salary_breakdown"]) {
        const cfg = config(key);
        const shown = lib.previewBlocks(tables.get(cfg.collection)!, cfg, SETUP_DAY, tables, facts);
        assert.deepEqual(noIds(shown), noIds(await withMoney(key, SETUP_DAY, lib.moneyMemo(tenantId, bundle.app, SETUP_DAY))), key);
      }
    });
  });
});
