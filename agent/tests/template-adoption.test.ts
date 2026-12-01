/**
 * Adoption's link to its template and `layout.fixed` on Postgres (docs/architecture/template-foundation.md section 1),
 * and Storelah's templates only ("Expenses only"): an adopted app keeps the template's slug, revision, config and table
 * rules; a template with setup is refused by /adopt; each route a fixed layout refuses says so, through the function
 * it calls; one app per template, a second adoption refused with the first app's slug, also two at once; and after
 * the seed the gallery is Expenses and To-do, a removed template and anyone's own answer as gone, and an app made from a
 * removed template still opens, reads its Data and draws its Settings. scripts/smoke-mobile.ts asks the same routes
 * over HTTP.
 *
 * Needs a real, migrated Postgres, so it is skipped unless TEST_DATABASE_URL is set (see tenant-isolation.test.ts).
 * The only test file that runs the whole seed (its retiring step takes every other Storelah row off the gallery), so
 * the rows it adds as Storelah's are never retired from under another file's test. The other files run alongside it and
 * list their own `test-` rows again right before each use (fixtures/storelah-row.ts), so what it says of the gallery and
 * of the retiring step leaves those rows out.
 */
import { after, before, describe, test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { COLUMNS_LOCKED_REASON } from "@storelah/shared/records/write-policy";
import { LAYOUT_FIXED_REASON, SETUP_NEEDED_APP_REASON, SETUP_NEEDED_WEB_REASON, type TemplateSpec } from "@storelah/shared/templates/spec";
import type { DefaultTemplate } from "@/lib/templates/defaults";

const url = process.env.TEST_DATABASE_URL;
const skip = url ? false : "set TEST_DATABASE_URL to a migrated throwaway Postgres to run it";
// The db client reads DATABASE_URL when it is loaded: point it at the test database first.
if (url) process.env.DATABASE_URL = url;

async function load() {
  const [client, t, drizzle, templates, spec, blueprint, fixtures, apps, schemaEdit, data, seed] = await Promise.all([
    import("@/lib/db/client"),
    import("@/lib/db/schema"),
    import("drizzle-orm"),
    import("@/lib/templates/templates"),
    import("@/lib/templates/spec"),
    import("@/lib/ai/blueprint"),
    import("./fixtures/templates"),
    import("@/lib/apps"),
    import("@/lib/schema-edit"),
    import("@/lib/component-data"),
    import("../../scripts/templates-seed"),
  ]);
  return { ...client, t, ...drizzle, ...templates, toBlueprint: spec.toBlueprint, ...blueprint, ...fixtures, ...apps, ...schemaEdit, ...data, ...seed };
}
type Lib = Awaited<ReturnType<typeof load>>;

/** Gym with its layout fixed: the open tables a fixed layout locks, with no engine. */
const FIXED_GYM = (lib: Lib): TemplateSpec => {
  const { spec } = lib.ALL_TEMPLATES.find((d) => d.slug === "exercise")!;
  return { ...structuredClone(spec), layout: { ...spec.layout, fixed: true } };
};
const phone = new Headers({ "x-client": "ios" });
const GONE = "That template is no longer available.";

/** A Storelah row (no tenant, published), as the seed writes one; `slug` defaults to the template's own. */
async function storelahRow(lib: Lib, d: DefaultTemplate, slug = d.slug) {
  const values = {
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
    status: "published" as const,
    authorName: lib.STORELAH_AUTHOR,
    publishedAt: new Date(),
  };
  await lib.db
    .insert(lib.t.templates)
    .values({ slug, tenantId: null, ...values })
    .onConflictDoUpdate({ target: lib.t.templates.slug, set: values, setWhere: lib.sql`${lib.t.templates.tenantId} is null` });
}

describe("adoption's link and a fixed layout", { skip }, () => {
  let lib: Lib;
  const tenants: string[] = [];
  /** A Storelah template with no setup, under a test slug: Expenses, the one default, only sets up. */
  const gymSlug = `test-gym-${randomUUID().slice(0, 8)}`;

  before(async () => {
    lib = await load();
    await lib.upsertDefaults({ log: false });
  });

  after(async () => {
    if (tenants.length) await lib.db.delete(lib.t.tenants).where(lib.inArray(lib.t.tenants.id, tenants));
    await lib.db.delete(lib.t.templates).where(lib.eq(lib.t.templates.slug, gymSlug));
  });

  const fresh = async () => {
    const [{ id }] = await lib.db.insert(lib.t.tenants).values({ name: "template adoption test" }).returning({ id: lib.t.tenants.id });
    tenants.push(id);
    return id;
  };
  const appRow = (tenantId: string, slug: string) =>
    lib.withTenant(tenantId, async (tx) => (await tx.select().from(lib.t.apps).where(lib.and(lib.eq(lib.t.apps.tenantId, tenantId), lib.eq(lib.t.apps.slug, slug))))[0]);
  /** Gym adopted from its Storelah row, as it was before Expenses was the only template. */
  const adoptGym = async (tenantId: string) => {
    await storelahRow(lib, lib.ALL_TEMPLATES.find((d) => d.slug === "exercise")!, gymSlug);
    const adopted = await lib.adoptTemplate(tenantId, gymSlug);
    assert.ok(adopted.ok, adopted.ok ? "" : adopted.errors.join("; "));
    return adopted.value.slug;
  };

  /** An app made from a fixed Gym, as adopting one makes it, with a component id and a table id. */
  const fixedApp = async () => {
    const tenantId = await fresh();
    const spec = FIXED_GYM(lib);
    const made = await lib.applyBlueprint(tenantId, "fixed gym", lib.toBlueprint(spec), { ...lib.templateLink("exercise", spec), color: spec.app.color ?? null });
    const bundle = (await lib.getAppBundle(tenantId, made.slug))!;
    return { tenantId, slug: made.slug, bundle, componentId: bundle.components[0].id, collectionId: bundle.collections[0].id, fieldId: bundle.collections[0].fields[0].id };
  };

  test("an adopted app keeps its template's slug, revision, config and table rules", async () => {
    const tenantId = await fresh();
    const slug = await adoptGym(tenantId);
    const app = await appRow(tenantId, slug);
    assert.equal(app.templateSlug, gymSlug);
    assert.equal(app.templateRevision, 1);
    assert.deepEqual(app.config, { layout: lib.ALL_TEMPLATES.find((d) => d.slug === "exercise")!.spec.layout });
    // Gym keeps its column editing.
    const bundle = (await lib.getAppBundle(tenantId, slug))!;
    assert.deepEqual(bundle.collections.map((c) => [c.writePolicy, c.schemaLocked]), [["open", false]]);
    // The wire carries the link.
    const wire = await lib.appBundleResponse(tenantId, slug);
    assert.equal(wire?.app.templateSlug, gymSlug);
    assert.equal(wire?.app.templateRevision, 1);
  });

  test("one app per template: a second adoption is refused with the first app's slug, also two at once, until it's deleted", async () => {
    const tenantId = await fresh();
    const slug = await adoptGym(tenantId);
    assert.deepEqual(await lib.templateAppOf(tenantId, gymSlug, lib.ALL_TEMPLATES.find((d) => d.slug === "exercise")!.spec), { slug, name: "Gym" });
    assert.deepEqual(await lib.adoptTemplate(tenantId, gymSlug), { ok: false, status: 409, errors: ["You already have Gym. Open it from Home."], slug });
    assert.equal(await lib.deleteApp(tenantId, slug, { deleteObjects: async (keys) => keys.length }), true);
    assert.ok((await lib.adoptTemplate(tenantId, gymSlug)).ok, "deleted, it can be used again");

    const other = await fresh();
    const both = await Promise.all([lib.adoptTemplate(other, gymSlug), lib.adoptTemplate(other, gymSlug)]);
    assert.deepEqual(both.map((r) => (r.ok ? 201 : r.status)).sort(), [201, 409]);
    const apps = await lib.withTenant(other, (tx) => tx.select({ id: lib.t.apps.id }).from(lib.t.apps).where(lib.eq(lib.t.apps.tenantId, other)));
    assert.equal(apps.length, 1);
  });

  test("a fixed layout locks every table's columns", async () => {
    const { bundle } = await fixedApp();
    assert.ok(bundle.collections.every((c) => c.schemaLocked && c.writePolicy === "open"));
  });

  test("/adopt refuses a template with setup, in the phone's words or the web's", async () => {
    const tenantId = await fresh();
    assert.deepEqual(await lib.adoptTemplate(tenantId, "personal-finance", lib.setupNeededReason(phone)), { ok: false, status: 400, errors: [SETUP_NEEDED_APP_REASON] });
    assert.deepEqual(await lib.adoptTemplate(tenantId, "personal-finance", lib.setupNeededReason(new Headers())), { ok: false, status: 400, errors: [SETUP_NEEDED_WEB_REASON] });
    const apps = await lib.withTenant(tenantId, (tx) => tx.select({ id: lib.t.apps.id }).from(lib.t.apps).where(lib.eq(lib.t.apps.tenantId, tenantId)));
    assert.equal(apps.length, 0);
  });

  test("POST views: saveView refuses a fixed layout", async () => {
    const { tenantId, slug } = await fixedApp();
    const view = {
      collection: "lifts",
      wide: false,
      queries: [{ name: "sets", kind: "value", aggregate: "sum", field: "sets" }],
      blocks: [{ type: "stat", label: "Sets", value: { query: "sets" } }],
    };
    assert.deepEqual(await lib.saveView(tenantId, slug, "Mine", view), { ok: false, errors: [LAYOUT_FIXED_REASON] });
  });

  test("a fixed layout is read from the app's config", async () => {
    const { bundle } = await fixedApp();
    const { isLayoutFixed } = await import("@storelah/shared/templates/spec");
    assert.equal(isLayoutFixed(bundle.app.config), true);
    const tenantId = await fresh();
    const open = await adoptGym(tenantId);
    assert.equal(isLayoutFixed((await lib.getAppBundle(tenantId, open))!.app.config), false);
  });

  test("DELETE components/[id]: removeComponent refuses and keeps the card", async () => {
    const { tenantId, slug, componentId, bundle } = await fixedApp();
    assert.equal(await lib.removeComponent(tenantId, componentId), "fixed");
    assert.equal((await lib.getAppBundle(tenantId, slug))!.components.length, bundle.components.length);
  });

  test("PUT components/order: reorderComponents refuses and keeps the order", async () => {
    const { tenantId, slug, bundle } = await fixedApp();
    const ids = bundle.components.map((c) => c.id).reverse();
    assert.equal(await lib.reorderComponents(tenantId, slug, ids), "fixed");
    assert.deepEqual((await lib.getAppBundle(tenantId, slug))!.components.map((c) => c.id), bundle.components.map((c) => c.id));
  });

  test("the field routes: add, edit and remove a column are refused", async () => {
    const { tenantId, collectionId, fieldId } = await fixedApp();
    assert.deepEqual(await lib.addField(tenantId, collectionId, { label: "Mood", type: "text", description: "How it felt" }), { ok: false, error: COLUMNS_LOCKED_REASON });
    assert.deepEqual(await lib.updateFieldContext(tenantId, collectionId, fieldId, "Another line"), { ok: false, error: COLUMNS_LOCKED_REASON });
    assert.deepEqual(await lib.removeField(tenantId, collectionId, fieldId), { ok: false, error: COLUMNS_LOCKED_REASON });
  });

  test("GET spec: the export says the layout is fixed", async () => {
    const { tenantId, slug } = await fixedApp();
    assert.equal((await lib.exportAppSpec(tenantId, slug))?.fixed, true);
    const other = await adoptGym(tenantId);
    assert.equal((await lib.exportAppSpec(tenantId, other))?.fixed, false);
  });
});

describe("Storelah's templates only: the seed leaves Expenses and To-do on the gallery", { skip }, () => {
  let lib: Lib;
  const tenants: string[] = [];
  const mineSlug = `test-mine-${randomUUID().slice(0, 8)}`;
  let tenantId = "";
  /** An app the tenant made from Gym while it was still listed. */
  let oldApp = "";
  /** A Storelah row another test file lists for itself while this one runs (fixtures/storelah-row.ts). */
  const anotherFiles = (slug: string) => slug.startsWith("test-") && slug !== mineSlug;
  const listed = (xs: { slug: string }[]) => xs.map((x) => x.slug).filter((slug) => !anotherFiles(slug));

  before(async () => {
    lib = await load();
    // As production was before: every template Storelah seeded, published.
    for (const d of lib.ALL_TEMPLATES) await storelahRow(lib, d);
    const [{ id }] = await lib.db.insert(lib.t.tenants).values({ name: "storelah only test" }).returning({ id: lib.t.tenants.id });
    tenants.push(id);
    tenantId = id;
    // The tenant's own published template, as publishing wrote it.
    const gym = lib.ALL_TEMPLATES.find((d) => d.slug === "exercise")!;
    await lib.withTenant(tenantId, (tx) =>
      tx.insert(lib.t.templates).values({ slug: mineSlug, tenantId, authorName: "Ada", name: "My gym", description: "", spec: gym.spec, status: "published", publishedAt: new Date() }),
    );
    const adopted = await lib.adoptTemplate(tenantId, "exercise");
    assert.ok(adopted.ok, adopted.ok ? "" : adopted.errors.join("; "));
    oldApp = adopted.value.slug;
    const bundle = (await lib.getAppBundle(tenantId, oldApp))!;
    await lib.withTenant(tenantId, (tx) =>
      tx.insert(lib.t.records).values({ tenantId, collectionId: bundle.collections[0].id, data: { exercise: "Squat", sets: 3 }, source: "form" }),
    );
    await lib.seedTemplates({ log: false });
  });

  after(async () => {
    if (tenants.length) await lib.db.delete(lib.t.tenants).where(lib.inArray(lib.t.tenants.id, tenants));
    await lib.pool.end();
  });

  test("the seed publishes Expenses and To-do, and the gallery lists only them, for anyone", async () => {
    assert.deepEqual(listed(await lib.listPublished()), ["personal-finance", "todo"]);
    assert.deepEqual(listed(await lib.listPublished(tenantId)), ["personal-finance", "todo"]);
    assert.deepEqual(listed(await lib.listPublishedDetails(tenantId)), ["personal-finance", "todo"]);
  });

  test("an old phone build that knows too little for Expenses gets an empty gallery, not an error", async () => {
    const { catalogueOf, tooNew } = await import("@/lib/templates/cache");
    const { minCatalogueOf } = await import("@storelah/shared/blocks/check");
    // As the route reads it: the shared cache's list with each template's catalogue, filtered for the asking build.
    const published = (await lib.listPublishedDetails())
      .filter((x) => !anotherFiles(x.slug))
      .map((x) => ({ ...x, minCatalogue: minCatalogueOf(x.spec) }));
    const sent = (headers: Record<string, string>) => {
      const hidden = tooNew(published, catalogueOf(new Headers(headers)));
      return published.filter((x) => !hidden.has(x.slug)).map((x) => x.slug);
    };
    assert.deepEqual(sent({ "x-client": "ios" }), []);
    assert.deepEqual(sent({ "x-client": "android", "x-catalogue": "0" }), []);
    // Neither is sent to a build until it draws catalogue 5: Expenses' pay month as a sentence and To-do's summary with
    // its sets, on Home too. Expenses waits for catalogue 6 (revision 10): Salary breakdown's bar and tree, and setup's
    // savings in RM (the `save` step).
    assert.deepEqual(sent({ "x-client": "ios", "x-catalogue": "2" }), []);
    assert.deepEqual(sent({ "x-client": "ios", "x-catalogue": "4" }), []);
    assert.deepEqual(sent({ "x-client": "ios", "x-catalogue": "5" }), ["todo"]);
    assert.deepEqual(sent({ "x-client": "ios", "x-catalogue": "6" }), ["personal-finance", "todo"]);
    assert.deepEqual(sent({}), ["personal-finance", "todo"]);
    // Its page and its adoption answer a build that can't draw it as if it were gone, as the gallery leaves it out.
    const { tooNewFor } = await import("@/lib/templates/cache");
    const todo = published.find((x) => x.slug === "todo")!;
    assert.deepEqual([tooNewFor(todo.spec, 4), tooNewFor(todo.spec, 5), tooNewFor(todo.spec, Infinity)], [true, false, false]);
    assert.deepEqual(await lib.adoptTemplate(tenantId, "todo", undefined, 4), { ok: false, status: 404, errors: [lib.TEMPLATE_GONE] });
  });

  test("a removed template and the tenant's own answer as gone, and adopting or setting up either is refused in words", async () => {
    for (const slug of ["exercise", "todo-list", mineSlug]) {
      assert.equal(await lib.getTemplate(slug, tenantId), null, slug);
      assert.deepEqual(await lib.adoptTemplate(tenantId, slug), { ok: false, status: 404, errors: [GONE] }, slug);
    }
    const { setupTemplate } = await import("@/lib/templates/setup");
    assert.deepEqual(await setupTemplate(tenantId, mineSlug, { answers: {}, clientKey: "storelah-only-1" }), { ok: false, status: 404, error: GONE });
    assert.ok(await lib.getTemplate("personal-finance", tenantId));
    assert.ok(await lib.getTemplate("todo", tenantId));
  });

  test("every row stays: the removed ones as drafts with their adoption count, the tenant's as it was", async () => {
    const rows = await lib.db.select().from(lib.t.templates).where(lib.inArray(lib.t.templates.slug, [...lib.ALL_TEMPLATES.map((d) => d.slug), mineSlug]));
    assert.equal(rows.length, lib.ALL_TEMPLATES.length + 1);
    const bySlug = new Map(rows.map((r) => [r.slug, r]));
    assert.equal(bySlug.get("personal-finance")?.status, "published");
    const [todo] = await lib.db.select().from(lib.t.templates).where(lib.eq(lib.t.templates.slug, "todo"));
    assert.deepEqual([todo?.tenantId, todo?.status, todo?.name], [null, "published", "To-do"]);
    for (const d of lib.REMOVED_TEMPLATES) assert.equal(bySlug.get(d.slug)?.status, "draft", d.slug);
    assert.ok((bySlug.get("exercise")?.adoptCount ?? 0) >= 1);
    assert.deepEqual([bySlug.get(mineSlug)?.tenantId, bySlug.get(mineSlug)?.status], [tenantId, "published"]);
  });

  test("a second run changes nothing", async () => {
    const before = await lib.db.select().from(lib.t.templates).where(lib.inArray(lib.t.templates.slug, [...lib.REMOVED_TEMPLATES.map((d) => d.slug), mineSlug]));
    assert.deepEqual((await lib.retireRemoved({ log: false })).filter((slug) => !anotherFiles(slug)), []);
    await lib.seedTemplates({ log: false });
    const again = await lib.db.select().from(lib.t.templates).where(lib.inArray(lib.t.templates.slug, [...lib.REMOVED_TEMPLATES.map((d) => d.slug), mineSlug]));
    const key = (r: (typeof before)[number]) => [r.slug, r.status, r.adoptCount, r.updatedAt.toISOString()].join(" ");
    assert.deepEqual(again.map(key).sort(), before.map(key).sort());
  });

  test("an app made from a removed template still opens, reads its Data and draws its Settings", async () => {
    const wire = await lib.appBundleResponse(tenantId, oldApp);
    assert.ok(wire);
    assert.equal(wire.app.templateSlug, "exercise");
    assert.ok(wire.components.length > 0);
    const overview = await lib.overviewData(tenantId, oldApp, []);
    assert.ok(overview);
    const col = (await lib.getCollectionContext(tenantId, wire.collections[0].id))!;
    const page = await lib.tableRowsPage(tenantId, col, null, null);
    assert.deepEqual(page.rows.map((r) => r.data.exercise), ["Squat"]);
    // Its Settings: the structure it is drawn from, and nothing that reads the template it was made from fails.
    const spec = await lib.exportAppSpec(tenantId, oldApp);
    assert.ok(spec && spec.errors.length === 0);
    assert.equal(spec.fixed, false);
  });
});
