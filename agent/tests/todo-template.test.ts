/**
 * To-do on Postgres (packages/shared/src/templates/todo.ts, docs/design/todo-template/README.md):
 *  - "Use this template" makes it as it is, with its layout fixed and both lists open, once per account: a second
 *    adoption is refused with the first one's slug;
 *  - a to-do moves between Work and Personal through PATCH /api/records/[id]'s `collectionId` (changeRecord): it keeps
 *    its id, when it was added and its priority (one from before priority is Normal), an edit going with it, and the
 *    capture that saved it follows it; never to another app's table, and never an app's row;
 *  - the voice agent's move writes the same row as the drawer's (movedRow);
 *  - the week and the month read each list's dated to-dos by day and count what's left, as the template's preview does
 *    over the same rows: an undated one is on no day, a done one only in the day's list, one never ticked still to do;
 *    a yes or no never set reads as no in every filter, on Postgres as in a preview;
 *  - Data pages a list in the order the apps draw it (tableModel): open ones first, never ticked among them, then by day
 *    and time, undated last, across pages; and its search finds a row by the words it shows, and only those;
 *  - Home's Recently added reads each list newest added first (`order=added`), a page of 50, done ones and undated
 *    ones too, a moved to-do by when it was first added, and its search (`q`) looks through every row the same way;
 *  - the web's date filter (Data page `period`) leaves an undated to-do out of its page and its count;
 *  - a drawer reads one to-do by its id (GET /api/records/[id]), however deep in its list's pages, with the list it's in
 *    now; another tenant's is not found;
 *  - Claude's count by done agrees with its count where done is false, and so does the voice agent's: a spoken "not
 *    done" and a count by done both take a to-do never ticked as not done;
 *  - a to-do added with no day is dated today in the app's time zone, Claude's and a typed one alike, while a day given
 *    is kept and the drawer's "No date" (sent as none) leaves it undated.
 *
 * Needs a real, migrated Postgres, so it is skipped unless TEST_DATABASE_URL is set (see tenant-isolation.test.ts).
 */
import { after, before, describe, test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import type { BlocksData } from "@storelah/shared/records/component-data";
import { APP_ROW_REASON } from "@storelah/shared/records/write-policy";
import type { BlocksConfig } from "@storelah/shared/registry/types/blocks";
import type { TemplateSpec } from "@storelah/shared/templates/spec";
import { MONTH_CARD, TO_DO_SPEC, WEEK_CARD } from "@storelah/shared/templates/todo";
import { limSample, TO_DO_TODAY } from "@storelah/shared/templates/todo-sample";

const url = process.env.TEST_DATABASE_URL;
const skip = url ? false : "set TEST_DATABASE_URL to a migrated throwaway Postgres to run it";
// The db client reads DATABASE_URL when it is loaded: point it at the test database first.
if (url) process.env.DATABASE_URL = url;

async function load() {
  const [client, t, drizzle, apps, blueprint, spec, templates, change, blocks, preview, overview, rows, fixtures, agent, dataView] = await Promise.all([
    import("@/lib/db/client"),
    import("@/lib/db/schema"),
    import("drizzle-orm"),
    import("@/lib/apps"),
    import("@/lib/ai/blueprint"),
    import("@/lib/templates/spec"),
    import("@/lib/templates/templates"),
    import("@/lib/record-change"),
    import("@/lib/blocks-data"),
    import("@storelah/shared/templates/preview-data"),
    import("@storelah/shared/templates/preview-overview"),
    import("./fixtures/storelah-row"),
    import("./fixtures/templates"),
    import("../db/write"),
    import("@storelah/shared/templates/data-view"),
  ]);
  const records = await import("@/lib/records");
  return { ...client, t, ...drizzle, ...apps, ...blueprint, toBlueprint: spec.toBlueprint, ...templates, ...change, ...blocks, ...preview, ...overview, ...rows, ...fixtures, agent, ...dataView, tablePage: records.tablePage, entryAggregate: records.entryAggregate, recordRow: records.recordRow };
}
type Lib = Awaited<ReturnType<typeof load>>;

const lim = limSample(TO_DO_TODAY);
/** To-do as the seed publishes it, with Lim's week as its preview. */
const PUBLISHED: TemplateSpec = {
  ...TO_DO_SPEC,
  preview: { today: TO_DO_TODAY, records: { work: lim.work.rows, personal: lim.personal.rows }, added: { work: lim.work.added, personal: lim.personal.added } },
};

describe("the To-do template", { skip }, () => {
  let lib: Lib;
  const tenants: string[] = [];
  /** To-do as one of Storelah's templates, under a test slug, listed again before each adoption (storelahRow). */
  const slug = `test-todo-${randomUUID().slice(0, 8)}`;

  before(async () => {
    lib = await load();
    await lib.storelahRow(slug, PUBLISHED, { name: "To-do" });
  });

  after(async () => {
    if (tenants.length) await lib.db.delete(lib.t.tenants).where(lib.inArray(lib.t.tenants.id, tenants));
    await lib.dropStorelahRows([slug]);
    await lib.pool.end();
  });

  /** A tenant of its own with To-do adopted: its bundle and each list's table id. */
  const adopted = async () => {
    const [{ id: tenantId }] = await lib.db.insert(lib.t.tenants).values({ name: "to-do test" }).returning({ id: lib.t.tenants.id });
    tenants.push(tenantId);
    // Listed again right before each use: the seed's retiring step, run in another file meanwhile, takes it off.
    await lib.storelahRow(slug, PUBLISHED, { name: "To-do" });
    const made = await lib.adoptTemplate(tenantId, slug);
    assert.ok(made.ok, made.ok ? "" : made.errors.join("; "));
    const bundle = (await lib.getAppBundle(tenantId, made.value.slug))!;
    const table = (key: string) => bundle.collections.find((c) => c.key === key)!.id;
    return { tenantId, slug: made.value.slug, bundle, work: table("work"), personal: table("personal") };
  };
  type Adopted = Awaited<ReturnType<typeof adopted>>;

  const insert = async (to: Adopted, collectionId: string, data: Record<string, unknown>, o: { source?: string; createdAt?: Date } = {}) => {
    const [row] = await lib.withTenant(
      to.tenantId,
      (tx) => tx.insert(lib.t.records).values({ tenantId: to.tenantId, collectionId, data, source: o.source ?? "form", ...(o.createdAt ? { createdAt: o.createdAt } : {}) }).returning(),
      o.source === "app" ? { actor: "app" } : {},
    );
    return row;
  };
  const stored = async (to: Adopted, id: string) => (await lib.withTenant(to.tenantId, (tx) => tx.select().from(lib.t.records).where(lib.eq(lib.t.records.id, id))))[0];
  /** The values a row says: validateRecord stores every field of its table, null where none was given. */
  const said = (data: Record<string, unknown>) => Object.fromEntries(Object.entries(data).filter(([, v]) => v != null));

  test("Use this template makes it as it is, its layout fixed, once per account", async () => {
    const to = await adopted();
    assert.equal(to.bundle.app.templateSlug, slug);
    const config = to.bundle.app.config as { minCatalogue?: number; layout?: { fixed?: boolean; lists?: string[] } };
    assert.deepEqual([config.minCatalogue, config.layout?.fixed, config.layout?.lists], [5, true, ["work", "personal"]]);
    assert.deepEqual(to.bundle.collections.map((c) => [c.key, c.writePolicy, c.schemaLocked]), [["work", "open", true], ["personal", "open", true]]);
    // Revision 10 (board round 78, tdWeekCard): the week is a card titled "Schedule".
    assert.deepEqual(to.bundle.components.filter((c) => c.type === "blocks").map((c) => c.title), ["Schedule", "Calendar"]);

    assert.deepEqual(await lib.templateAppOf(to.tenantId, slug, PUBLISHED), { slug: to.slug, name: "To-do" });
    assert.deepEqual(await lib.adoptTemplate(to.tenantId, slug), { ok: false, status: 409, errors: ["You already have To-do. Open it from Home."], slug: to.slug });
  });

  test("a to-do added with no day is today's; a day given is kept, and the drawer's No date leaves it undated", async () => {
    const to = await adopted();
    const { createRecord } = await import("@/lib/record-create");
    const { localToday } = await import("@/lib/format");
    const add = async (data: Record<string, unknown>, source = "form", actor: "person" | "claude" = "person") => {
      const made = await createRecord(to.tenantId, to.work, data, source, actor);
      assert.ok(made?.ok, JSON.stringify(made));
      return (await stored(to, made.id)).data as Record<string, unknown>;
    };
    // Today by the app's time zone (APP_TZ), as Claude adds it with no day and as a form leaves the day out.
    assert.equal((await add({ what: "Standup" }, "mcp", "claude")).date, localToday());
    // Claude's null is a blank, not a "No date": add_entry drops it and fills today, as it says it does.
    assert.equal((await add({ what: "Standup", date: null }, "mcp", "claude")).date, localToday());
    assert.equal((await add({ what: "Standup", date: "" })).date, localToday());
    // A day given is kept.
    assert.equal((await add({ what: "Dentist", date: "2026-11-19", time: "15:00" })).date, "2026-11-19");
    // "No date" in the drawer sends none: the person's own choice stays undated.
    assert.equal((await add({ what: "Someday", date: null, time: null })).date, null);
    // A build on catalogue 3 or 4 sent its "No date" as "": POST /api/records reads it as a newer build's none. The web's
    // blank, an older build's before To-do and a newer build's stay a day left out.
    const { olderBuildBlanks } = await import("@/lib/form-entry");
    assert.equal((await add(olderBuildBlanks({ what: "Someday", date: "", time: "" }, 4))).date, null);
    assert.deepEqual(olderBuildBlanks({ what: "Someday", date: "" }, 3), { what: "Someday", date: null });
    for (const catalogue of [Infinity, 5, 2, 0]) assert.deepEqual(olderBuildBlanks({ what: "Standup", date: "" }, catalogue), { what: "Standup", date: "" });
  });

  test("a to-do moves between Work and Personal, keeping its id and when it was added", async () => {
    const to = await adopted();
    const added = new Date("2026-11-13T11:47:00+08:00");
    const bug = await insert(to, to.work, { what: "Fix the login bug", priority: "high", date: "2026-11-13", done: false }, { createdAt: added });
    assert.deepEqual(await lib.changeRecord(to.tenantId, bug.id, {}, "person", undefined, to.personal), { ok: true, id: bug.id });
    const moved = await stored(to, bug.id);
    assert.equal(moved.collectionId, to.personal);
    assert.deepEqual(said(moved.data), { what: "Fix the login bug", priority: "high", date: "2026-11-13", done: false });
    assert.deepEqual([moved.source, moved.createdAt.toISOString()], ["form", added.toISOString()]);

    // Back to Work it keeps its priority, and what was said with the move is saved with it.
    assert.deepEqual(await lib.changeRecord(to.tenantId, bug.id, { what: "Fix the Android login bug", time: "10:00" }, "claude", undefined, to.work), { ok: true, id: bug.id });
    const back = await stored(to, bug.id);
    assert.equal(back.collectionId, to.work);
    assert.deepEqual(said(back.data), { what: "Fix the Android login bug", priority: "high", date: "2026-11-13", time: "10:00", done: false });
    assert.equal(back.createdAt.toISOString(), added.toISOString());

    // To its own table it's an edit, as before.
    assert.deepEqual(await lib.changeRecord(to.tenantId, bug.id, { done: true }, "person", undefined, to.work), { ok: true, id: bug.id });
    assert.equal((await stored(to, bug.id)).data.done, true);
  });

  test("a said to-do filed in the wrong list moves, and the capture that saved it follows it", async () => {
    const to = await adopted();
    const dentist = await insert(to, to.work, { what: "Dentist", priority: "low", date: "2026-11-19", time: "15:00" }, { source: "voice" });
    const [capture] = await lib.withTenant(to.tenantId, (tx) =>
      tx
        .insert(lib.t.captures)
        .values({ tenantId: to.tenantId, kind: "voice", status: "saved", transcript: "dentist Thursday 3pm", collectionId: to.work, recordIds: [dentist.id], entries: [dentist.data] })
        .returning({ id: lib.t.captures.id }),
    );
    assert.deepEqual(await lib.changeRecord(to.tenantId, dentist.id, {}, "person", undefined, to.personal), { ok: true, id: dentist.id });
    const [after] = await lib.withTenant(to.tenantId, (tx) => tx.select().from(lib.t.captures).where(lib.eq(lib.t.captures.id, capture.id)));
    assert.equal(after.collectionId, to.personal);
    assert.deepEqual(after.entries?.map(said), [{ what: "Dentist", priority: "low", date: "2026-11-19", time: "15:00" }]);
  });

  test("the voice agent's move writes the row the drawer's does: a to-do from before priority is Normal", async () => {
    const to = await adopted();
    const dentist = { what: "Dentist", date: "2026-11-19", time: "15:00", done: false };
    const [byVoice, byDrawer] = [await insert(to, to.personal, dentist, { source: "voice" }), await insert(to, to.personal, dentist)];
    const work = to.bundle.collections.find((c) => c.key === "work")!;
    const table = { key: "work", collectionId: to.work, collectionKey: "work", label: "Work", description: "", app: to.bundle.app, fields: work.fields, requiredFieldKeys: [] };
    const moved = await lib.agent.moveRecord(to.tenantId, byVoice.id, to.work, table as unknown as Parameters<Lib["agent"]["moveRecord"]>[3]);
    assert.deepEqual(said(moved?.data ?? {}), { ...dentist, priority: "normal" });
    assert.deepEqual(await lib.changeRecord(to.tenantId, byDrawer.id, {}, "person", undefined, to.work), { ok: true, id: byDrawer.id });
    assert.deepEqual((await stored(to, byVoice.id)).data, (await stored(to, byDrawer.id)).data);
  });

  test("a to-do never moves to another app's table, and an app's row never moves", async () => {
    const to = await adopted();
    const standup = await insert(to, to.work, { what: "Standup", priority: "normal", date: "2026-11-16" });
    // Another app of the same account: its table is no list of To-do's.
    const { appId } = await lib.applyBlueprint(to.tenantId, "gym", lib.toBlueprint(lib.ALL_TEMPLATES.find((d) => d.slug === "exercise")!.spec));
    const [elsewhere] = await lib.withTenant(to.tenantId, (tx) => tx.select({ id: lib.t.collections.id }).from(lib.t.collections).where(lib.eq(lib.t.collections.appId, appId)));
    assert.deepEqual(await lib.changeRecord(to.tenantId, standup.id, {}, "person", undefined, elsewhere.id), { ok: false, errors: [lib.OTHER_APP_TABLE] });
    assert.deepEqual(await lib.changeRecord(to.tenantId, standup.id, {}, "person", undefined, randomUUID()), { ok: false, errors: [lib.OTHER_APP_TABLE] });
    const appRow = await insert(to, to.work, { what: "Added by the app" }, { source: "app" });
    assert.deepEqual(await lib.changeRecord(to.tenantId, appRow.id, {}, "person", undefined, to.personal), { ok: false, errors: [APP_ROW_REASON] });
    assert.equal((await stored(to, standup.id)).collectionId, to.work);
  });

  test("the week and the month read what the template's preview reads over the same to-dos", async () => {
    const to = await adopted();
    for (const key of ["work", "personal"] as const) {
      for (const [i, data] of lim[key].rows.entries()) await insert(to, to[key], data, { createdAt: new Date(lim[key].added[i]) });
    }
    const card = (config: unknown): Promise<BlocksData> => {
      const cfg = config as BlocksConfig;
      const col = to.bundle.collections.find((c) => c.key === cfg.collection)!;
      const related = (key: string) => {
        const other = to.bundle.collections.find((c) => c.key === key);
        return other ? { col: other, filters: [] } : undefined;
      };
      return lib.loadBlocks({ tenantId: to.tenantId, col, filters: [], today: TO_DO_TODAY, related, config: cfg });
    };
    const noIds = (data: BlocksData) => JSON.parse(JSON.stringify(data, (k, v) => (k === "id" && typeof v === "string" ? "-" : v))) as unknown;
    const tables = lib.previewTables(PUBLISHED, lib.previewRecords(PUBLISHED, TO_DO_TODAY), TO_DO_TODAY);
    for (const config of [WEEK_CARD.config, MONTH_CARD.config]) {
      const cfg = config as unknown as BlocksConfig;
      assert.deepEqual(noIds(await card(cfg)), noIds(lib.previewBlocks(tables.get(cfg.collection)!, cfg, TO_DO_TODAY, tables)), cfg.key);
    }
    const week = await card(WEEK_CARD.config);
    const today = week.pages![week.window!.current].reads.work;
    assert.ok(today.kind === "days");
    assert.deepEqual(today.days.map((d) => d.day), ["2026-11-12", "2026-11-13", "2026-11-15"], "the undated ideas are on no day");
    assert.deepEqual([week.reads.workLeft, week.reads.personalLeft], [{ kind: "value", value: 3 }, { kind: "value", value: 2 }]);
    // The summary's sets: 1 overdue (the login bug), 2 and 2 due today, 2 and 1 tomorrow (next week's Monday, as
    // Sunday's tomorrow is), none left of this week after it; and 16 still to do from today on (9 Work, 7 Personal).
    const count = (read: string) => {
      const r = week.reads[read];
      assert.ok(r.kind === "rows");
      return r.count;
    };
    assert.deepEqual(
      ["overWork", "overPersonal", "todayWork", "todayPersonal", "tomorrowWork", "tomorrowPersonal", "weekWork", "weekPersonal"].map(count),
      [1, 0, 2, 2, 2, 1, 0, 0],
    );
    assert.deepEqual([week.reads.aheadWork, week.reads.aheadPersonal], [{ kind: "value", value: 9 }, { kind: "value", value: 7 }]);

    // A to-do said with no done at all is still to do; once ticked, it's off the count but stays on its day.
    const call = await insert(to, to.personal, { what: "Call the bank", date: TO_DO_TODAY });
    assert.deepEqual((await card(WEEK_CARD.config)).reads.personalLeft, { kind: "value", value: 3 });
    assert.deepEqual(await lib.changeRecord(to.tenantId, call.id, { done: true }, "person"), { ok: true, id: call.id });
    const after = await card(WEEK_CARD.config);
    assert.deepEqual(after.reads.personalLeft, { kind: "value", value: 2 });
    const personal = after.pages![after.window!.current].reads.personal;
    assert.ok(personal.kind === "days" && personal.days.at(-1)!.rows.some((r) => r.id === call.id));
  });

  test("a yes or no never set reads as no in every filter, on Postgres as in the preview", async () => {
    const to = await adopted();
    const rows: Record<string, string | boolean | null>[] = [{ what: "ticked", done: true }, { what: "unticked", done: false }, { what: "never", done: null }, { what: "unsaid" }];
    for (const data of rows) await insert(to, to.work, data);
    const ops = [["eq", true], ["neq", true], ["eq", false], ["neq", false]] as const;
    const reads = Object.fromEntries(ops.map(([op, value]) => [`${op}${value}`, { kind: "rows", filters: [{ field: "done", op, value }] }]));
    const cfg = { key: "filters", collection: "work", summary: { figure: 0, caption: "x" }, reads, tree: { b: "text", id: "t", text: "x" } } as unknown as BlocksConfig;
    const col = to.bundle.collections.find((c) => c.key === "work")!;
    const onPostgres = await lib.loadBlocks({ tenantId: to.tenantId, col, filters: [], today: TO_DO_TODAY, related: () => undefined, config: cfg });
    const tables = lib.previewTables({ collections: TO_DO_SPEC.collections }, { work: rows, personal: [] }, TO_DO_TODAY);
    const inPreview = lib.previewBlocks(tables.get("work")!, cfg, TO_DO_TODAY, tables);
    const whats = (data: BlocksData) => Object.fromEntries(Object.entries(data.reads).map(([k, r]) => [k, r.kind === "rows" ? r.rows.map((x) => x.data.what).sort() : []]));
    assert.deepEqual(whats(onPostgres), { eqtrue: ["ticked"], neqtrue: ["never", "unsaid", "unticked"], eqfalse: ["never", "unsaid", "unticked"], neqfalse: ["ticked"] });
    assert.deepEqual(whats(inPreview), whats(onPostgres));
  });

  test("Data's search finds a to-do by the words its row shows, and only those", async () => {
    const to = await adopted();
    for (const data of [
      { what: "Review the pricing deck", priority: "high", date: "2026-11-15", time: "20:00", done: false },
      { what: "Investor call", priority: "normal", date: "2026-11-12", time: "11:00", done: true },
      // From before priority (revision 8): Work's old type kept, no priority: Normal, which shows nothing.
      { what: "Fix the login bug", type: "task", date: "2026-11-13" },
      { what: "Plan the team offsite", priority: "low" },
    ]) {
      await insert(to, to.work, data);
    }
    const col = (await lib.getCollectionContext(to.tenantId, to.work))!;
    const all = (await lib.tableRowsPage(to.tenantId, col, null, null)).rows;
    const drawn = lib.tableModel(col.fields, lib.tableDataOf(to.bundle.app.config).work, all, null).rows;
    const what = new Map(all.map((r) => [r.id, String(r.data.what)]));
    const found = async (q: string) => (await lib.tableRowsPage(to.tenantId, col, null, q)).rows.map((r) => String(r.data.what)).sort();
    // The server finds exactly what the apps find in the words they draw (When "15 November, 8 pm", Done "Yes").
    for (const q of ["8 pm", "November", "13 nov", "11 am", "yes", "High", "normal", "low", "offsite", "Task", "20:00", "2026"]) {
      assert.deepEqual(await found(q), lib.matchTableRows(drawn, q).map((r) => what.get(r.id)!).sort(), q);
    }
    assert.deepEqual(await found("8 pm"), ["Review the pricing deck"]);
    assert.deepEqual(await found("yes"), ["Investor call"]);
    assert.deepEqual(await found("November"), ["Fix the login bug", "Investor call", "Review the pricing deck"], "an undated one is on no day");
    assert.deepEqual(await found("20:00"), [], "a time as stored isn't shown");
    // Round 93: Normal priority has no label, so nothing is found by it; one with no priority is Normal too.
    assert.deepEqual(await found("normal"), [], "Normal shows nothing, so it is found by nothing");
    assert.deepEqual(await found("Task"), [], "Work's old type is shown nowhere");
    assert.deepEqual(await found("2026"), [], "When has no year");
  });

  test("Claude's count by done agrees with its count where done is false: never ticked is no", async () => {
    const to = await adopted();
    const rows: Record<string, string | boolean | null>[] = [{ what: "ticked", done: true }, { what: "unticked", done: false }, { what: "never", done: null }, { what: "unsaid" }];
    for (const data of rows) await insert(to, to.work, data);
    const col = (await lib.getCollectionContext(to.tenantId, to.work))!;
    const everything = { match: "all" as const, conditions: [], range: null };
    const byDone = await lib.entryAggregate(to.tenantId, col, everything, [], { field: "done" });
    assert.deepEqual(byDone.buckets.map((b) => [b.key, b.count]).sort(), [["false", 3], ["true", 1]]);
    const notDone = await lib.entryAggregate(to.tenantId, col, { ...everything, conditions: [{ field: "done", op: "eq", value: false }] }, [], undefined);
    assert.equal(notDone.total.count, byDone.buckets.find((b) => b.key === "false")?.count);
  });

  test("the voice agent reads a to-do never ticked as not done: \"what's not done\" and a count by done agree", async () => {
    const to = await adopted();
    const rows: Record<string, string | boolean | null>[] = [{ what: "ticked", done: true }, { what: "unticked", done: false }, { what: "never", done: null }, { what: "unsaid" }];
    for (const data of rows) await insert(to, to.work, data);
    const [tools, schemaMod, config] = await Promise.all([import("../llm/tools"), import("../db/schema"), import("../config")]);
    const cache = await schemaMod.SchemaCache.create(to.tenantId, config.agentConfig());
    const deps = { tenantId: to.tenantId, schema: () => cache.current(), timeZone: "Asia/Kuala_Lumpur" };
    const notDone = await tools.getRecords(deps, { table: "Work", filters: [{ field: "done", equals: false }], limit: 10 });
    assert.match(notDone, /^Work, 3 matching entries/, notDone);
    assert.doesNotMatch(notDone, /What: ticked/);
    assert.match(await tools.getRecords(deps, { table: "Work", filters: [{ field: "done", equals: "yes" }] }), /^Work, 1 matching entry/);
    const byDone = await tools.getSummary(deps, { table: "Work", period: "all", metric: "count", group_by: "done" });
    assert.match(byDone, /\nno: 3 \(3\)\nyes: 1 \(1\)$/, byDone);
    assert.match(await tools.getSummary(deps, { table: "Work", period: "all", metric: "count", filters: [{ field: "done", equals: "no" }] }), /count = 3 \(3 entries\)/);
  });

  test("Recently added reads each list newest added first, a page of 50, done, undated and moved ones too", async () => {
    const to = await adopted();
    const at = (minutes: number) => new Date(Date.parse("2026-11-15T09:41:00+08:00") - minutes * 60_000);
    // 55 Work to-dos added a minute apart, the oldest first, so the entry numbers follow when they were added; then one
    // added long ago, moved in from Personal, whose number is the newest here.
    for (let i = 0; i < 55; i++) {
      const data: Record<string, unknown> = { what: `Work ${i}`, priority: "normal", done: i % 4 === 0 };
      if (i % 3) data.date = "2026-11-16";
      await insert(to, to.work, data, { createdAt: at(1000 - i) });
    }
    const call = await insert(to, to.personal, { what: "Call Mum", date: "2026-11-15", time: "20:00" }, { createdAt: at(2000) });
    await insert(to, to.personal, { what: "Buy groceries" }, { createdAt: at(10) });
    assert.deepEqual(await lib.changeRecord(to.tenantId, call.id, {}, "person", undefined, to.work), { ok: true, id: call.id });

    const newest = async (id: string, cursor: string | null = null) =>
      lib.tableRowsPage(to.tenantId, (await lib.getCollectionContext(to.tenantId, id))!, cursor, null, "added");
    const work = await newest(to.work);
    const names = work.rows.map((r) => r.data.what);
    assert.equal(work.rows.length, 50);
    assert.deepEqual(names.slice(0, 3), ["Work 54", "Work 53", "Work 52"]);
    assert.ok(work.rows.some((r) => r.data.done === true), "done ones are listed");
    assert.ok(work.rows.some((r) => r.data.date == null), "so are undated ones");
    assert.ok(!names.includes("Call Mum"), "moved in, it was added long ago: past the newest 50");
    const stamps = work.rows.map((r) => r.createdAt);
    assert.deepEqual(stamps, [...stamps].sort().reverse(), "newest added first");
    // The rest come by offset, the moved one last of all.
    const rest = await newest(to.work, work.nextCursor);
    assert.deepEqual(rest.rows.map((r) => r.data.what), ["Work 4", "Work 3", "Work 2", "Work 1", "Work 0", "Call Mum"]);
    assert.equal(rest.nextCursor, null);
    const personal = await newest(to.personal);
    assert.deepEqual(personal.rows.map((r) => r.data.what), ["Buy groceries"]);
    assert.equal(personal.nextCursor, null);
    // Recently added's search (board v103): `q` with `order=added` looks through every row, not only the newest 50,
    // newest added first, and says how many match.
    const searched = async (id: string, q: string) =>
      lib.tableRowsPage(to.tenantId, (await lib.getCollectionContext(to.tenantId, id))!, null, q, "added");
    const found = await searched(to.work, "work 1");
    assert.deepEqual(found.rows.map((r) => r.data.what), ["Work 19", "Work 18", "Work 17", "Work 16", "Work 15", "Work 14", "Work 13", "Work 12", "Work 11", "Work 10", "Work 1"]);
    assert.equal(found.matched, 11);
    assert.deepEqual((await searched(to.work, "call mum")).rows.map((r) => r.data.what), ["Call Mum"], "past the newest 50 too");
    assert.deepEqual((await searched(to.personal, "kopi")).rows, []);
  });

  test("a to-do reads by its id, as its list's rows read gives it, with the list it's in now; another tenant's is not found", async () => {
    const to = await adopted();
    const added = new Date("2026-11-12T10:00:00+08:00");
    const call = await insert(to, to.personal, { what: "Call Mum", date: "2026-11-15", time: "20:00", done: true }, { createdAt: added });
    const page = await lib.tableRowsPage(to.tenantId, (await lib.getCollectionContext(to.tenantId, to.personal))!, null, null);
    assert.deepEqual(await lib.recordRow(to.tenantId, call.id), { collectionId: to.personal, row: page.rows.find((r) => r.id === call.id) });
    // Moved, it reads in its new list, still added when it was.
    assert.deepEqual(await lib.changeRecord(to.tenantId, call.id, {}, "person", undefined, to.work), { ok: true, id: call.id });
    const moved = (await lib.recordRow(to.tenantId, call.id))!;
    assert.deepEqual([moved.collectionId, moved.row.createdAt], [to.work, added.toISOString()]);
    const other = await adopted();
    assert.equal(await lib.recordRow(other.tenantId, call.id), null);
    assert.equal(await lib.recordRow(to.tenantId, randomUUID()), null);
  });

  test("Data pages a list in the order the apps draw it, never-ticked to-dos with the open ones, across pages", async () => {
    const to = await adopted();
    const priorities = ["low", "normal", "high"];
    // 70 to-dos over two pages: a third ticked, a third never ticked, some undated, some with no time.
    for (let i = 0; i < 70; i++) {
      const data: Record<string, unknown> = { what: `To-do ${i}`, priority: priorities[i % 3] };
      if (i % 5 !== 0) data.date = `2026-11-${String(10 + (i % 15)).padStart(2, "0")}`;
      if (i % 3 !== 0) data.time = `${String(8 + (i % 12)).padStart(2, "0")}:${i % 2 ? "30" : "00"}`;
      if (i % 3 === 1) data.done = true;
      else if (i % 3 === 2) data.done = false;
      await insert(to, to.work, data);
    }
    const col = (await lib.getCollectionContext(to.tenantId, to.work))!;
    const config = lib.myDataConfig(to.bundle.app.config, col);
    const first = await lib.tablePage(to.tenantId, col, config);
    assert.equal(first.rows.length, 50);
    assert.ok(first.nextCursor);
    const paged = [...first.rows];
    for (let cursor: string | null = first.nextCursor; cursor; ) {
      const page = await lib.tableRowsPage(to.tenantId, col, cursor, null);
      paged.push(...page.rows);
      cursor = page.nextCursor;
    }
    assert.equal(new Set(paged.map((r) => r.id)).size, 70, "every row once");
    const drawn = lib.tableModel(col.fields, lib.tableDataOf(to.bundle.app.config).work, paged, null).rows.map((r) => r.id);
    assert.deepEqual(paged.map((r) => r.id), drawn, "the server's order is the one the apps draw");
    // What the first page drew stays first: a later page never lands among it.
    assert.deepEqual(drawn.slice(0, 50), first.rows.map((r) => r.id));
    assert.ok(paged.slice(0, 47).every((r) => r.data.done !== true), "the 47 open ones, never ticked among them, come first");
  });
  test("the web's date filter leaves out an undated to-do, in its page and its count", async () => {
    const to = await adopted();
    const [{ parseDataQuery }, { localToday }] = await Promise.all([import("@/lib/data-query"), import("@/lib/format")]);
    await insert(to, to.work, { what: "Dated today", priority: "normal", date: localToday() });
    // Added now with no day: its occurred_at is this month, but it is on no day of it.
    await insert(to, to.work, { what: "Plan the team offsite", priority: "low" });
    await insert(to, to.work, { what: "Last year", priority: "normal", date: "2025-01-15" });
    const col = (await lib.getCollectionContext(to.tenantId, to.work))!;
    const month = parseDataQuery({ period: "this_month" }, col);
    const shown = await lib.dataTablePage(to.tenantId, to.bundle.app.config, col, month);
    assert.deepEqual(shown.page.rows.map((r) => r.data.what), ["Dated today"]);
    assert.equal(shown.total, 1, "the count is the page's");
    assert.equal((await lib.tableRowsPage(to.tenantId, col, null, null, "added", month)).matched, 1);
    // No period: all three, the undated one too.
    assert.equal((await lib.dataTablePage(to.tenantId, to.bundle.app.config, col, parseDataQuery({}, col))).total, 3);
  });
});
