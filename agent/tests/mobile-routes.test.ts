/**
 * The JSON bodies the Expo app reads (src/lib/apps.ts: appsResponse, appBundleResponse; the spec route maps exportAppSpec), checked
 * against the shared contracts (packages/shared/src/api/contracts.ts). Also: another tenant's slug gives null, `today`
 * is the app's local day, and the resolved theme tokens equal what the web's `themeVars` emits for every palette.
 * T16 and T19 extend this file.
 *
 * Needs a real, migrated Postgres, so it is skipped unless TEST_DATABASE_URL is set (see tenant-isolation.test.ts).
 */
import { after, before, describe, test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import type { TSchema } from "@sinclair/typebox";
import { Value } from "@sinclair/typebox/value";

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
    await lib.pool.end();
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
