/**
 * Adoption's link to its template and `layout.fixed` on Postgres (docs/architecture/template-foundation.md section 1):
 * an adopted app keeps the template's slug, revision, config and table rules; a template with setup is refused by
 * /adopt and by a build, a saved conversation's slug included; and each route a fixed layout refuses says so, through
 * the function it calls. scripts/smoke-mobile.ts asks the same routes over HTTP.
 *
 * Needs a real, migrated Postgres, so it is skipped unless TEST_DATABASE_URL is set (see tenant-isolation.test.ts).
 */
import { after, before, describe, test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { COLUMNS_LOCKED_REASON } from "@storelah/shared/records/write-policy";
import { LAYOUT_FIXED_REASON, SETUP_NEEDED_APP_REASON, SETUP_NEEDED_WEB_REASON, type TemplateSpec } from "@storelah/shared/templates/spec";
import { EXPENSES_V2 } from "../../packages/shared/test/expenses-v2";

const url = process.env.TEST_DATABASE_URL;
const skip = url ? false : "set TEST_DATABASE_URL to a migrated throwaway Postgres to run it";
// The db client reads DATABASE_URL when it is loaded: point it at the test database first.
if (url) process.env.DATABASE_URL = url;

async function load() {
  const [client, t, drizzle, templates, defaults, apps, schemaEdit, conversations, seed] = await Promise.all([
    import("@/lib/db/client"),
    import("@/lib/db/schema"),
    import("drizzle-orm"),
    import("@/lib/templates/templates"),
    import("@/lib/templates/defaults"),
    import("@/lib/apps"),
    import("@/lib/schema-edit"),
    import("@/lib/conversations"),
    import("../../scripts/templates-seed"),
  ]);
  return { ...client, t, ...drizzle, ...templates, ...defaults, ...apps, ...schemaEdit, ...conversations, ...seed };
}
type Lib = Awaited<ReturnType<typeof load>>;

/** Gym with its layout fixed: the open tables a fixed layout locks, with no engine. */
const FIXED_GYM = (lib: Lib): TemplateSpec => {
  const { spec } = lib.DEFAULT_TEMPLATES.find((d) => d.slug === "exercise")!;
  return { ...structuredClone(spec), layout: { ...spec.layout, fixed: true } };
};
const phone = new Headers({ "x-client": "ios" });

describe("adoption's link and a fixed layout", { skip }, () => {
  let lib: Lib;
  const tenants: string[] = [];

  before(async () => {
    lib = await load();
    // Gym and Kedai are adopted by their default slugs.
    await lib.seedTemplates({ log: false });
  });

  after(async () => {
    if (tenants.length) await lib.db.delete(lib.t.tenants).where(lib.inArray(lib.t.tenants.id, tenants));
    await lib.pool.end();
  });

  const fresh = async () => {
    const [{ id }] = await lib.db.insert(lib.t.tenants).values({ name: "template adoption test" }).returning({ id: lib.t.tenants.id });
    tenants.push(id);
    return id;
  };
  /** A draft of `spec` in the tenant's account, adoptable by them. */
  const draft = async (tenantId: string, spec: TemplateSpec) => {
    const made = await lib.createDraft(tenantId, spec);
    assert.ok(made.ok, made.ok ? "" : made.errors.join("; "));
    return made.value.slug;
  };
  const appRow = (tenantId: string, slug: string) =>
    lib.withTenant(tenantId, async (tx) => (await tx.select().from(lib.t.apps).where(lib.and(lib.eq(lib.t.apps.tenantId, tenantId), lib.eq(lib.t.apps.slug, slug))))[0]);

  /** An adopted Gym whose layout is the template's, with a component id and a table id. */
  const fixedApp = async () => {
    const tenantId = await fresh();
    const adopted = await lib.adoptTemplate(tenantId, await draft(tenantId, FIXED_GYM(lib)));
    assert.ok(adopted.ok);
    const bundle = (await lib.getAppBundle(tenantId, adopted.value.slug))!;
    return { tenantId, slug: adopted.value.slug, bundle, componentId: bundle.components[0].id, collectionId: bundle.collections[0].id, fieldId: bundle.collections[0].fields[0].id };
  };

  test("an adopted app keeps its template's slug, revision, config and table rules", async () => {
    const tenantId = await fresh();
    const adopted = await lib.adoptTemplate(tenantId, "exercise");
    assert.ok(adopted.ok);
    const app = await appRow(tenantId, adopted.value.slug);
    assert.equal(app.templateSlug, "exercise");
    assert.equal(app.templateRevision, 1);
    assert.deepEqual(app.config, { layout: lib.DEFAULT_TEMPLATES.find((d) => d.slug === "exercise")!.spec.layout });
    // Gym keeps its column editing.
    const bundle = (await lib.getAppBundle(tenantId, adopted.value.slug))!;
    assert.deepEqual(bundle.collections.map((c) => [c.writePolicy, c.schemaLocked]), [["open", false]]);
    // The wire carries the link.
    const wire = await lib.appBundleResponse(tenantId, adopted.value.slug);
    assert.equal(wire?.app.templateSlug, "exercise");
    assert.equal(wire?.app.templateRevision, 1);

    // An old spec (no specVersion) is linked too, as its first revision, with no config.
    const old = await lib.adoptTemplate(tenantId, "shop-sales");
    assert.ok(old.ok);
    const oldApp = await appRow(tenantId, old.value.slug);
    assert.deepEqual([oldApp.templateSlug, oldApp.templateRevision, oldApp.config], ["shop-sales", 1, null]);
  });

  test("a fixed layout locks every table's columns", async () => {
    const { bundle } = await fixedApp();
    assert.ok(bundle.collections.every((c) => c.schemaLocked && c.writePolicy === "open"));
  });

  test("/adopt refuses a template with setup, in the phone's words or the web's", async () => {
    const tenantId = await fresh();
    const slug = await draft(tenantId, EXPENSES_V2);
    assert.deepEqual(await lib.adoptTemplate(tenantId, slug, lib.setupNeededReason(phone)), { ok: false, status: 400, errors: [SETUP_NEEDED_APP_REASON] });
    assert.deepEqual(await lib.adoptTemplate(tenantId, slug, lib.setupNeededReason(new Headers())), { ok: false, status: 400, errors: [SETUP_NEEDED_WEB_REASON] });
    const apps = await lib.withTenant(tenantId, (tx) => tx.select({ id: lib.t.apps.id }).from(lib.t.apps).where(lib.eq(lib.t.apps.tenantId, tenantId)));
    assert.equal(apps.length, 0);
  });

  test("a build refuses a template with setup, also through a saved conversation's slug", async () => {
    const tenantId = await fresh();
    const slug = await draft(tenantId, EXPENSES_V2);
    assert.deepEqual(await lib.templateForBuild(tenantId, slug, phone), { ok: false, status: 400, error: SETUP_NEEDED_APP_REASON });

    const userId = randomUUID();
    await lib.db.insert(lib.t.authUsers).values({ id: userId, name: "adoption", email: `${userId}@test.invalid`, tenantId });
    const conversationId = randomUUID();
    await lib.saveConversation(tenantId, userId, conversationId, [], slug);
    const saved = await lib.getConversation(tenantId, userId, conversationId);
    assert.equal(saved?.templateSlug, slug);
    assert.deepEqual(await lib.templateForBuild(tenantId, saved!.templateSlug!, new Headers()), { ok: false, status: 400, error: SETUP_NEEDED_WEB_REASON });
    // A template with no setup still starts a build.
    assert.equal((await lib.templateForBuild(tenantId, "exercise", phone)).ok, true);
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

  test("POST views/design: the route's check reads the app's config", async () => {
    const { bundle } = await fixedApp();
    const { isLayoutFixed } = await import("@storelah/shared/templates/spec");
    assert.equal(isLayoutFixed(bundle.app.config), true);
    const tenantId = await fresh();
    const open = await lib.adoptTemplate(tenantId, "exercise");
    assert.ok(open.ok);
    assert.equal(isLayoutFixed((await lib.getAppBundle(tenantId, open.value.slug))!.app.config), false);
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

  test("GET spec and POST /api/templates: the export says the layout is fixed", async () => {
    const { tenantId, slug } = await fixedApp();
    assert.equal((await lib.exportAppSpec(tenantId, slug))?.fixed, true);
    const other = await lib.adoptTemplate(tenantId, "exercise");
    assert.ok(other.ok);
    assert.equal((await lib.exportAppSpec(tenantId, other.value.slug))?.fixed, false);
  });
});
