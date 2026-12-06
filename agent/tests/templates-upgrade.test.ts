/**
 * The release's upgrade of template apps (scripts/templates-upgrade.ts): an Expenses app set up from revision 1 takes
 * the current revision's cards and frozen config, keeping its rows, its engine's state and the ids of the cards both
 * revisions have; a To-do adopted from revision 1 takes the current week and month in place, keeping its to-dos, and its
 * date fields the words and default that date a to-do said with no day today; a second run changes nothing; an app from
 * the old Finance template of the same slug, an app of the To-do slug with no fixed layout, and an app made from another
 * template, are left alone. A revision that adds a column (6's notes, 9's priority) adds it to each table where the spec
 * has it; one the spec dropped (Work's type, 9) stays, with its values. Revision 10 (board v103 and the savings plan in
 * RM) gives an Expenses app set up from revision 9 its Spending breakdown and its Plan row its amount, the share it held
 * of what was left after commitments in the pay month it starts in, without moving the pay month under way (a row at its
 * start when its share came to another amount); every release converts a row the code from before wrote in percent
 * meanwhile; a To-do from revision 9 takes its Schedule card. Revision 11 (board v110) takes an Expenses from revision
 * 10 in place: Spending breakdown first and Daily spending last, Salary breakdown's To spend and To save, and Home's card
 * saying what was spent today, its rows, Plan and engine untouched. Revision 12 (board v112) takes one from revision 11
 * with only the salary shown until the eye hides it. To-do's revision 11 (round 93) makes both lists' time a clock
 * field: a row an older build saved with an impossible time ("06:86") keeps it and saves its other edits, and a new one
 * is refused.
 *
 * Needs a real, migrated Postgres, so it is skipped unless TEST_DATABASE_URL is set (see tenant-isolation.test.ts).
 */
import { after, before, describe, test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { minCatalogueOf } from "@storelah/shared/blocks/check";
import { CALENDAR, DAILY_SPENDING, SALARY_BREAKDOWN } from "../../packages/shared/test/expenses-r1";
import { AINA_ANSWERS, EXPENSES_CARD, EXPENSES_V2, SALARY_BREAKDOWN as BREAKDOWN_R11 } from "../../packages/shared/test/expenses-v2";
import * as TODO_R1 from "../../packages/shared/test/todo-r1";
import * as TODO_R4 from "../../packages/shared/test/todo-r4";
import { WORK_TYPE } from "../../packages/shared/test/todo-r8";
import * as EXPENSES_R9 from "../../packages/shared/test/expenses-r9";
import * as EXPENSES_R10 from "../../packages/shared/test/expenses-r10";
import * as TODO_R9 from "../../packages/shared/test/todo-r9";
import { TO_DO_SPEC, WEEK_CARD } from "@storelah/shared/templates/todo";
import { appConfigOf } from "@storelah/shared/templates/spec";
import { currentPm } from "@storelah/shared/money/calendar";
import { payMonth, today as todayOf } from "@storelah/shared/money/values";

const url = process.env.TEST_DATABASE_URL;
const skip = url ? false : "set TEST_DATABASE_URL to a migrated throwaway Postgres to run it";
// The db client reads DATABASE_URL when it is loaded: point it at the test database first.
if (url) process.env.DATABASE_URL = url;

const TODAY = "2026-11-15";

async function load() {
  const [client, t, drizzle, setup, rows, upgrade, templates, money, change, create] = await Promise.all([
    import("@/lib/db/client"),
    import("@/lib/db/schema"),
    import("drizzle-orm"),
    import("@/lib/templates/setup"),
    import("./fixtures/storelah-row"),
    import("../../scripts/templates-upgrade"),
    import("@/lib/templates/templates"),
    import("@/lib/money/store"),
    import("@/lib/record-change"),
    import("@/lib/record-create"),
  ]);
  return { ...client, t, ...drizzle, ...setup, ...rows, ...upgrade, adoptTemplate: templates.adoptTemplate, loadMoney: money.loadMoney, changeRecord: change.changeRecord, createRecord: create.createRecord };
}
type Lib = Awaited<ReturnType<typeof load>>;

describe("upgrading template apps", { skip }, () => {
  let lib: Lib;
  const tenants: string[] = [];
  const slugs: string[] = [];

  before(async () => {
    lib = await load();
  });

  after(async () => {
    if (tenants.length) await lib.db.delete(lib.t.tenants).where(lib.inArray(lib.t.tenants.id, tenants));
    await lib.dropStorelahRows(slugs);
    await lib.pool.end();
  });

  /** A tenant of its own with Aina's Expenses set up from `slug`, then put back to how revision 1 left it. */
  const revisionOne = async (slug: string) => {
    const [{ id: tenantId }] = await lib.db.insert(lib.t.tenants).values({ name: "templates upgrade test" }).returning({ id: lib.t.tenants.id });
    tenants.push(tenantId);
    const made = await lib.setupTemplate(tenantId, slug, { answers: AINA_ANSWERS, clientKey: `upgrade-${randomUUID()}` }, { today: TODAY });
    assert.ok(made.ok, JSON.stringify(made));
    const forms = EXPENSES_V2.components.filter((c) => c.type === "form");
    const cards = [DAILY_SPENDING, CALENDAR, SALARY_BREAKDOWN, ...forms];
    const appId = await lib.withTenant(tenantId, async (tx) => {
      const [app] = await tx.select().from(lib.t.apps).where(lib.and(lib.eq(lib.t.apps.tenantId, tenantId), lib.eq(lib.t.apps.slug, made.slug)));
      await tx.delete(lib.t.components).where(lib.eq(lib.t.components.appId, app.id));
      await tx.insert(lib.t.components).values(cards.map((c, position) => ({ tenantId, appId: app.id, type: c.type, version: c.version, title: c.title, config: c.config, position })));
      await tx.update(lib.t.apps).set({ templateRevision: 1, config: { ...app.config, minCatalogue: 1 } }).where(lib.eq(lib.t.apps.id, app.id));
      return app.id;
    });
    return { tenantId, appId };
  };

  /** Everything an app holds, as the upgrade could touch it. */
  const snapshot = (tenantId: string, appId: string) =>
    lib.withTenant(tenantId, async (tx) => ({
      app: (await tx.select().from(lib.t.apps).where(lib.eq(lib.t.apps.id, appId)))[0],
      components: await tx.select().from(lib.t.components).where(lib.eq(lib.t.components.appId, appId)).orderBy(lib.asc(lib.t.components.position)),
      records: await tx.select().from(lib.t.records).where(lib.eq(lib.t.records.tenantId, tenantId)).orderBy(lib.asc(lib.t.records.id)),
    }));

  test("an app set up from revision 1 takes the current revision's cards and config, and keeps its rows", async () => {
    const slug = await lib.storelahRow(`test-upgrade-${randomUUID().slice(0, 8)}`, EXPENSES_V2);
    slugs.push(slug);
    const { tenantId, appId } = await revisionOne(slug);
    // The old Finance template's app of the same slug: no setup, no engine.
    const [old] = await lib.withTenant(
      tenantId,
      (tx) =>
        tx
          .insert(lib.t.apps)
          .values({ tenantId, slug: "old-finance", name: "Finance", prompt: "Adopted the old Finance template.", templateSlug: slug, templateRevision: 1, config: { layout: { home: {} } } })
          .returning({ id: lib.t.apps.id }),
      { actor: "app" },
    );
    // Another tenant's app, set up from another template.
    const otherSlug = await lib.storelahRow(`test-upgrade-other-${randomUUID().slice(0, 8)}`, EXPENSES_V2);
    slugs.push(otherSlug);
    const other = await revisionOne(otherSlug);
    const before = await snapshot(tenantId, appId);
    const untouched = [await snapshot(tenantId, old.id), await snapshot(other.tenantId, other.appId)];

    assert.deepEqual(await lib.upgradeTemplateApps(slug, EXPENSES_V2, { log: false }), [appId]);

    const after = await snapshot(tenantId, appId);
    assert.deepEqual(
      after.components.map((c) => ({ type: c.type, version: c.version, title: c.title, config: c.config, position: c.position })),
      EXPENSES_V2.components.map((c, position) => ({ type: c.type, version: c.version, title: c.title, config: c.config, position })),
    );
    // The cards both revisions have keep their ids; the pay month and Today are new.
    const idOf = (s: typeof before, key: string) => s.components.find((c) => c.config.key === key || (c.type === "form" && c.config.collection === key))?.id;
    for (const key of ["daily_spending", "calendar", "salary_breakdown", "expenses", "income"]) assert.equal(idOf(after, key), idOf(before, key), key);
    assert.equal(after.app.templateRevision, EXPENSES_V2.revision);
    assert.equal(minCatalogueOf(EXPENSES_V2), 6);
    // Its frozen config is the same but for the catalogue its cards now need.
    assert.deepEqual({ ...after.app.config, minCatalogue: 1 }, before.app.config);
    assert.equal(after.app.config?.minCatalogue, 6);
    assert.deepEqual(after.records, before.records);
    assert.deepEqual(after.app.engineState, before.app.engineState);

    // A second run finds nothing to do and changes nothing.
    assert.deepEqual(await lib.upgradeTemplateApps(slug, EXPENSES_V2, { log: false }), []);
    assert.deepEqual(await snapshot(tenantId, appId), after);
    assert.deepEqual([await snapshot(tenantId, old.id), await snapshot(other.tenantId, other.appId)], untouched);
  });

  /** A tenant of its own with To-do adopted from `slug` and one to-do in each list, put back to how revision 1 left it. */
  const todoRevisionOne = async (slug: string) => {
    const [{ id: tenantId }] = await lib.db.insert(lib.t.tenants).values({ name: "templates upgrade test" }).returning({ id: lib.t.tenants.id });
    tenants.push(tenantId);
    const adopted = await lib.adoptTemplate(tenantId, slug);
    assert.ok(adopted.ok, JSON.stringify(adopted));
    const made = adopted.value;
    const forms = TO_DO_SPEC.components.filter((c) => c.type === "form");
    const cards = [TODO_R1.WEEK_CARD, TODO_R1.MONTH_CARD, ...forms];
    const appId = await lib.withTenant(tenantId, async (tx) => {
      const [app] = await tx.select().from(lib.t.apps).where(lib.and(lib.eq(lib.t.apps.tenantId, tenantId), lib.eq(lib.t.apps.slug, made.slug)));
      await tx.delete(lib.t.components).where(lib.eq(lib.t.components.appId, app.id));
      await tx.insert(lib.t.components).values(cards.map((c, position) => ({ tenantId, appId: app.id, type: c.type, version: c.version, title: c.title, config: c.config, position })));
      await tx.update(lib.t.apps).set({ templateRevision: 1, config: { ...app.config, minCatalogue: 3 } }).where(lib.eq(lib.t.apps.id, app.id));
      const lists = await tx.select().from(lib.t.collections).where(lib.eq(lib.t.collections.appId, app.id));
      await tx.insert(lib.t.records).values(
        lists.map((c) => ({ tenantId, collectionId: c.id, data: { what: c.key === "work" ? "Standup" : "Dentist", date: TODAY, done: false }, source: "form" as const })),
      );
      return app.id;
    });
    // Revision 1's and 2's date: no default, so a to-do said with no day was undated. Its columns are the app's to set.
    await lib.withTenant(
      tenantId,
      async (tx) => {
        const lists = await tx.select().from(lib.t.collections).where(lib.eq(lib.t.collections.appId, appId));
        for (const c of lists)
          await tx
            .update(lib.t.fields)
            .set({ description: 'The day it is due or happens, e.g. "Thursday" or "by Friday"; empty when no day is said', options: {} })
            .where(lib.and(lib.eq(lib.t.fields.collectionId, c.id), lib.eq(lib.t.fields.key, "date")));
      },
      { actor: "app" },
    );
    return { tenantId, appId };
  };

  test("a To-do adopted from revision 1 takes the current week and month in place, keeps its to-dos, and dates one said with no day today", async () => {
    const slug = await lib.storelahRow(`test-upgrade-todo-${randomUUID().slice(0, 8)}`, TO_DO_SPEC);
    slugs.push(slug);
    const { tenantId, appId } = await todoRevisionOne(slug);
    // An app of the same slug that wasn't adopted with To-do's fixed layout.
    const [loose] = await lib.withTenant(
      tenantId,
      (tx) =>
        tx
          .insert(lib.t.apps)
          .values({ tenantId, slug: "loose-todo", name: "To-do", prompt: "Not To-do's layout.", templateSlug: slug, templateRevision: 1, config: { layout: { home: {} } } })
          .returning({ id: lib.t.apps.id }),
      { actor: "app" },
    );
    const before = await snapshot(tenantId, appId);
    const untouched = await snapshot(tenantId, loose.id);

    assert.deepEqual(await lib.upgradeTemplateApps(slug, TO_DO_SPEC, { log: false }), [appId]);

    const after = await snapshot(tenantId, appId);
    assert.deepEqual(
      after.components.map((c) => ({ type: c.type, version: c.version, title: c.title, config: c.config, position: c.position })),
      TO_DO_SPEC.components.map((c, position) => ({ type: c.type, version: c.version, title: c.title, config: c.config, position })),
    );
    // Every card both revisions have keeps its id: the week, the month and both forms.
    assert.deepEqual(
      after.components.map((c) => c.id),
      before.components.map((c) => c.id),
    );
    assert.equal(after.app.templateRevision, TO_DO_SPEC.revision);
    assert.deepEqual({ ...after.app.config, minCatalogue: 3 }, before.app.config);
    assert.equal(after.app.config?.minCatalogue, 5);
    assert.equal(after.records.length, 2);
    assert.deepEqual(after.records, before.records);
    // Each list's date now says what the model is to do with a to-do said with no day, and defaults to today.
    const dates = await lib.withTenant(tenantId, (tx) =>
      tx
        .select({ description: lib.t.fields.description, options: lib.t.fields.options })
        .from(lib.t.fields)
        .innerJoin(lib.t.collections, lib.eq(lib.t.collections.id, lib.t.fields.collectionId))
        .where(lib.and(lib.eq(lib.t.collections.appId, appId), lib.eq(lib.t.fields.key, "date"))),
    );
    assert.equal(dates.length, 2);
    for (const d of dates) {
      assert.match(d.description, /today when no day is said/);
      assert.deepEqual(d.options, { defaultNow: true });
    }

    assert.deepEqual(await lib.upgradeTemplateApps(slug, TO_DO_SPEC, { log: false }), []);
    assert.deepEqual(await snapshot(tenantId, appId), after);
    assert.deepEqual(await snapshot(tenantId, loose.id), untouched);
  });

  test("revision 3 to 4 (and on) brings an app its notification rules and Home's card, and nothing else changes", async () => {
    for (const [spec, made] of [
      [TO_DO_SPEC, async (slug: string) => todoRevisionOne(slug)],
      [EXPENSES_V2, async (slug: string) => revisionOne(slug)],
    ] as const) {
      const slug = await lib.storelahRow(`test-upgrade-r4-${randomUUID().slice(0, 8)}`, spec);
      slugs.push(slug);
      const { tenantId, appId } = await made(slug);
      // Up to the current revision, then put back to how revision 3 left it: the same cards, no rules and no card for Home.
      await lib.upgradeTemplateApps(slug, spec, { log: false });
      const current = await snapshot(tenantId, appId);
      const { notify, layout, ...rest } = current.app.config as { notify?: unknown; layout: { home: Record<string, unknown> } };
      assert.ok(notify && layout.home.card, "revision 4 on keeps both");
      const { card, ...home } = layout.home;
      void card;
      await lib.withTenant(
        tenantId,
        (tx) => tx.update(lib.t.apps).set({ templateRevision: 3, config: { ...rest, layout: { ...layout, home } } }).where(lib.eq(lib.t.apps.id, appId)),
        { actor: "app" },
      );
      const before = await snapshot(tenantId, appId);
      assert.deepEqual(await lib.upgradeTemplateApps(slug, spec, { log: false }), [appId]);
      const after = await snapshot(tenantId, appId);
      assert.equal(after.app.templateRevision, spec.revision);
      assert.deepEqual((after.app.config as { notify?: unknown }).notify, spec.notify);
      assert.deepEqual((after.app.config as { layout: { home: { card?: unknown } } }).layout.home.card, spec.layout?.home?.card);
      // Its cards keep their ids and configs, its rows stay, and its catalogue is the same.
      assert.deepEqual(after.components, before.components);
      assert.deepEqual(after.records, before.records);
      assert.equal(after.app.config?.minCatalogue, before.app.config?.minCatalogue);
      assert.deepEqual(after.app.config, current.app.config);
    }
  });

  test("revision 4 to 5 brings To-do's v70 week and every list's preview, in place, and keeps its to-dos", async () => {
    const slug = await lib.storelahRow(`test-upgrade-r5-${randomUUID().slice(0, 8)}`, TO_DO_SPEC);
    slugs.push(slug);
    const { tenantId, appId } = await todoRevisionOne(slug);
    await lib.upgradeTemplateApps(slug, TO_DO_SPEC, { log: false });
    // Put back to how revision 4 left it: the week in its card, and no preview on either list.
    const data = ((await snapshot(tenantId, appId)).app.config as { data: Record<string, Record<string, unknown>> }).data;
    const noViews = Object.fromEntries(Object.entries(data).map(([k, { view, ...rest }]) => (void view, [k, rest])));
    await lib.withTenant(
      tenantId,
      async (tx) => {
        const [app] = await tx.select().from(lib.t.apps).where(lib.eq(lib.t.apps.id, appId));
        await tx.update(lib.t.apps).set({ templateRevision: 4, config: { ...app.config, data: noViews } }).where(lib.eq(lib.t.apps.id, appId));
        // The week is "Schedule" since revision 10: found by its key.
        await tx.update(lib.t.components).set({ config: TODO_R4.WEEK_CARD.config, title: "Week" }).where(lib.and(lib.eq(lib.t.components.appId, appId), lib.eq(lib.t.components.title, "Schedule")));
      },
      { actor: "app" },
    );
    const before = await snapshot(tenantId, appId);
    assert.deepEqual(await lib.upgradeTemplateApps(slug, TO_DO_SPEC, { log: false }), [appId]);
    const after = await snapshot(tenantId, appId);
    assert.equal(after.app.templateRevision, TO_DO_SPEC.revision);
    const week = after.components.find((c) => c.config.key === "week")!;
    assert.deepEqual([week.title, week.config], [WEEK_CARD.title, WEEK_CARD.config]);
    assert.equal(week.id, before.components.find((c) => c.title === "Week")!.id);
    const views = (after.app.config as { data: Record<string, { view?: unknown }> }).data;
    assert.deepEqual([views.work.view, views.personal.view], TO_DO_SPEC.collections.map((c) => c.data?.view));
    assert.deepEqual(after.records, before.records);
    assert.equal(after.app.config?.minCatalogue, minCatalogueOf(TO_DO_SPEC));
  });

  test("revision 5 to 6 adds notes to each table where the spec has it, at its position, and keeps its rows and other fields", async () => {
    for (const [spec, made] of [
      [TO_DO_SPEC, async (slug: string) => todoRevisionOne(slug)],
      [EXPENSES_V2, async (slug: string) => revisionOne(slug)],
    ] as const) {
      const slug = await lib.storelahRow(`test-upgrade-r6-${randomUUID().slice(0, 8)}`, spec);
      slugs.push(slug);
      const { tenantId, appId } = await made(slug);
      await lib.upgradeTemplateApps(slug, spec, { log: false });
      // Put back to how revision 5 left it: no notes on any table. Its columns are the app's to change.
      await lib.withTenant(
        tenantId,
        async (tx) => {
          const tables = await tx.select({ id: lib.t.collections.id }).from(lib.t.collections).where(lib.eq(lib.t.collections.appId, appId));
          await tx.delete(lib.t.fields).where(lib.and(lib.inArray(lib.t.fields.collectionId, tables.map((c) => c.id)), lib.eq(lib.t.fields.key, "notes")));
          await tx.update(lib.t.apps).set({ templateRevision: 5 }).where(lib.eq(lib.t.apps.id, appId));
        },
        { actor: "app" },
      );
      /** Every field of the app's tables, by its id. */
      const fieldsOf = () =>
        lib.withTenant(tenantId, (tx) =>
          tx
            .select({ table: lib.t.collections.key, id: lib.t.fields.id, key: lib.t.fields.key, label: lib.t.fields.label, type: lib.t.fields.type, position: lib.t.fields.position })
            .from(lib.t.fields)
            .innerJoin(lib.t.collections, lib.eq(lib.t.collections.id, lib.t.fields.collectionId))
            .where(lib.eq(lib.t.collections.appId, appId))
            .orderBy(lib.asc(lib.t.fields.id)),
        );
      const before = await snapshot(tenantId, appId);
      const fieldsBefore = await fieldsOf();
      assert.ok(!fieldsBefore.some((f) => f.key === "notes"));

      assert.deepEqual(await lib.upgradeTemplateApps(slug, spec, { log: false }), [appId]);

      const after = await snapshot(tenantId, appId);
      const fieldsAfter = await fieldsOf();
      assert.equal(after.app.templateRevision, spec.revision);
      const withNotes = spec.collections.filter((c) => c.fields.some((f) => f.key === "notes"));
      assert.ok(withNotes.length > 0, "revision 6 has notes");
      for (const table of withNotes) {
        const position = table.fields.findIndex((f) => f.key === "notes");
        assert.deepEqual(
          fieldsAfter.filter((f) => f.table === table.key && f.key === "notes").map(({ label, type, position }) => ({ label, type, position })),
          [{ label: table.fields[position].label, type: "text", position }],
          table.key,
        );
      }
      // The fields it had keep their ids, words and places; its rows, cards and engine's state are as they were.
      assert.deepEqual(fieldsAfter.filter((f) => f.key !== "notes"), fieldsBefore);
      assert.deepEqual(after.records, before.records);
      assert.deepEqual(after.components, before.components);
      assert.deepEqual(after.app.engineState, before.app.engineState);

      // A second run finds nothing to do and changes nothing.
      assert.deepEqual(await lib.upgradeTemplateApps(slug, spec, { log: false }), []);
      assert.deepEqual(await fieldsOf(), fieldsAfter);
      assert.deepEqual(await snapshot(tenantId, appId), after);
    }
  });

  test("revision 6 to 7 brings To-do round 45's previews and forms in place, and keeps its to-dos", async () => {
    const slug = await lib.storelahRow(`test-upgrade-r7-${randomUUID().slice(0, 8)}`, TO_DO_SPEC);
    slugs.push(slug);
    const { tenantId, appId } = await todoRevisionOne(slug);
    await lib.upgradeTemplateApps(slug, TO_DO_SPEC, { log: false });
    // Put back to how revision 6 left each list: its preview's labelled rows (When, Notes) and Saved in under Show
    // more, notes last in its form, and Data's When column with no label of its own.
    type Table = { columns: Record<string, unknown>[]; add: { fields: { field: string }[] }; view?: unknown };
    const data = ((await snapshot(tenantId, appId)).app.config as { data: Record<string, Table> }).data;
    const r6 = Object.fromEntries(
      Object.entries(data).map(([k, table]) => [
        k,
        {
          ...table,
          columns: table.columns.map((c) => ("when" in c ? { when: c.when } : c)),
          add: { ...table.add, fields: [...table.add.fields.filter((f) => f.field !== "notes"), ...table.add.fields.filter((f) => f.field === "notes")] },
          view: {
            title: "what",
            tick: "done",
            rows: [{ when: { date: "date", time: "time" }, label: "When" }, { field: "notes", label: "Notes" }],
            more: [...(k === "work" ? [{ field: "type" }] : []), { meta: "saved_in", label: "Saved in" }, { meta: "added", label: "Added" }],
          },
        },
      ]),
    );
    await lib.withTenant(
      tenantId,
      async (tx) => {
        const [app] = await tx.select().from(lib.t.apps).where(lib.eq(lib.t.apps.id, appId));
        await tx.update(lib.t.apps).set({ templateRevision: 6, config: { ...app.config, data: r6 } }).where(lib.eq(lib.t.apps.id, appId));
      },
      { actor: "app" },
    );
    const before = await snapshot(tenantId, appId);
    assert.deepEqual(await lib.upgradeTemplateApps(slug, TO_DO_SPEC, { log: false }), [appId]);
    const after = await snapshot(tenantId, appId);
    assert.equal(after.app.templateRevision, TO_DO_SPEC.revision);
    assert.deepEqual((after.app.config as { data: unknown }).data, (appConfigOf(TO_DO_SPEC) as { data: unknown }).data);
    // Its cards and to-dos stay as they were.
    assert.deepEqual(after.components, before.components);
    assert.deepEqual(after.records, before.records);
  });

  test("revision 8 to 9 adds priority to both lists in place, and Work keeps its old type and every value of it", async () => {
    const slug = await lib.storelahRow(`test-upgrade-r9-${randomUUID().slice(0, 8)}`, TO_DO_SPEC);
    slugs.push(slug);
    const { tenantId, appId } = await todoRevisionOne(slug);
    await lib.upgradeTemplateApps(slug, TO_DO_SPEC, { log: false });
    // Put back to how revision 8 left it: no priority on either list, Work's type second, a Work to-do with a type.
    const tableIds = await lib.withTenant(
      tenantId,
      async (tx) => {
        const tables = await tx.select({ id: lib.t.collections.id, key: lib.t.collections.key }).from(lib.t.collections).where(lib.eq(lib.t.collections.appId, appId));
        await tx.delete(lib.t.fields).where(lib.and(lib.inArray(lib.t.fields.collectionId, tables.map((c) => c.id)), lib.eq(lib.t.fields.key, "priority")));
        const work = tables.find((c) => c.key === "work")!.id;
        await tx.insert(lib.t.fields).values({ tenantId, collectionId: work, key: WORK_TYPE.key, label: WORK_TYPE.label, type: WORK_TYPE.type, options: WORK_TYPE.options, description: WORK_TYPE.description, position: 1 });
        await tx.update(lib.t.apps).set({ templateRevision: 8 }).where(lib.eq(lib.t.apps.id, appId));
        return Object.fromEntries(tables.map((c) => [c.key, c.id]));
      },
      { actor: "app" },
    );
    await lib.withTenant(tenantId, (tx) =>
      tx.insert(lib.t.records).values({ tenantId, collectionId: tableIds.work, data: { what: "Investor call", type: "meeting", date: TODAY, time: "11:00", done: false }, source: "form" }),
    );
    const fieldsOf = () =>
      lib.withTenant(tenantId, (tx) =>
        tx
          .select({ table: lib.t.collections.key, id: lib.t.fields.id, key: lib.t.fields.key, type: lib.t.fields.type, options: lib.t.fields.options, description: lib.t.fields.description, position: lib.t.fields.position })
          .from(lib.t.fields)
          .innerJoin(lib.t.collections, lib.eq(lib.t.collections.id, lib.t.fields.collectionId))
          .where(lib.eq(lib.t.collections.appId, appId))
          .orderBy(lib.asc(lib.t.fields.id)),
      );
    const before = await snapshot(tenantId, appId);
    const fieldsBefore = await fieldsOf();
    assert.ok(!fieldsBefore.some((f) => f.key === "priority"));

    assert.deepEqual(await lib.upgradeTemplateApps(slug, TO_DO_SPEC, { log: false }), [appId]);

    const after = await snapshot(tenantId, appId);
    const fieldsAfter = await fieldsOf();
    assert.equal(after.app.templateRevision, TO_DO_SPEC.revision);
    // Priority on both lists, at the spec's place, with its choices and the words the capture picks it by.
    for (const list of ["work", "personal"]) {
      const spec = TO_DO_SPEC.collections.find((c) => c.key === list)!;
      const want = spec.fields.find((f) => f.key === "priority")!;
      assert.deepEqual(
        fieldsAfter.filter((f) => f.table === list && f.key === "priority").map(({ type, options, description, position }) => ({ type, options, description, position })),
        [{ type: "select", options: want.options, description: want.description, position: spec.fields.indexOf(want) }],
        list,
      );
    }
    // Work's type stays as it was, its id and words too, and so does every value of it: nothing is deleted.
    assert.deepEqual(fieldsAfter.filter((f) => f.key !== "priority"), fieldsBefore);
    assert.ok(fieldsAfter.some((f) => f.table === "work" && f.key === "type"));
    assert.deepEqual(after.records, before.records);
    assert.equal(after.records.find((r) => r.collectionId === tableIds.work && r.data.what === "Investor call")?.data.type, "meeting");
    // The refreshed config shows priority, not the type: Data's column, the form's row and the preview's badge.
    const data = (after.app.config as { data: Record<string, { columns: { field?: string }[]; add: { fields: { field: string }[] } }> }).data;
    assert.deepEqual(data, (appConfigOf(TO_DO_SPEC) as { data: unknown }).data);
    assert.ok(data.work.columns.some((c) => c.field === "priority") && !data.work.columns.some((c) => c.field === "type"));
    assert.ok(data.work.add.fields.some((f) => f.field === "priority") && !data.work.add.fields.some((f) => f.field === "type"));

    // A second run finds nothing to do and changes nothing.
    assert.deepEqual(await lib.upgradeTemplateApps(slug, TO_DO_SPEC, { log: false }), []);
    assert.deepEqual(await fieldsOf(), fieldsAfter);
    assert.deepEqual(await snapshot(tenantId, appId), after);
  });

  /**
   * Aina's Expenses set up, then put back to how revision 9 left it: its cards and frozen config, the Plan's share
   * column alone, and her row holding 20% from 25 Oct. Only the app changes its locked tables and their columns.
   */
  const revisionNine = async () => {
    const slug = await lib.storelahRow(`test-upgrade-r9-${randomUUID().slice(0, 8)}`, EXPENSES_V2);
    slugs.push(slug);
    const [{ id: tenantId }] = await lib.db.insert(lib.t.tenants).values({ name: "templates upgrade test" }).returning({ id: lib.t.tenants.id });
    tenants.push(tenantId);
    const made = await lib.setupTemplate(tenantId, slug, { answers: AINA_ANSWERS, clientKey: `upgrade-${randomUUID()}` }, { today: TODAY });
    assert.ok(made.ok, JSON.stringify(made));
    const appId = await lib.withTenant(
      tenantId,
      async (tx) => {
        const [app] = await tx.select().from(lib.t.apps).where(lib.and(lib.eq(lib.t.apps.tenantId, tenantId), lib.eq(lib.t.apps.slug, made.slug)));
        const [plan] = await tx.select().from(lib.t.collections).where(lib.and(lib.eq(lib.t.collections.appId, app.id), lib.eq(lib.t.collections.key, "plan")));
        await tx.delete(lib.t.fields).where(lib.and(lib.eq(lib.t.fields.collectionId, plan.id), lib.eq(lib.t.fields.key, "save")));
        const keep = EXPENSES_R9.EXPENSES_V2.collections.find((c) => c.key === "plan")!.fields.find((f) => f.key === "keep")!;
        await tx.insert(lib.t.fields).values({ tenantId, collectionId: plan.id, key: keep.key, label: keep.label, type: keep.type, options: keep.options, description: keep.description, position: 1 });
        await tx.update(lib.t.records).set({ data: { from: "2026-10-25", keep: 20 } }).where(lib.eq(lib.t.records.collectionId, plan.id));
        await tx.delete(lib.t.components).where(lib.eq(lib.t.components.appId, app.id));
        const cards = EXPENSES_R9.EXPENSES_V2.components;
        await tx.insert(lib.t.components).values(cards.map((c, position) => ({ tenantId, appId: app.id, type: c.type, version: c.version, title: c.title, config: c.config, position })));
        await tx.update(lib.t.apps).set({ templateRevision: 9, config: { ...app.config, ...appConfigOf(EXPENSES_R9.EXPENSES_V2) } }).where(lib.eq(lib.t.apps.id, app.id));
        return app.id;
      },
      { actor: "app" },
    );
    const planRows = () =>
      lib.withTenant(tenantId, async (tx) => {
        const [plan] = await tx.select().from(lib.t.collections).where(lib.and(lib.eq(lib.t.collections.appId, appId), lib.eq(lib.t.collections.key, "plan")));
        return {
          rows: (await tx.select().from(lib.t.records).where(lib.eq(lib.t.records.collectionId, plan.id))).map((r) => r.data),
          fields: (await tx.select().from(lib.t.fields).where(lib.eq(lib.t.fields.collectionId, plan.id))).map((f) => [f.key, f.type]).sort(),
          planId: plan.id,
        };
      });
    return { slug, tenantId, appId, made, planRows };
  };

  test("an Expenses set up from revision 9 takes revision 10: its Plan row's share becomes its amount, and Spending breakdown is added", async () => {
    const { slug, tenantId, appId, made, planRows } = await revisionNine();
    const plan = async () => {
      const { rows, fields } = await planRows();
      return { rows, fields };
    };
    assert.deepEqual(await plan(), { rows: [{ from: "2026-10-25", keep: 20 }], fields: [["from", "date"], ["keep", "number"]] });
    const before = await snapshot(tenantId, appId);
    assert.equal(before.app.templateRevision, 9);

    assert.deepEqual(await lib.upgradeTemplateApps(slug, EXPENSES_V2, { log: false, today: TODAY }), [appId]);

    const after = await snapshot(tenantId, appId);
    assert.equal(after.app.templateRevision, EXPENSES_V2.revision);
    // The share stays stored; the amount is 20% of the RM 1,270 left in the pay month it starts in (25 Oct – 24 Nov).
    assert.deepEqual(await plan(), {
      rows: [{ from: "2026-10-25", keep: 20, save: 254 }],
      fields: [["from", "date"], ["keep", "number"], ["save", "currency"]],
    });
    // The cards both revisions have keep their ids; Spending breakdown is new (first since revision 11).
    const idOf = (snap: typeof before, key: string) => snap.components.find((c) => c.config.key === key)?.id;
    for (const key of ["pay_month", "daily_spending", "calendar", "salary_breakdown"]) assert.equal(idOf(after, key), idOf(before, key), key);
    assert.equal(idOf(before, "spending_breakdown"), undefined);
    assert.deepEqual(
      after.components.map((c) => c.title),
      EXPENSES_V2.components.map((c) => c.title),
    );
    // The figures stand as they were: the same RM 254 saved this pay month.
    const facts = (await lib.loadMoney(tenantId, made.slug, TODAY))!;
    assert.deepEqual(facts.plan.map((p) => [p.from, p.save, p.keep]), [["2026-10-25", 25_400, 20]]);

    // A second run finds nothing to do and changes nothing.
    assert.deepEqual(await lib.upgradeTemplateApps(slug, EXPENSES_V2, { log: false }), []);
    assert.deepEqual(await snapshot(tenantId, appId), after);
    // The conversion on its own, run again, leaves a row with an amount alone.
    assert.equal(await lib.withTenant(tenantId, (tx) => lib.planInRinggit(tx, tenantId, appId, TODAY), { actor: "app" }), 0);
  });

  test("revision 10 never moves the pay month under way: an earlier row keeps its own month's amount, and this month gets its own", async () => {
    const { slug, tenantId, appId, made, planRows } = await revisionNine();
    // Deploy day in the next pay month (25 Nov – 24 Dec), where a RM 500 bonus came in: 20% of what is left is more now.
    const NOW = "2026-12-01";
    await lib.withTenant(
      tenantId,
      async (tx) => {
        const [income] = await tx.select().from(lib.t.collections).where(lib.and(lib.eq(lib.t.collections.appId, appId), lib.eq(lib.t.collections.key, "income")));
        await tx.insert(lib.t.records).values({ tenantId, collectionId: income.id, data: { source: "Bonus", amount: 500, date: "2026-11-28" }, source: "form" });
      },
      { actor: "app" },
    );
    /** The pay month under way as its pages show it: Savings, Free, per day, and the Daily limit today. */
    const figures = async () => {
      const facts = (await lib.loadMoney(tenantId, made.slug, NOW))!;
      const month = payMonth(facts, currentPm(facts.state, NOW));
      const now = todayOf(facts);
      return { keepAmount: month.keepAmount, free: month.free, perDay: month.perDay, forecast: month.forecast, limit: now.limit, todayFree: now.free };
    };
    const before = await figures();
    assert.equal(before.keepAmount, 35_400, "20% of the RM 1,770 left this pay month");

    assert.deepEqual(await lib.upgradeTemplateApps(slug, EXPENSES_V2, { log: false, today: NOW }), [appId]);

    assert.deepEqual(await figures(), before, "the same figures just before and just after");
    // The row from 25 Oct saves what its own month came to; this pay month's row, at its start, what this one does.
    const { rows } = await planRows();
    const byFrom = [...rows].sort((a, b) => String(a.from).localeCompare(String(b.from)));
    assert.deepEqual(byFrom, [
      { from: "2026-10-25", keep: 20, save: 254 },
      { from: "2026-11-25", keep: 20, save: 354 },
    ]);
    // Idempotent: run again, nothing is converted or added.
    assert.equal(await lib.withTenant(tenantId, (tx) => lib.planInRinggit(tx, tenantId, appId, NOW), { actor: "app" }), 0);
    assert.deepEqual(await lib.plansInRinggit(slug, EXPENSES_V2, 10, NOW), []);
  });

  test("every release converts a Plan row the code from before wrote in percent after the upgrade (the deploy window)", async () => {
    const { slug, tenantId, appId, planRows } = await revisionNine();
    assert.deepEqual(await lib.upgradeTemplateApps(slug, EXPENSES_V2, { log: false, today: TODAY }), [appId]);
    // The code from before, still serving while the release ran, changes the share from the next payday on.
    const { planId } = await planRows();
    await lib.withTenant(tenantId, (tx) => tx.insert(lib.t.records).values({ tenantId, collectionId: planId, data: { from: "2026-11-25", keep: 30 }, source: "app" }), { actor: "app" });
    // The next release: the app is on revision 10 already, so only the conversion runs, once.
    assert.deepEqual(await lib.upgradeTemplateApps(slug, EXPENSES_V2, { log: false, today: TODAY }), []);
    assert.deepEqual(await lib.plansInRinggit(slug, EXPENSES_V2, 10, TODAY), [appId]);
    const row = (await planRows()).rows.find((r) => r.from === "2026-11-25");
    // 30% of the RM 1,270 left from 25 Nov (the same salary and commitments).
    assert.deepEqual(row, { from: "2026-11-25", keep: 30, save: 381 });
    assert.deepEqual(await lib.plansInRinggit(slug, EXPENSES_V2, 10, TODAY), []);
  });

  test("an Expenses set up from revision 10 takes the current revision in place: the cards' new order, To spend and To save, and Home's spent today", async () => {
    const slug = await lib.storelahRow(`test-upgrade-r10-${randomUUID().slice(0, 8)}`, EXPENSES_V2);
    slugs.push(slug);
    const [{ id: tenantId }] = await lib.db.insert(lib.t.tenants).values({ name: "templates upgrade test" }).returning({ id: lib.t.tenants.id });
    tenants.push(tenantId);
    const made = await lib.setupTemplate(tenantId, slug, { answers: AINA_ANSWERS, clientKey: `upgrade-${randomUUID()}` }, { today: TODAY });
    assert.ok(made.ok, JSON.stringify(made));
    // Put back to how revision 10 left it: its cards in its order and its frozen config (Home's card "left today").
    const appId = await lib.withTenant(tenantId, async (tx) => {
      const [app] = await tx.select().from(lib.t.apps).where(lib.and(lib.eq(lib.t.apps.tenantId, tenantId), lib.eq(lib.t.apps.slug, made.slug)));
      await tx.delete(lib.t.components).where(lib.eq(lib.t.components.appId, app.id));
      const cards = EXPENSES_R10.EXPENSES_V2.components;
      await tx.insert(lib.t.components).values(cards.map((c, position) => ({ tenantId, appId: app.id, type: c.type, version: c.version, title: c.title, config: c.config, position })));
      await tx.update(lib.t.apps).set({ templateRevision: 10, config: { ...app.config, ...appConfigOf(EXPENSES_R10.EXPENSES_V2) } }).where(lib.eq(lib.t.apps.id, app.id));
      return app.id;
    });
    const before = await snapshot(tenantId, appId);
    assert.deepEqual(before.components.map((c) => c.title), ["Pay month", "Daily spending", "Calendar", "Salary breakdown", "Spending breakdown", "Add a spend", "Add additional income"]);

    assert.deepEqual(await lib.upgradeTemplateApps(slug, EXPENSES_V2, { log: false, today: TODAY }), [appId]);

    const after = await snapshot(tenantId, appId);
    assert.equal(after.app.templateRevision, EXPENSES_V2.revision);
    // Every card keeps its id, in the board's order: Spending breakdown first, Daily spending last.
    const idOf = (snap: typeof before, title: string) => snap.components.find((c) => c.title === title)?.id;
    assert.deepEqual(after.components.map((c) => c.title), ["Pay month", "Spending breakdown", "Calendar", "Salary breakdown", "Daily spending", "Add a spend", "Add additional income"]);
    for (const c of before.components) assert.equal(idOf(after, c.title), c.id, c.title);
    assert.deepEqual(after.components.find((c) => c.title === "Salary breakdown")?.config, BREAKDOWN_R11.config);
    // Its frozen config takes Home's card, what was spent today; its rows, the Plan's amounts and its engine stay.
    assert.deepEqual(before.app.config?.layout, EXPENSES_R10.EXPENSES_V2.layout);
    assert.deepEqual(after.app.config, { ...before.app.config, ...appConfigOf(EXPENSES_V2) });
    assert.deepEqual(after.app.config?.layout, { ...EXPENSES_V2.layout, home: { ...EXPENSES_V2.layout?.home, card: EXPENSES_CARD } });
    assert.equal(EXPENSES_CARD.caption, "spent today");
    assert.deepEqual(after.records, before.records);
    assert.deepEqual(after.app.engineState, before.app.engineState);

    // A second run finds nothing to do and changes nothing.
    assert.deepEqual(await lib.upgradeTemplateApps(slug, EXPENSES_V2, { log: false, today: TODAY }), []);
    assert.deepEqual(await snapshot(tenantId, appId), after);
  });

  test("an Expenses on revision 11 takes the current revision in place: the salary shown until the eye hides it, the cards the spec's", async () => {
    const slug = await lib.storelahRow(`test-upgrade-r11-${randomUUID().slice(0, 8)}`, EXPENSES_V2);
    slugs.push(slug);
    const [{ id: tenantId }] = await lib.db.insert(lib.t.tenants).values({ name: "templates upgrade test" }).returning({ id: lib.t.tenants.id });
    tenants.push(tenantId);
    const made = await lib.setupTemplate(tenantId, slug, { answers: AINA_ANSWERS, clientKey: `upgrade-${randomUUID()}` }, { today: TODAY });
    assert.ok(made.ok, JSON.stringify(made));
    type State = Record<string, { default: unknown }>;
    const stateOf = (config: Record<string, unknown>) => config.state as State | undefined;
    // Put back to how revision 11 left it: the same cards, each that shares the eye with the salary hidden by default.
    const appId = await lib.withTenant(tenantId, async (tx) => {
      const [app] = await tx.select().from(lib.t.apps).where(lib.and(lib.eq(lib.t.apps.tenantId, tenantId), lib.eq(lib.t.apps.slug, made.slug)));
      for (const c of await tx.select().from(lib.t.components).where(lib.eq(lib.t.components.appId, app.id))) {
        const state = stateOf(c.config);
        if (!state?.showIncome) continue;
        const config = { ...c.config, state: { ...state, showIncome: { ...state.showIncome, default: false } } };
        await tx.update(lib.t.components).set({ config }).where(lib.eq(lib.t.components.id, c.id));
      }
      await tx.update(lib.t.apps).set({ templateRevision: 11 }).where(lib.eq(lib.t.apps.id, app.id));
      return app.id;
    });
    const before = await snapshot(tenantId, appId);
    const shownByDefault = (snap: typeof before) =>
      snap.components.flatMap((c) => (stateOf(c.config)?.showIncome ? [[c.title, stateOf(c.config)?.showIncome.default]] : []));
    assert.deepEqual(shownByDefault(before), [["Pay month", false], ["Calendar", false], ["Salary breakdown", false]]);

    assert.deepEqual(await lib.upgradeTemplateApps(slug, EXPENSES_V2, { log: false, today: TODAY }), [appId]);

    const after = await snapshot(tenantId, appId);
    // 12, then 13 (round 93: the pay month by its month's short name, a calendar day's empty words).
    assert.equal(after.app.templateRevision, EXPENSES_V2.revision);
    assert.deepEqual(shownByDefault(after), [["Pay month", true], ["Calendar", true], ["Salary breakdown", true]]);
    // Every card keeps its id and its place, and the cards are the spec's; its rows, frozen config and engine stay.
    assert.deepEqual(after.components.map((c) => [c.id, c.title]), before.components.map((c) => [c.id, c.title]));
    for (const card of EXPENSES_V2.components.filter((c) => c.type === "blocks")) {
      assert.deepEqual(after.components.find((c) => c.title === card.title)?.config, card.config, card.title);
    }
    assert.deepEqual(after.records, before.records);
    assert.deepEqual(after.app.config, before.app.config);
    assert.deepEqual(after.app.engineState, before.app.engineState);

    // A second run finds nothing to do and changes nothing.
    assert.deepEqual(await lib.upgradeTemplateApps(slug, EXPENSES_V2, { log: false, today: TODAY }), []);
    assert.deepEqual(await snapshot(tenantId, appId), after);
  });

  test("a To-do adopted from revision 9 takes revision 10: the week in its Schedule card, Calendar over the month", async () => {
    const slug = await lib.storelahRow(`test-upgrade-todo-r9-${randomUUID().slice(0, 8)}`, TODO_R9.TO_DO_SPEC);
    slugs.push(slug);
    const [{ id: tenantId }] = await lib.db.insert(lib.t.tenants).values({ name: "templates upgrade test" }).returning({ id: lib.t.tenants.id });
    tenants.push(tenantId);
    const adopted = await lib.adoptTemplate(tenantId, slug);
    assert.ok(adopted.ok, JSON.stringify(adopted));
    const [{ id: appId }] = await lib.withTenant(tenantId, (tx) =>
      tx.select({ id: lib.t.apps.id }).from(lib.t.apps).where(lib.and(lib.eq(lib.t.apps.tenantId, tenantId), lib.eq(lib.t.apps.slug, adopted.value.slug))),
    );
    const before = await snapshot(tenantId, appId);
    assert.equal(before.app.templateRevision, 9);

    assert.deepEqual(await lib.upgradeTemplateApps(slug, TO_DO_SPEC, { log: false }), [appId]);

    const after = await snapshot(tenantId, appId);
    assert.equal(after.app.templateRevision, TO_DO_SPEC.revision);
    assert.deepEqual(after.components.map((c) => c.id), before.components.map((c) => c.id));
    assert.deepEqual(after.components.map((c) => c.title), ["Schedule", "Calendar", "Add to Work", "Add to Personal"]);
    assert.deepEqual(after.components[0].config, WEEK_CARD.config);
    assert.deepEqual(after.records, before.records);
    assert.deepEqual(await lib.upgradeTemplateApps(slug, TO_DO_SPEC, { log: false }), []);
  });

  test("a To-do on revision 10 takes 11: both lists' time a clock field, and a row with an impossible time keeps it and saves other edits", async () => {
    const slug = await lib.storelahRow(`test-upgrade-todo-r10-${randomUUID().slice(0, 8)}`, TO_DO_SPEC);
    slugs.push(slug);
    const { tenantId, appId } = await todoRevisionOne(slug);
    await lib.upgradeTemplateApps(slug, TO_DO_SPEC, { log: false });
    // Put back to how revision 10 left it: a time that takes any text, and the founder's row from an older build.
    const tables = await lib.withTenant(
      tenantId,
      async (tx) => {
        const lists = await tx.select({ id: lib.t.collections.id, key: lib.t.collections.key }).from(lib.t.collections).where(lib.eq(lib.t.collections.appId, appId));
        await tx.update(lib.t.fields).set({ options: {} }).where(lib.and(lib.inArray(lib.t.fields.collectionId, lists.map((c) => c.id)), lib.eq(lib.t.fields.key, "time")));
        await tx.update(lib.t.apps).set({ templateRevision: 10 }).where(lib.eq(lib.t.apps.id, appId));
        return Object.fromEntries(lists.map((c) => [c.key, c.id]));
      },
      { actor: "app" },
    );
    const [car] = await lib.withTenant(tenantId, (tx) =>
      tx
        .insert(lib.t.records)
        .values({ tenantId, collectionId: tables.personal, data: { what: "Send the car for repair", date: TODAY, time: "06:86", done: false }, source: "form" })
        .returning({ id: lib.t.records.id }),
    );
    const times = () =>
      lib.withTenant(tenantId, (tx) =>
        tx
          .select({ table: lib.t.collections.key, options: lib.t.fields.options, description: lib.t.fields.description })
          .from(lib.t.fields)
          .innerJoin(lib.t.collections, lib.eq(lib.t.collections.id, lib.t.fields.collectionId))
          .where(lib.and(lib.eq(lib.t.collections.appId, appId), lib.eq(lib.t.fields.key, "time"))),
      );
    const before = await snapshot(tenantId, appId);

    assert.deepEqual(await lib.upgradeTemplateApps(slug, TO_DO_SPEC, { log: false }), [appId]);

    const after = await snapshot(tenantId, appId);
    assert.equal(after.app.templateRevision, TO_DO_SPEC.revision);
    assert.deepEqual((await times()).map((f) => f.options), [{ clock: true }, { clock: true }]);
    // No row is rewritten, the impossible time included.
    assert.deepEqual(after.records, before.records);
    assert.equal(after.records.find((r) => r.id === car.id)?.data.time, "06:86");
    // That row still saves another edit, and the drawer's whole form with its time as it was; a new impossible time
    // is refused on every path, a real one saved.
    assert.deepEqual(await lib.changeRecord(tenantId, car.id, { notes: "Bring the warranty card" }, "person"), { ok: true, id: car.id });
    assert.deepEqual(await lib.changeRecord(tenantId, car.id, { what: "Send the car in", time: "06:86", priority: "normal" }, "person"), { ok: true, id: car.id });
    const refused = await lib.changeRecord(tenantId, car.id, { time: "07:86" }, "person");
    assert.equal(refused?.ok, false);
    assert.equal((await lib.createRecord(tenantId, tables.personal, { what: "Dentist", time: "24:00" }, "form", "person"))?.ok, false);
    assert.deepEqual(await lib.changeRecord(tenantId, car.id, { time: "06:08" }, "person"), { ok: true, id: car.id });
    const [row] = await lib.withTenant(tenantId, (tx) => tx.select({ data: lib.t.records.data }).from(lib.t.records).where(lib.eq(lib.t.records.id, car.id)));
    assert.deepEqual([row.data.what, row.data.notes, row.data.time], ["Send the car in", "Bring the warranty card", "06:08"]);

    assert.deepEqual(await lib.upgradeTemplateApps(slug, TO_DO_SPEC, { log: false }), []);
  });
});
