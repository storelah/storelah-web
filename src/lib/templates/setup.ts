/**
 * Setup to app (docs/architecture/template-foundation.md section 7): `POST /api/templates/[slug]/setup { answers, clientKey }`.
 * The answers are checked again here (packages/shared/src/templates/setup.ts), then one transaction as actor `app` makes
 * everything: the app with its template link, config and client key; its tables with their rules; its cards with their
 * `$answers` filled in; the rows `setup.writes` makes; and with an engine, its state, its sources and the rows due by
 * today (her last payday's Salary row, with its posting and notice), each through the scheduled job's own step and
 * audited, so the cursor ends on the next payday.
 *
 * Nothing is left behind when any step fails. A replayed `clientKey` returns the app it made, by the partial unique on
 * `apps (tenant_id, client_key)`, also when two arrive at once. The adoption count and the schema cache follow the commit.
 *
 * One app per template set up: a tenant that already has one (setUpFrom) is refused with its slug, so a deep link or a
 * second Start can't make "Expenses 2". The check runs under a lock per tenant and template, so two at once make one.
 * Once that app is deleted, the template can be set up again.
 */
import { randomUUID } from "node:crypto";
import { audit } from "@storelah/shared/money/audit";
import { applyEffects, postDue, type MoneyEffects } from "@storelah/shared/money/commands";
import type { Ymd } from "@storelah/shared/money/ymd";
import { serverToday } from "@/lib/money/clock";
import { checkAnswers, engineStart, fillComponents, setupRows } from "@storelah/shared/templates/setup";
import { and, asc, eq, isNotNull, sql } from "drizzle-orm";
import type { TemplateSpec } from "@storelah/shared/templates/spec";
import { applyBlueprintTx } from "@/lib/ai/blueprint";
import { withTenant, type Tx } from "@/lib/db/client";
import * as t from "@/lib/db/schema";
import { invalidateTenantSchema } from "@/lib/ingest/schema-cache";
import { ENGINE_TABLES, engineOf, readFacts, writeEffects, type EngineTable, type MoneyApp } from "@/lib/money/store";
import { limitErrorMessage } from "@/lib/record-limits";
import { writeRecords } from "@/lib/record-write";
import { blueprintOf, checkTemplateSpec } from "./spec";
import { countAdoption, freeAppName, getTemplate, TEMPLATE_GONE, templateLink } from "./templates";

/** The phone's key for one setup: it sends the same key again when it retries. */
export const CLIENT_KEY = /^[A-Za-z0-9_-]{8,64}$/;

/** Where setup is, for a test that makes a step fail: nothing may be left behind after any of them. */
export type SetupStage = "app" | "rows" | "engine" | "posting";

export type SetupResult =
  | { ok: true; slug: string; name: string; replayed: boolean }
  /** `slug`: the app the tenant already set up from this template, when that is why. */
  | { ok: false; status: 400 | 404 | 409; error: string; step?: string; slug?: string };

const NO_SETUP = "This template has no setup. Use it as it is.";

/** Postgres unique_violation (23505); drizzle wraps the driver's error as its cause. */
function isUniqueViolation(e: unknown): boolean {
  const err = e as { code?: string; cause?: { code?: string } } | null;
  return err?.code === "23505" || err?.cause?.code === "23505";
}

/** Why setup refuses a template the tenant already set up. */
export const alreadySetUp = (name: string) => `You already have ${name}. Open it from Home.`;

/**
 * The tenant's app set up from this template as it is now, or null. Setup leaves the template's slug on the app and
 * its `setup` in the app's config, and with an engine, the engine's state. An app adopted from an older spec of the
 * same slug (the old Finance template, with no setup) has neither, so it doesn't count.
 */
export async function setUpFrom(tx: Tx, tenantId: string, slug: string, spec: Pick<TemplateSpec, "engine">): Promise<{ slug: string; name: string } | null> {
  const [app] = await tx
    .select({ slug: t.apps.slug, name: t.apps.name })
    .from(t.apps)
    .where(
      and(
        eq(t.apps.tenantId, tenantId),
        eq(t.apps.templateSlug, slug),
        sql`${t.apps.config} ? 'setup'`,
        spec.engine ? isNotNull(t.apps.engineState) : undefined,
      ),
    )
    .orderBy(asc(t.apps.createdAt))
    .limit(1);
  return app ?? null;
}

/** The app the tenant set up from this template, read on its own (the template page's "Open Expenses"). */
export async function templateAppOf(tenantId: string, slug: string, spec: unknown): Promise<{ slug: string; name: string } | null> {
  const check = checkTemplateSpec(spec);
  if (!check.ok || !check.spec.setup) return null;
  const parsed = check.spec;
  return withTenant(tenantId, (tx) => setUpFrom(tx, tenantId, slug, parsed));
}

/** Thrown inside setup's transaction when the tenant already has the template's app: nothing is written. */
class AlreadySetUpError extends Error {
  constructor(readonly app: { slug: string; name: string }) {
    super(`setup: already set up as ${app.slug}`);
  }
}

async function madeWith(tenantId: string, clientKey: string): Promise<{ slug: string; name: string } | null> {
  const [app] = await withTenant(tenantId, (tx) =>
    tx.select({ slug: t.apps.slug, name: t.apps.name }).from(t.apps).where(and(eq(t.apps.tenantId, tenantId), eq(t.apps.clientKey, clientKey))).limit(1),
  );
  return app ?? null;
}

/**
 * Makes the tenant's app from a template with setup and the answers given. `today` is the server's (APP_TZ); `fail`
 * is the tests' way to make a step throw.
 */
export async function setupTemplate(
  tenantId: string,
  slug: string,
  body: { answers?: unknown; clientKey?: unknown },
  opts: { today?: Ymd; fail?: (stage: SetupStage) => void } = {},
): Promise<SetupResult> {
  const { today = serverToday(), fail = () => {} } = opts;
  if (typeof body.clientKey !== "string" || !CLIENT_KEY.test(body.clientKey)) return { ok: false, status: 400, error: "clientKey: 8 to 64 letters, digits, - or _" };
  const clientKey = body.clientKey;
  const template = await getTemplate(slug, tenantId);
  if (!template) return { ok: false, status: 404, error: TEMPLATE_GONE };
  const check = checkTemplateSpec(template.spec);
  if (!check.ok) return { ok: false, status: 400, error: check.errors[0] ?? "This template can't be set up." };
  const spec = check.spec;
  if (!spec.setup) return { ok: false, status: 400, error: NO_SETUP };

  const replay = await madeWith(tenantId, clientKey);
  if (replay) return { ok: true, ...replay, replayed: true };
  const answers = checkAnswers(spec.setup, body.answers, today);
  if (!answers.ok) return { ok: false, status: 400, error: answers.error, step: answers.step };

  const name = await freeAppName(tenantId, spec.app.name);
  const blueprint = { ...blueprintOf({ ...spec, app: { ...spec.app, name } }), components: fillComponents(spec.components, answers.answers) };
  const prompt = `Set up from the template "${template.name}" by ${template.authorName}.`;
  try {
    const made = await withTenant(
      tenantId,
      async (tx) => {
        // One at a time per tenant and template, so two setups at once can't both find none.
        await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${`setup:${tenantId}:${slug}`}, 0))`);
        const already = await setUpFrom(tx, tenantId, slug, spec);
        if (already) throw new AlreadySetUpError(already);
        const app = await applyBlueprintTx(tx, tenantId, prompt, blueprint, {
          ...templateLink(slug, spec),
          clientKey,
          color: spec.app.color ?? null,
          themed: spec.app.themed ?? true,
        });
        fail("app");
        const start = spec.engine ? engineStart(spec.engine, answers, today, randomUUID) : null;
        const tables = await tablesOf(tx, tenantId, app.appId);
        const rows = setupRows(spec, answers, start?.firstStart);
        if (rows.length) {
          await writeRecords(tx, { tenantId }, { op: "insert", rows: rows.map((r) => ({ id: randomUUID(), collectionId: tables.get(r.table)!, data: r.data, source: "app" })) });
        }
        fail("rows");
        if (start) {
          const engine = engineOf({ engine: spec.engine })!;
          const money: MoneyApp = {
            tenantId,
            appId: app.appId,
            tables: Object.fromEntries(ENGINE_TABLES.map((n) => [n, tables.get(engine.tables[n])!])) as Record<EngineTable, string>,
          };
          const begin: MoneyEffects = {
            inserts: [],
            patches: [],
            deletes: [],
            restores: [],
            sources: start.sources.map((source) => ({ op: "set" as const, source, nextDue: source.nextNatural })),
            state: start.state,
            notices: [],
          };
          await writeEffects(tx, money, begin, "app");
          fail("engine");
          await postFirstRows(tx, money, today);
          fail("posting");
        }
        return app;
      },
      { actor: "app" },
    );
    await countAdoption(tenantId, slug);
    return { ok: true, slug: made.slug, name, replayed: false };
  } catch (e) {
    // The same setup sent twice at once meets the first on the client key's index, or on the slug's they both picked:
    // the first one's app is the answer.
    if (isUniqueViolation(e) || e instanceof AlreadySetUpError) {
      const first = await madeWith(tenantId, clientKey);
      if (first) return { ok: true, ...first, replayed: true };
    }
    if (e instanceof AlreadySetUpError) return { ok: false, status: 409, error: alreadySetUp(e.app.name), slug: e.app.slug };
    if (e instanceof SetupAuditError) return { ok: false, status: 400, error: e.problems[0] ?? "That doesn't add up yet." };
    const refused = limitErrorMessage(e);
    if (refused) return { ok: false, status: 409, error: refused };
    throw e;
  } finally {
    invalidateTenantSchema(tenantId);
  }
}

/** The app's tables by key. */
async function tablesOf(tx: Tx, tenantId: string, appId: string): Promise<Map<string, string>> {
  const cols = await tx.select({ id: t.collections.id, key: t.collections.key }).from(t.collections).where(and(eq(t.collections.tenantId, tenantId), eq(t.collections.appId, appId)));
  return new Map(cols.map((c) => [c.key, c.id]));
}

/** The first month fails its audit: the answers can't make an app, so setup refuses them as a 400. */
class SetupAuditError extends Error {
  constructor(readonly problems: readonly string[]) {
    super(`setup: the first month fails its audit: ${problems.join(" ")}`);
  }
}

/** Most rows one source posts at setup: only what landed between her last payday and today. */
const MAX_FIRST_ROWS = 2;

/**
 * Each source's rows due by today, through the scheduled job's own step (postDue), audited, each with its notice. A
 * starting source has exactly one: her last payday's row. A failed audit throws, so setup leaves nothing.
 */
async function postFirstRows(tx: Tx, app: MoneyApp, today: Ymd): Promise<void> {
  const sourceIds = (await readFacts(tx, app, today)).sources.map((s) => s.id);
  for (const sourceId of sourceIds) {
    for (let i = 0; i < MAX_FIRST_ROWS; i++) {
      const facts = await readFacts(tx, app, today);
      const effects = postDue(facts, sourceId);
      if (!effects) break;
      const problems = audit(applyEffects(facts, effects));
      if (problems.length) throw new SetupAuditError(problems);
      const ids = await writeEffects(tx, app, effects, "app");
      const recordId = ids.get("payday");
      if (recordId) await tx.insert(t.notices).values({ tenantId: app.tenantId, appId: app.appId, kind: "row_added", recordId, actor: "app" });
    }
  }
}
