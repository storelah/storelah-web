/**
 * The JSON bodies the Expo app reads (src/lib/apps.ts: appsResponse, appBundleResponse; the spec route maps exportAppSpec), checked
 * against the shared contracts (packages/shared/src/api/contracts.ts). Also: another tenant's slug gives null, `today`
 * is the app's local day, and the resolved theme tokens equal what the web's `themeVars` emits for every palette.
 * The data routes (src/lib/component-data.ts: overviewData, componentData) give every seeded type exactly what its web
 * view's `load` returns, the Renderer's Problem text for a card it cannot draw, and null for a form. The table summary
 * (collectionSummary) and the builder conversations (listConversations / getConversation as their routes send them)
 * match their contracts, and another tenant or user gets null. The template list with `?detail=1` and the captures page
 * with the server's `now` match theirs too (T19).
 *
 * Needs a real, migrated Postgres, so those are skipped unless TEST_DATABASE_URL is set (see tenant-isolation.test.ts).
 * Two parts need no database: meBody against MeResponse, and every CONTRACTS route named in the contract table of
 * docs/architecture/mobile.md.
 */
import { after, before, describe, test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import type { TSchema } from "@sinclair/typebox";
import { Value } from "@sinclair/typebox/value";
import { TODAY_ROWS } from "@storelah/shared/records/shape";
import type { AppBundle } from "@/lib/apps";
import type { PageFilter } from "@/lib/page-filters";

const url = process.env.TEST_DATABASE_URL;
const skip = url ? false : "set TEST_DATABASE_URL to a migrated throwaway Postgres to run it";
// The db client reads DATABASE_URL when it is loaded: point it at the test database first.
if (url) process.env.DATABASE_URL = url;

function assertShape(schema: TSchema, body: unknown, what: string) {
  if (Value.Check(schema, body)) return;
  const errors = [...Value.Errors(schema, body)].map((e) => `${e.path}: ${e.message}`);
  assert.fail(`${what} does not match its contract:\n  ${errors.join("\n  ")}`);
}

type Lib = Awaited<ReturnType<typeof load>>;
// The pool is shared by every describe below: close it once, after all of them.
after(async () => {
  if (url) await (await import("@/lib/db/client")).pool.end();
});

async function load() {
  const [client, t, drizzle, apps, templates, defaults, contracts, themes, format, enums] = await Promise.all([
    import("@/lib/db/client"),
    import("@/lib/db/schema"),
    import("drizzle-orm"),
    import("@/lib/apps"),
    import("@/lib/templates/templates"),
    import("@/lib/templates/defaults"),
    import("@storelah/shared/api/contracts"),
    import("@/lib/themes"),
    import("@storelah/shared/format"),
    import("@storelah/shared/domain/enums"),
  ]);
  return { ...client, t, ...drizzle, ...apps, ...templates, ...defaults, ...contracts, ...themes, ...format, APP_COLORS: enums.APP_COLORS };
}

describe("mobile app routes: apps, app bundle, app spec", { skip }, () => {
  let lib: Lib;
  const tenantIds: string[] = [];
  const templateSlug = `test-mobile-${randomUUID().slice(0, 8)}`;
  let slugA = "";
  /** A second app in tenant A only: adopting again gives it a new slug, which tenant B does not have. */
  let onlyA = "";

  before(async () => {
    lib = await load();
    const { db, t, DEFAULT_TEMPLATES, STORELAH_AUTHOR, adoptTemplate } = lib;
    // One default template as a published row with no tenant, as scripts/templates-seed.ts writes it, under a test slug.
    const d = DEFAULT_TEMPLATES.find((x) => x.spec.collections.length > 0 && x.spec.components.length > 0) ?? DEFAULT_TEMPLATES[0];
    await db.insert(t.templates).values({
      slug: templateSlug,
      tenantId: null,
      publishedAt: new Date(),
      name: d.name,
      description: d.description,
      goodFor: d.goodFor,
      story: d.story ?? "",
      examples: d.examples ?? [],
      category: d.category,
      starter: d.starter ?? false,
      icon: d.spec.app.icon ?? null,
      iconColor: d.spec.app.iconColor ?? null,
      color: d.spec.app.color ?? null,
      spec: d.spec,
      status: "published",
      authorName: STORELAH_AUTHOR,
    });
    for (const name of ["a", "b"]) {
      const [tenant] = await db.insert(t.tenants).values({ name: `mobile-routes ${name}` }).returning({ id: t.tenants.id });
      tenantIds.push(tenant.id);
    }
    const adopted = [];
    for (const id of [tenantIds[0], tenantIds[1], tenantIds[0]]) adopted.push(await adoptTemplate(id, templateSlug));
    for (const r of adopted) assert.ok(r.ok, `adoptTemplate failed: ${r.ok ? "" : r.errors.join("; ")}`);
    const [a, b, a2] = adopted.map((r) => (r.ok ? r.value.slug : ""));
    slugA = a;
    onlyA = a2;
    assert.equal(b, a);
    assert.notEqual(onlyA, slugA);
  });

  after(async () => {
    if (!lib) return;
    const { db, t, eq, inArray } = lib;
    await db.delete(t.templates).where(eq(t.templates.slug, templateSlug));
    if (tenantIds.length) await db.delete(t.tenants).where(inArray(t.tenants.id, tenantIds));
  });

  test("appsResponse matches AppsResponse and lists only the tenant's apps, newest first, with their tables", async () => {
    const body = await lib.appsResponse(tenantIds[0]);
    assertShape(lib.AppsResponse, body, "appsResponse");
    assert.deepEqual(body.apps.map((a) => a.slug), [onlyA, slugA]);
    assert.deepEqual((await lib.appsResponse(tenantIds[1])).apps.map((a) => a.slug), [slugA]);
    assert.ok(body.apps[0].collections.length > 0);
    const raw = body.apps[0] as Record<string, unknown>;
    assert.equal(raw.tenantId, undefined);
    assert.equal(raw.prompt, undefined);
    assert.equal((body.apps[0].collections[0] as Record<string, unknown>).app, undefined);
  });

  test("appBundleResponse matches AppBundleResponse; today is the local day; another tenant's slug is null", async () => {
    const body = await lib.appBundleResponse(tenantIds[0], slugA);
    assert.ok(body);
    assertShape(lib.AppBundleResponse, body, "appBundleResponse");
    assert.equal(body.today, lib.localToday());
    assert.ok(body.components.length > 0);
    assert.equal((body.app as Record<string, unknown>).tenantId, undefined);
    assert.equal(await lib.appBundleResponse(tenantIds[1], onlyA), null);
    assert.equal(await lib.appBundleResponse(tenantIds[0], `no-such-app-${randomUUID().slice(0, 8)}`), null);
  });

  test("the spec route's body (exportAppSpec without errors) matches AppSpecResponse; another tenant's slug is null", async () => {
    const out = await lib.exportAppSpec(tenantIds[0], slugA);
    assert.ok(out);
    // The same mapping as src/app/api/apps/[slug]/spec/route.ts.
    const body = { spec: out.spec, warnings: out.warnings, skipped: out.skipped };
    assertShape(lib.AppSpecResponse, body, "spec route body");
    assert.equal(await lib.exportAppSpec(tenantIds[1], onlyA), null);
  });

  test("?detail=1 as the route sends it matches TemplatesResponse, each with its spec; the plain list does too", async () => {
    const { listPublishedDetails, listMineDetails, listPublished, listMine } = lib;
    const { markMine } = await import("@/lib/templates/cache");
    // The same reads as src/app/api/templates/route.ts (cachedPublished is listPublishedDetails behind Next's cache).
    const [published, mine] = await Promise.all([listPublishedDetails(), listMineDetails(tenantIds[0])]);
    const detail = wire({ templates: markMine(published, mine), mine });
    assertShape(lib.TemplatesResponse, detail, "templates ?detail=1");
    const row = (detail as { templates: { slug: string; spec?: unknown }[] }).templates.find((x) => x.slug === templateSlug);
    assert.ok(row && row.spec && typeof row.spec === "object", "the published template carries its spec");
    const [plain, plainMine] = await Promise.all([listPublished(tenantIds[0]), listMine(tenantIds[0])]);
    assertShape(lib.TemplatesResponse, wire({ templates: plain, mine: plainMine }), "templates");
  });

  test("theme tokens equal the web's themeVars for every palette, uncoloured and switched off", async () => {
    const { appBundleResponse, updateAppAppearance, themeVarEntries, themeVars, activeTheme, resolveThemeTokens, APP_COLORS } = lib;
    // Uncoloured, the web declares no palette at all and the tokens.css defaults apply: those are what the app gets.
    const cases: { color: (typeof APP_COLORS)[number] | null; themed: boolean }[] = [
      ...APP_COLORS.map((color) => ({ color, themed: true })),
      { color: null, themed: true },
      { color: "red", themed: false },
    ];
    for (const c of cases) {
      await updateAppAppearance(tenantIds[0], slugA, c);
      const body = await appBundleResponse(tenantIds[0], slugA);
      assert.ok(body);
      const theme = activeTheme(c);
      assert.deepEqual(themeVarEntries(body.theme.tokens as Parameters<typeof themeVarEntries>[0]), theme ? themeVars(theme) : themeVarEntries(resolveThemeTokens(null)), `${c.color} themed=${c.themed}`);
      assert.equal(body.theme.name, theme ? c.color : null);
      assert.deepEqual(body.theme.chart, theme?.chart ?? []);
      assertShape(lib.AppBundleResponse, body, `appBundleResponse (${c.color})`);
    }
  });
});

type DataLib = Awaited<ReturnType<typeof loadData>>;
async function loadData() {
  const [base, data, views, registry, spec, blueprint, sample, filters] = await Promise.all([
    load(),
    import("@/lib/component-data"),
    import("@/components/renderer/views"),
    import("@/lib/registry/components"),
    import("@/lib/templates/spec"),
    import("@/lib/ai/blueprint"),
    import("@/lib/templates/sample"),
    import("@/lib/page-filters"),
  ]);
  // Card loads are timed (timeCard): keep their samples out of the test database's latency tables.
  (await import("@/lib/usage/queue")).setUsageWriter(async () => {});
  return { ...base, ...data, ...views, ...registry, ...spec, ...blueprint, ...sample, ...filters };
}

/** JSON as the wire carries it (Dates become strings, undefined keys vanish). */
const wire = (v: unknown) => JSON.parse(JSON.stringify(v)) as unknown;

describe("mobile data routes: overview and single component data", { skip }, () => {
  let lib: DataLib;
  const tenantIds: string[] = [];
  const slugs: string[] = [];
  let invalidId = "";
  let unknownColId = "";

  before(async () => {
    lib = await loadData();
    const { db, t, eq, and, withTenant, DEFAULT_TEMPLATES, toBlueprint, applyBlueprint, sampleRecords, localToday } = lib;
    for (const name of ["c", "d"]) {
      const [tenant] = await db.insert(t.tenants).values({ name: `mobile-data ${name}` }).returning({ id: t.tenants.id });
      tenantIds.push(tenant.id);
    }
    const tenantId = tenantIds[0];
    // Three defaults hold every type but calendar and widget between them (custom included); each gets its sample
    // entries. The Gym adds a heatmap over two tables (`also`); Exercise (shown as Gym) the widget kinds of a strength
    // log: a weekly streak, a progress line, groups with their last day, a cost per use and a month heatmap.
    for (const slug of ["shop-sales", "habits-meds", "trip-budget", "gym-dashboard", "exercise"]) {
      const d = DEFAULT_TEMPLATES.find((x) => x.slug === slug);
      assert.ok(d, `default template ${slug}`);
      const app = await applyBlueprint(tenantId, "test", toBlueprint(d.spec));
      slugs.push(app.slug);
      const rows = sampleRecords(d.spec, localToday());
      await withTenant(tenantId, async (tx) => {
        const cols = await tx.select().from(t.collections).where(and(eq(t.collections.tenantId, tenantId), eq(t.collections.appId, app.appId)));
        for (const col of cols) {
          const data = rows[col.key] ?? [];
          if (data.length) await tx.insert(t.records).values(data.map((r) => ({ tenantId, collectionId: col.id, data: r, source: "form" })));
        }
      });
    }
    // A calendar on the first app's first dated table, plus the two rows the Renderer cannot draw.
    const bundle = await lib.getAppBundle(tenantId, slugs[0]);
    assert.ok(bundle);
    const dated = bundle.collections.find((c) => c.dateFieldKey && c.fields.some((f) => f.type === "text"));
    assert.ok(dated, "a dated table with a text field");
    const titleField = dated.fields.find((f) => f.type === "text")!.key;
    const chart = bundle.components.find((c) => c.type === "chart")!;
    const inserted = await withTenant(tenantId, (tx) =>
      tx
        .insert(t.components)
        .values([
          { tenantId, appId: bundle.app.id, type: "calendar", version: 1, title: "Days", config: { collection: dated.key, dateField: dated.dateFieldKey!, titleField }, position: 90 },
          { tenantId, appId: bundle.app.id, type: "summary_card", version: 1, title: "Broken", config: { nonsense: true }, position: 91 },
          { tenantId, appId: bundle.app.id, type: "chart", version: chart.version, title: "Orphan", config: { ...chart.config, collection: "no_such_table" }, position: 92 },
        ])
        .returning({ id: t.components.id }),
    );
    [, invalidId, unknownColId] = inserted.map((r) => r.id);
  });

  after(async () => {
    if (!lib) return;
    const { db, t, inArray } = lib;
    if (tenantIds.length) await db.delete(t.tenants).where(inArray(t.tenants.id, tenantIds));
  });

  /** What the web's Renderer hands this component's view, and the view's own result. */
  async function expected(comp: AppBundle["components"][number], bundle: AppBundle, filters: PageFilter[] = []) {
    const view = lib.viewFor(comp.type)!;
    const col = bundle.collections.find((c) => c.key === lib.collectionOf(comp.config))!;
    if (!view.load) return null;
    const related = (key: string) => {
      const other = bundle.collections.find((c) => c.key === key);
      return other ? { col: other, filters: lib.filtersFor(other.id, filters) } : undefined;
    };
    return view.load({ tenantId: tenantIds[0], col, config: comp.config, filters: lib.filtersFor(col.id, filters), today: lib.localToday(), related });
  }

  test("every seeded type: the overview and the single route give exactly what the view's load returns; a form gives null", async () => {
    const seen = new Set<string>();
    for (const slug of slugs) {
      const bundle = await lib.getAppBundle(tenantIds[0], slug);
      assert.ok(bundle);
      const body = await lib.overviewData(tenantIds[0], slug, []);
      assert.ok(body);
      assertShape(lib.OverviewDataResponse, wire(body) as never, `overviewData ${slug}`);
      assert.equal(body.today, lib.localToday());
      const drawable = bundle.components.filter((c) => c.id !== invalidId && c.id !== unknownColId);
      for (const comp of drawable) {
        assert.ok(comp.valid, `${comp.type} "${comp.title}" is valid: ${comp.errors.join("; ")}`);
        seen.add(comp.type);
        const want = wire(await expected(comp, bundle));
        if (lib.OVERVIEW_TYPES.includes(comp.type as never)) assert.deepEqual(wire(body.components[comp.id]), { ok: true, data: want }, `overview ${comp.type}`);
        else assert.equal(body.components[comp.id], undefined, `${comp.type} is not on the Overview`);
        const one = await lib.componentData(tenantIds[0], comp.id, []);
        assert.ok(one.ok, `componentData ${comp.type}: ${one.ok ? "" : one.error}`);
        assertShape(lib.ComponentDataResponse, wire(one.body) as never, `componentData ${comp.type}`);
        assert.deepEqual(wire(one.body.data), want, `single ${comp.type}`);
        assert.equal(one.body.type, comp.type);
        if (comp.type === "form") assert.equal(one.body.data, null);
      }
    }
    // No default template has a blocks card yet; agent/tests/blocks-data.test.ts holds its route data to its load.
    assert.deepEqual([...seen].sort(), lib.MODULES.map((m) => m.type).filter((type) => type !== "blocks").sort(), "every component type is seeded");
  });

  test("a card the Renderer cannot draw gives its Problem text: 400 for the single route", async () => {
    const body = await lib.overviewData(tenantIds[0], slugs[0], []);
    assert.ok(body);
    const broken = body.components[invalidId];
    assert.ok(broken && !broken.ok);
    assert.match(broken.error, /^Broken could not be rendered: .+/);
    assert.deepEqual(body.components[unknownColId], { ok: false, error: "Unknown collection no_such_table" });
    const one = await lib.componentData(tenantIds[0], unknownColId, []);
    assert.deepEqual(one, { ok: false, status: 400, error: "Unknown collection no_such_table" });
    const bad = await lib.componentData(tenantIds[0], invalidId, []);
    assert.ok(!bad.ok && bad.status === 400 && bad.error === broken.error);
  });

  test("?f= narrows the cards of its collection exactly as the view's load does with those filters", async () => {
    const bundle = await lib.getAppBundle(tenantIds[0], slugs[0]);
    assert.ok(bundle);
    // The first select field with a choice that some, but not all, sample entries carry.
    const col = bundle.collections.find((c) => c.fields.some((f) => f.type === "select"))!;
    const field = col.fields.find((f) => f.type === "select")!;
    const raw = (field.options.choices ?? []).map((c) => `${col.key}.${field.key}:${c.value}`);
    let narrowed = false;
    for (const f of raw) {
      const filters = lib.parsePageFilters([f], bundle.collections);
      assert.equal(filters.length, 1);
      const body = await lib.overviewData(tenantIds[0], slugs[0], [f]);
      const plain = await lib.overviewData(tenantIds[0], slugs[0], []);
      assert.ok(body && plain);
      assert.deepEqual(wire(body.filters), wire(filters));
      for (const comp of bundle.components.filter((c) => lib.OVERVIEW_TYPES.includes(c.type as never) && c.id !== invalidId && c.id !== unknownColId)) {
        assert.deepEqual(wire(body.components[comp.id]), { ok: true, data: wire(await expected(comp, bundle, filters)) }, `filtered ${comp.type}`);
        if (lib.collectionOf(comp.config) === col.key && JSON.stringify(body.components[comp.id]) !== JSON.stringify(plain.components[comp.id])) narrowed = true;
      }
      const one = await lib.componentData(tenantIds[0], bundle.components.find((c) => c.type === "chart" && lib.collectionOf(c.config) === col.key)?.id ?? bundle.components[0].id, [f]);
      assert.ok(one.ok);
      assert.deepEqual(wire(one.body.filters), wire(filters));
    }
    assert.ok(narrowed, "some filter changed some card's data");
  });

  test("another tenant's app is null and its component 404; an unknown id is 404", async () => {
    assert.equal(await lib.overviewData(tenantIds[1], slugs[0], []), null);
    const bundle = await lib.getAppBundle(tenantIds[0], slugs[0]);
    assert.ok(bundle);
    assert.deepEqual(await lib.componentData(tenantIds[1], bundle.components[0].id, []), { ok: false, status: 404, error: "Component not found" });
    assert.deepEqual(await lib.componentData(tenantIds[0], randomUUID(), []), { ok: false, status: 404, error: "Component not found" });
  });
});

describe("mobile routes: table summary and builder conversations", { skip }, () => {
  let lib: DataLib;
  let conv: typeof import("@/lib/conversations");
  const tenantIds: string[] = [];
  const userIds: string[] = [];
  let collectionId = "";
  let processingId = "";
  const conversationId = randomUUID();

  before(async () => {
    lib = await loadData();
    conv = await import("@/lib/conversations");
    const { db, t, withTenant, eq, and } = lib;
    for (const name of ["e", "f"]) {
      const [tenant] = await db.insert(t.tenants).values({ name: `mobile-summary ${name}` }).returning({ id: t.tenants.id });
      tenantIds.push(tenant.id);
      const userId = `test-mobile-${randomUUID()}`;
      await db.insert(t.authUsers).values({ id: userId, name, email: `${userId}@test.invalid`, tenantId: tenant.id });
      userIds.push(userId);
    }
    const tenantId = tenantIds[0];
    const d = lib.DEFAULT_TEMPLATES.find((x) => x.spec.collections.length > 0) ?? lib.DEFAULT_TEMPLATES[0];
    const app = await lib.applyBlueprint(tenantId, "test", lib.toBlueprint(d.spec));
    await withTenant(tenantId, async (tx) => {
      const [col] = await tx.select().from(t.collections).where(and(eq(t.collections.tenantId, tenantId), eq(t.collections.appId, app.appId))).limit(1);
      collectionId = col.id;
      await tx.insert(t.records).values([1, 2, 3].map(() => ({ tenantId, collectionId: col.id, data: {}, source: "form" })));
      const caps = await tx
        .insert(t.captures)
        .values([
          { tenantId, kind: "text", transcript: "filling in", status: "processing", stage: "extracting", collectionId: col.id },
          { tenantId, kind: "text", transcript: "done already", status: "saved", collectionId: col.id },
        ])
        .returning({ id: t.captures.id });
      processingId = caps[0].id;
    });
    const messages = [{ id: "m1", role: "user", parts: [{ type: "text", text: "A shop sales tracker" }] }] as never;
    await conv.saveConversation(tenantId, userIds[0], conversationId, messages, null);
  });

  after(async () => {
    if (!lib) return;
    const { db, t, inArray } = lib;
    if (userIds.length) await db.delete(t.authUsers).where(inArray(t.authUsers.id, userIds));
    if (tenantIds.length) await db.delete(t.tenants).where(inArray(t.tenants.id, tenantIds));
  });

  test("collectionSummary matches CollectionSummaryResponse; another tenant's table is null", async () => {
    const body = await lib.collectionSummary(tenantIds[0], collectionId);
    assert.ok(body);
    assertShape(lib.CollectionSummaryResponse, wire(body), "collectionSummary");
    assert.equal(body.total, 3);
    assert.deepEqual(body.pending, [{ captureId: processingId, transcript: "filling in" }]);
    assert.equal(await lib.collectionSummary(tenantIds[1], collectionId), null);
    assert.equal(await lib.collectionSummary(tenantIds[0], randomUUID()), null);
  });

  test("collectionSummary's today: the newest of today's entries and the day's sum over every one of them", async () => {
    const { t, eq, withTenant, localToday, addLocalDays } = lib;
    const tenantId = tenantIds[0];
    const today = localToday();
    const todays = Array.from({ length: TODAY_ROWS + 2 }, (_, i) => i + 1);
    const spendId = await withTenant(tenantId, async (tx) => {
      const [base] = await tx.select({ appId: t.collections.appId }).from(t.collections).where(eq(t.collections.id, collectionId));
      const [col] = await tx
        .insert(t.collections)
        .values({ tenantId, appId: base.appId, key: "today_spend", label: "Spend", dateFieldKey: "date", position: 9 })
        .returning({ id: t.collections.id });
      await tx.insert(t.fields).values([
        { tenantId, collectionId: col.id, key: "date", label: "Date", description: "Date", type: "date" as const, position: 0 },
        { tenantId, collectionId: col.id, key: "item", label: "Item", description: "Item", type: "text" as const, position: 1 },
        { tenantId, collectionId: col.id, key: "amount", label: "Amount", description: "Amount", type: "currency" as const, position: 2 },
      ]);
      // Two more of today's entries than the card shows (TODAY_ROWS), then older ones and an undated one, entered after them.
      const rows = [
        ...todays.map((n) => ({ date: today, item: `today ${n}`, amount: n })),
        { date: addLocalDays(today, -1), item: "yesterday", amount: 100 },
        { date: "", item: "undated", amount: 50 },
      ];
      for (const data of rows) await tx.insert(t.records).values({ tenantId, collectionId: col.id, data, source: "form" });
      return col.id;
    });
    const body = await lib.collectionSummary(tenantId, spendId);
    assert.ok(body);
    assertShape(lib.CollectionSummaryResponse, wire(body), "collectionSummary");
    // The newest TODAY_ROWS of today's entries, and the sum over all of them (not the older or undated ones).
    assert.deepEqual(
      body.today.rows.map((r) => r.data.item),
      todays
        .slice(-TODAY_ROWS)
        .reverse()
        .map((n) => `today ${n}`),
    );
    assert.equal(
      body.today.sum,
      todays.reduce((a, n) => a + n, 0),
    );
  });

  test("the captures page with the server's now matches CaptureLogPage; another tenant sees none of it", async () => {
    // The same body as src/app/api/captures/route.ts.
    const page = await lib.captureLog(tenantIds[0], {});
    const body = wire({ ...page, now: new Date().toISOString() });
    assertShape(lib.CaptureLogPage, body, "captures page");
    const rows = (body as { rows: { transcript: string }[] }).rows;
    assert.deepEqual(rows.map((r) => r.transcript).sort(), ["done already", "filling in"]);
    assert.deepEqual((await lib.captureLog(tenantIds[1], {})).rows, []);
  });

  test("a malformed id or a tampered cursor is not found or starts from the top, never a database error", async () => {
    // These failed the query's uuid/timestamptz casts, and the routes sent the Drizzle error (the SQL and the caller's
    // tenant id) back as the message.
    const [records, schemaEdit] = await Promise.all([import("@/lib/records"), import("@/lib/schema-edit")]);
    const tenantId = tenantIds[0];
    const cursor = (c: object) => Buffer.from(JSON.stringify(c)).toString("base64url");
    const first = (await lib.captureLog(tenantId, {})).rows.map((r) => r.id);
    for (const c of [{ at: "x", id: "y" }, { at: "2026-02-30 10:00:00+08", id: randomUUID() }, { at: "2026-10-19 10:00:00+08", id: "abc" }]) {
      assert.deepEqual((await lib.captureLog(tenantId, { cursor: cursor(c) })).rows.map((r) => r.id), first, JSON.stringify(c));
    }
    assert.deepEqual((await lib.captureLog(tenantId, { cursor: cursor({ at: "2999-01-01 00:00:00.123456+08", id: randomUUID() }) })).rows.map((r) => r.id), first);

    assert.equal(await lib.getCollectionContext(tenantId, "not-a-uuid"), null);
    assert.equal(await lib.getTableContext(tenantId, "not-a-uuid"), null);
    assert.equal(await lib.removeComponent(tenantId, "not-a-uuid"), false);
    assert.deepEqual(await schemaEdit.addField(tenantId, "abc", { label: "x", type: "text" }), { ok: false, error: "Table not found." });
    assert.deepEqual(await schemaEdit.removeField(tenantId, "abc", "abc"), { ok: false, error: "Table not found." });
    assert.deepEqual(await schemaEdit.removeField(tenantId, collectionId, "abc"), { ok: false, error: "Column not found." });

    const col = await lib.getCollectionContext(tenantId, collectionId);
    assert.ok(col);
    const bySeq = lib.fullTableConfig(col);
    const byDate = { ...bySeq, sort: { field: col.dateFieldKey ?? col.fields[0].key, direction: "desc" as const } };
    const top = (await records.tablePage(tenantId, col, bySeq)).rows.map((r) => r.id);
    for (const c of [{ o: "abc", s: 22 }, { s: 1e12 }, { o: "2026-13-01 00:00:00+08", s: 1 }, { n: 1e300 }]) {
      assert.deepEqual((await records.tablePage(tenantId, col, bySeq, cursor(c))).rows.map((r) => r.id), top, JSON.stringify(c));
      await records.tablePage(tenantId, col, byDate, cursor(c));
    }
  });

  test("conversations as the routes send them match their contracts; another user gets nothing", async () => {
    const rows = await conv.listConversations(tenantIds[0], userIds[0]);
    const list = { conversations: rows.map((r) => ({ id: r.id, title: r.title, updatedAt: r.updatedAt.toISOString() })) };
    assertShape(lib.ConversationsResponse, list, "conversations");
    assert.deepEqual(list.conversations.map((c) => [c.id, c.title]), [[conversationId, "A shop sales tracker"]]);
    const one = await conv.getConversation(tenantIds[0], userIds[0], conversationId);
    assert.ok(one);
    assertShape(lib.ConversationResponse, wire(one), "conversation");
    assert.equal(one.templateSlug, null);
    // Another user, in this tenant's transaction or their own: no row.
    assert.equal(await conv.getConversation(tenantIds[0], userIds[1], conversationId), null);
    assert.equal(await conv.getConversation(tenantIds[1], userIds[1], conversationId), null);
    assert.deepEqual(await conv.listConversations(tenantIds[0], userIds[1]), []);
    assert.equal(await conv.getConversation(tenantIds[0], userIds[0], "not-a-uuid"), null);
  });
});

describe("mobile routes: /api/me body and the contract table", () => {
  test("meBody matches MeResponse, admitted with usage and not admitted without", async () => {
    const [{ meBody }, { quotaUsage }, { MeResponse }] = await Promise.all([
      import("@/lib/me"),
      import("@/lib/rate-limit-core"),
      import("@storelah/shared/api/contracts"),
    ]);
    const person = { signedIn: true as const, userId: "u1", name: "Ana", email: "ana@test.invalid", image: null, role: "user" as const };
    const usage = [quotaUsage("build", 2, 10), quotaUsage("ingest", 40, 30)];
    const admitted = wire(meBody({ ...person, admitted: true }, { gate: true, usage }));
    assertShape(MeResponse, admitted, "meBody (admitted)");
    assert.deepEqual((admitted as { usage: { used: number }[] }).usage.map((u) => u.used), [2, 30]);
    const waiting = meBody({ ...person, admitted: false }, { gate: true, usage });
    assertShape(MeResponse, wire(waiting), "meBody (not admitted)");
    assert.deepEqual(waiting.usage, []);
    assert.equal(waiting.readOnly, false);
  });

  test("every CONTRACTS route has its row in docs/architecture/mobile.md, with its method and path", async () => {
    const { CONTRACTS } = await import("@storelah/shared/api/contracts");
    const doc = readFileSync(new URL("../../docs/architecture/mobile.md", import.meta.url), "utf8");
    const rows = new Map<string, string[]>();
    for (const line of doc.split("\n")) {
      const cells = line.split("|").map((c) => c.trim());
      const name = /^`(\w+)`/.exec(cells[1] ?? "")?.[1];
      if (name) rows.set(name, cells.slice(1, -1));
    }
    for (const [name, c] of Object.entries(CONTRACTS)) {
      const row = rows.get(name);
      assert.ok(row, `${name} has a row in the contract table`);
      assert.equal(row[1], c.method, `${name} method`);
      assert.equal(row[2], `\`${c.path}\``, `${name} path`);
      assert.equal(row[5], c.stream ? c.stream : "", `${name} stream`);
    }
  });
});
