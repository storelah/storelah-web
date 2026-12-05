/**
 * The setup route's work on Postgres (src/lib/templates/setup.ts, docs/architecture/template-foundation.md section 7):
 * Expenses set up from Aina's answers makes a true first month, a failure at any step leaves nothing, a replayed client
 * key returns the same app (also when two arrive at once), refused answers write nothing, a setup with no engine
 * sets Gym's Cost per visit from an answer, and a template already set up is refused with the app's slug, while an app
 * made from the old Finance template of the same slug is not one, and a deleted one can be set up again.
 *
 * Needs a real, migrated Postgres, so it is skipped unless TEST_DATABASE_URL is set (see tenant-isolation.test.ts).
 */
import { after, before, describe, test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { audit } from "@storelah/shared/money/audit";
import { today as figures } from "@storelah/shared/money/values";
import type { TemplateSpec } from "@storelah/shared/templates/spec";
import { AINA_ANSWERS, EXPENSES_LATER, EXPENSES_V2 } from "../../packages/shared/test/expenses-v2";

const url = process.env.TEST_DATABASE_URL;
const skip = url ? false : "set TEST_DATABASE_URL to a migrated throwaway Postgres to run it";
// The db client reads DATABASE_URL when it is loaded: point it at the test database first.
if (url) process.env.DATABASE_URL = url;

/** Set up mid pay month: her last payday was 25 Oct, the next is 25 Nov. */
const TODAY = "2026-11-15";
const STAGES = ["app", "rows", "engine", "posting"] as const;

async function load() {
  const [client, t, drizzle, templates, setup, store, defaults, rows, apps, feed] = await Promise.all([
    import("@/lib/db/client"),
    import("@/lib/db/schema"),
    import("drizzle-orm"),
    import("@/lib/templates/templates"),
    import("@/lib/templates/setup"),
    import("@/lib/money/store"),
    import("./fixtures/templates"),
    import("./fixtures/storelah-row"),
    import("@/lib/apps"),
    import("@/lib/notifications-page"),
  ]);
  return { ...client, t, ...drizzle, ...templates, ...setup, ...store, ...defaults, ...rows, apps, ...feed };
}
type Lib = Awaited<ReturnType<typeof load>>;

describe("setting up a template", { skip }, () => {
  let lib: Lib;
  const tenants: string[] = [];
  const rows: string[] = [];

  before(async () => {
    lib = await load();
  });

  after(async () => {
    if (tenants.length) await lib.db.delete(lib.t.tenants).where(lib.inArray(lib.t.tenants.id, tenants));
    await lib.dropStorelahRows(rows);
    await lib.pool.end();
  });

  /** A tenant of its own, and `spec` as one of Storelah's templates under a test slug: only those set up. */
  const fresh = async (spec: TemplateSpec = EXPENSES_V2) => {
    const [{ id }] = await lib.db.insert(lib.t.tenants).values({ name: "template setup test" }).returning({ id: lib.t.tenants.id });
    tenants.push(id);
    const slug = await lib.storelahRow(`test-setup-${randomUUID().slice(0, 8)}`, spec);
    rows.push(slug);
    return { tenantId: id, slug };
  };
  const key = () => `setup-${randomUUID()}`;
  const setUp = (tenantId: string, slug: string, answers: unknown = AINA_ANSWERS, clientKey = key(), fail?: (stage: string) => void) =>
    lib.setupTemplate(tenantId, slug, { answers, clientKey }, { today: TODAY, fail });
  /** Everything the tenant has, counted: nothing may be left behind by a failed setup. */
  const counts = (tenantId: string) =>
    lib.withTenant(tenantId, async (tx) => {
      const n = async (table: typeof lib.t.apps | typeof lib.t.collections | typeof lib.t.fields | typeof lib.t.components | typeof lib.t.records | typeof lib.t.repeatSources | typeof lib.t.repeatPostings | typeof lib.t.notices) =>
        (await tx.select({ n: lib.sql<number>`count(*)::int` }).from(table).where(lib.eq(table.tenantId, tenantId)))[0].n;
      return {
        apps: await n(lib.t.apps),
        collections: await n(lib.t.collections),
        fields: await n(lib.t.fields),
        components: await n(lib.t.components),
        records: await n(lib.t.records),
        sources: await n(lib.t.repeatSources),
        postings: await n(lib.t.repeatPostings),
        notices: await n(lib.t.notices),
      };
    });
  const NONE = { apps: 0, collections: 0, fields: 0, components: 0, records: 0, sources: 0, postings: 0, notices: 0 };

  test("a commitment ending before the first start, or on no real date, is a 400 on its step and writes nothing", async () => {
    const { tenantId, slug } = await fresh();
    for (const until of ["2026-10-01", "garbage"]) {
      const answers = { ...AINA_ANSWERS, commitments: [...AINA_ANSWERS.commitments, { what: "Gym", amount: 50, day: 5, until }] };
      const r = await setUp(tenantId, slug, answers);
      assert.ok(!r.ok && r.status === 400 && r.step === "commits", JSON.stringify(r));
    }
    assert.deepEqual(await counts(tenantId), NONE);
  });

  test("the first month: her last payday's Salary row, its posting and notice, and the next payday due", async () => {
    const { tenantId, slug } = await fresh();
    const made = await setUp(tenantId, slug);
    assert.ok(made.ok && !made.replayed, JSON.stringify(made));

    const [app] = await lib.withTenant(tenantId, (tx) => tx.select().from(lib.t.apps).where(lib.and(lib.eq(lib.t.apps.tenantId, tenantId), lib.eq(lib.t.apps.slug, made.slug))));
    assert.equal(app.templateSlug, slug);
    assert.equal(app.templateRevision, EXPENSES_V2.revision);
    assert.deepEqual(Object.keys(app.config ?? {}).sort(), ["change", "data", "engine", "layout", "minCatalogue", "notify", "setup"]);
    assert.deepEqual(app.engineState, { firstStart: "2026-10-25", setupOn: TODAY, paydays: [{ from: "2026-10-25", day: 25, sourceId: app.engineState!.paydays[0].sourceId, anchors: [] }], moved: {}, currency: "MYR" });

    const bundle = await lib.withTenant(tenantId, (tx) => tx.select().from(lib.t.collections).where(lib.eq(lib.t.collections.appId, app.id)));
    const rules = Object.fromEntries(bundle.map((c) => [c.key, [c.writePolicy, c.schemaLocked, c.signedFieldKey]]));
    assert.deepEqual(rules, { expenses: ["open", true, null], income: ["open", true, "amount"], commitments: ["locked", true, null], plan: ["locked", true, null] });

    const facts = (await lib.loadMoney(tenantId, made.slug, TODAY))!;
    assert.deepEqual(audit(facts), []);
    assert.deepEqual(facts.moneyIn.map((r) => [r.what, r.amount, r.date]), [["Salary", 330_000, "2026-10-25"]]);
    assert.deepEqual(facts.postings.map((p) => [p.natural, p.kind]), [["2026-10-25", "repeat"]]);
    assert.equal(facts.sources[0].nextNatural, "2026-11-25");
    assert.equal(facts.commitments.length, 6);
    assert.deepEqual(facts.commitments.find((c) => c.what === "PTPTN"), { id: facts.commitments.find((c) => c.what === "PTPTN")!.id, what: "PTPTN", amount: 10_000, day: "last", from: "2026-10-25", until: null });
    assert.deepEqual(facts.plan.map((p) => [p.from, p.save]), [["2026-10-25", 25_400]]);
    const [source] = await lib.withTenant(tenantId, (tx) => tx.select().from(lib.t.repeatSources).where(lib.eq(lib.t.repeatSources.appId, app.id)));
    assert.equal(source.nextDue, "2026-11-25");
    const notices = await lib.withTenant(tenantId, (tx) => tx.select().from(lib.t.notices).where(lib.eq(lib.t.notices.appId, app.id)));
    assert.deepEqual(notices.map((n) => [n.kind, n.recordId]), [["row_added", facts.moneyIn[0].id]]);

    // The Ready screen's figures, as the engine works them out on the server: RM 3,300 in, RM 2,030 out, 20% kept.
    const now = figures(facts);
    assert.equal(now.firstMonth, true);
    assert.deepEqual([now.moneyIn, now.commitments, now.keepAmount, now.free], [330_000, 203_000, 25_400, 101_600]);
    // No earlier rows or months.
    assert.equal(now.key, 0);
  });

  test("Later on the phone's popup (round 93): a real Expenses from EXPENSES_LATER, RM 3,000 on the 25th, nothing out or kept", async () => {
    const { tenantId, slug } = await fresh();
    const made = await setUp(tenantId, slug, EXPENSES_LATER);
    assert.ok(made.ok && !made.replayed, JSON.stringify(made));
    const facts = (await lib.loadMoney(tenantId, made.slug, TODAY))!;
    assert.deepEqual(audit(facts), []);
    assert.deepEqual(facts.moneyIn.map((r) => [r.what, r.amount, r.date]), [["Salary", 300_000, "2026-10-25"]]);
    assert.equal(facts.sources[0].nextNatural, "2026-11-25");
    assert.deepEqual([facts.commitments.length, facts.plan.map((p) => p.save)], [0, [0]]);
    const now = figures(facts);
    assert.deepEqual([now.moneyIn, now.commitments, now.keepAmount, now.free], [300_000, 0, 0, 300_000]);
  });

  for (const stage of STAGES) {
    test(`a failure after ${stage} leaves nothing behind`, async () => {
      const { tenantId, slug } = await fresh();
      await assert.rejects(
        setUp(tenantId, slug, AINA_ANSWERS, key(), (at) => {
          if (at === stage) throw new Error(`injected at ${stage}`);
        }),
        new RegExp(`injected at ${stage}`),
      );
      assert.deepEqual(await counts(tenantId), NONE);
    });
  }

  test("a replayed client key returns the same app, also when two arrive at once", async () => {
    const { tenantId, slug } = await fresh();
    const clientKey = key();
    const first = await setUp(tenantId, slug, AINA_ANSWERS, clientKey);
    const again = await setUp(tenantId, slug, { ...AINA_ANSWERS, salary: 9000 }, clientKey);
    assert.ok(first.ok && again.ok);
    assert.deepEqual([again.slug, again.replayed], [first.slug, true]);
    const once = await counts(tenantId);
    assert.equal(once.apps, 1);

    const other = await fresh();
    const racing = key();
    const both = await Promise.all([setUp(other.tenantId, other.slug, AINA_ANSWERS, racing), setUp(other.tenantId, other.slug, AINA_ANSWERS, racing)]);
    assert.ok(both.every((r) => r.ok), JSON.stringify(both));
    assert.equal(new Set(both.map((r) => (r.ok ? r.slug : ""))).size, 1);
    assert.equal((await counts(other.tenantId)).apps, 1);
  });

  test("a template already set up is refused with its app's slug, also two at once, until that app is deleted", async () => {
    const { tenantId, slug } = await fresh();
    const made = await setUp(tenantId, slug);
    assert.ok(made.ok);
    assert.deepEqual(await lib.templateAppOf(tenantId, slug, EXPENSES_V2), { slug: made.slug, name: "Expenses" });

    // A second Start, a deep link: a new key, refused in words, with the app to open.
    assert.deepEqual(await setUp(tenantId, slug), { ok: false, status: 409, error: "You already have Expenses. Open it from Home.", slug: made.slug });
    // Answers that can't make an app still say so first, on their step.
    assert.equal((await setUp(tenantId, slug, { ...AINA_ANSWERS, salary: 100 })).ok, false);
    assert.equal((await counts(tenantId)).apps, 1);

    // Deleted, it can be set up again.
    assert.equal(await lib.apps.deleteApp(tenantId, made.slug, { deleteObjects: async (keys) => keys.length }), true);
    assert.equal(await lib.templateAppOf(tenantId, slug, EXPENSES_V2), null);
    const again = await setUp(tenantId, slug);
    assert.ok(again.ok && !again.replayed, JSON.stringify(again));

    // Two Starts at once with different keys: one app, the other refused.
    const other = await fresh();
    const both = await Promise.all([setUp(other.tenantId, other.slug), setUp(other.tenantId, other.slug)]);
    assert.deepEqual(both.map((r) => r.ok).sort(), [false, true]);
    assert.equal((await counts(other.tenantId)).apps, 1);
  });

  test("an app from the old Finance template of the same slug isn't Expenses: the new one can still be set up", async () => {
    const { tenantId, slug } = await fresh();
    // What /adopt left from the old Finance spec: the template's slug, a config with no setup and no engine state.
    await lib.withTenant(
      tenantId,
      (tx) => tx.insert(lib.t.apps).values({ tenantId, slug: "finance", name: "Expenses", prompt: "Adopted the old Finance template.", templateSlug: slug, templateRevision: 1, config: { layout: { home: {} } } }),
      { actor: "app" },
    );
    assert.equal(await lib.templateAppOf(tenantId, slug, EXPENSES_V2), null);
    const made = await setUp(tenantId, slug);
    assert.ok(made.ok, JSON.stringify(made));
    assert.notEqual(made.slug, "finance");
    assert.equal((await counts(tenantId)).apps, 2);
    assert.deepEqual(await lib.templateAppOf(tenantId, slug, EXPENSES_V2), { slug: made.slug, name: made.name });
    assert.equal((await setUp(tenantId, slug)).ok, false, "and then it is had");
  });

  test("refused answers say why and which step, and write nothing", async () => {
    const { tenantId, slug } = await fresh();
    assert.deepEqual(await setUp(tenantId, slug, { ...AINA_ANSWERS, salary: 2000 }), { ok: false, status: 400, error: "Your commitments come to more than your salary.", step: "commits" });
    assert.deepEqual(await setUp(tenantId, slug, { ...AINA_ANSWERS, salary: 100 }), { ok: false, status: 400, error: "At least RM 500 a month.", step: "salary" });
    assert.deepEqual(await setUp(tenantId, slug, AINA_ANSWERS, "short"), { ok: false, status: 400, error: "clientKey: 8 to 64 letters, digits, - or _" });
    assert.deepEqual(await counts(tenantId), NONE);
    // A template with no setup is /adopt's.
    assert.deepEqual(await setUp(tenantId, "exercise-none"), { ok: false, status: 404, error: lib.TEMPLATE_GONE });
  });

  test("a currency picked on setup is kept in the engine's state and its amount fields, and another is refused (round 64)", async () => {
    const { tenantId, slug } = await fresh();
    assert.deepEqual(await setUp(tenantId, slug, { ...AINA_ANSWERS, currency: "EUR" }), { ok: false, status: 400, error: "Pick one of the currencies.", step: "salary" });
    assert.deepEqual(await setUp(tenantId, slug, { ...AINA_ANSWERS, currency: "SGD", salary: 100 }), { ok: false, status: 400, error: "At least S$500 a month.", step: "salary" });
    assert.deepEqual(await counts(tenantId), NONE);
    const made = await setUp(tenantId, slug, { ...AINA_ANSWERS, currency: "SGD" });
    assert.ok(made.ok, JSON.stringify(made));
    const [app] = await lib.withTenant(tenantId, (tx) => tx.select().from(lib.t.apps).where(lib.and(lib.eq(lib.t.apps.tenantId, tenantId), lib.eq(lib.t.apps.slug, made.slug))));
    assert.equal(app.engineState?.currency, "SGD");
    const amounts = await lib.withTenant(tenantId, (tx) =>
      tx.select({ options: lib.t.fields.options, description: lib.t.fields.description }).from(lib.t.fields).where(lib.and(lib.eq(lib.t.fields.tenantId, tenantId), lib.eq(lib.t.fields.type, "currency"))),
    );
    assert.ok(amounts.length >= 3);
    for (const f of amounts) {
      assert.equal((f.options as { currency?: string }).currency, "SGD");
      assert.ok(!f.description.includes("ringgit"), f.description);
    }
    assert.ok(amounts.some((f) => f.description.endsWith("in Singapore dollars")));
    // Its first Salary line in Notifications is in Singapore dollars.
    const lines = (await lib.notificationsPage(tenantId)).rows.flatMap((r) => (r.type === "notice" ? [r.text] : []));
    assert.deepEqual(lines, ["S$3,300 Salary added"]);
  });

  test("a setup with no engine sets Gym's Cost per visit from an answer", async () => {
    const gym = structuredClone(lib.ALL_TEMPLATES.find((d) => d.slug === "exercise")!.spec);
    const cost = gym.components.find((c) => c.title === "Cost per visit")!;
    cost.config = { ...cost.config, cost: "$answers.membership" };
    gym.setup = { steps: [{ id: "membership", kind: "money", answer: "membership", title: "What's your membership?", min: 1, max: 5000 }] };
    const { tenantId, slug } = await fresh(gym);
    const made = await setUp(tenantId, slug, { membership: 180 });
    assert.ok(made.ok, JSON.stringify(made));
    const comps = await lib.withTenant(tenantId, (tx) =>
      tx.select({ title: lib.t.components.title, config: lib.t.components.config }).from(lib.t.components).innerJoin(lib.t.apps, lib.eq(lib.t.apps.id, lib.t.components.appId)).where(lib.and(lib.eq(lib.t.apps.tenantId, tenantId), lib.eq(lib.t.apps.slug, made.slug))),
    );
    assert.equal((comps.find((c) => c.title === "Cost per visit")!.config as { cost: unknown }).cost, 180);
    const [app] = await lib.withTenant(tenantId, (tx) => tx.select().from(lib.t.apps).where(lib.and(lib.eq(lib.t.apps.tenantId, tenantId), lib.eq(lib.t.apps.slug, made.slug))));
    assert.equal(app.engineState, null);
    assert.deepEqual(Object.keys(app.config ?? {}).sort(), ["layout", "minCatalogue", "setup"]);
  });
});
