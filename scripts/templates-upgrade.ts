/**
 * Brings every app made from Expenses or To-do up to its template's current revision (founder decision of 2026-11-06,
 * docs/architecture/template-foundation.md section 2, "Versioning and migration"): its cards become the revision's, in
 * its order, and its frozen config is refreshed from the spec (`appConfigOf`), so `minCatalogue` names the catalogue the
 * new cards need. Each field of its tables that the spec has (the same key and type) takes the spec's description and
 * options, which the model and the server read when an entry is said: revision 3 of To-do dates a to-do said with no day
 * today. A field the spec has and its table doesn't is added, at the spec's position: revision 6 of both templates adds
 * `notes`, which its rows simply don't hold yet. The refreshed config carries each table's `data` too, its form and its
 * row's preview: revision 7 of both (round 45) reorders the forms and draws the preview's badges, from the config alone.
 * Revision 8 of both (v88's calendars) changes the calendar cards and To-do's week head alone. Revision 11 of Expenses
 * (board v110) puts its cards in a new order and changes Salary breakdown and Home's card (`layout.home.card`) alone.
 * Its rows, the fields it has and the engine's state never change: the cards read the same figures. The one exception is
 * Expenses' revision 10, the Plan in ringgit (the founder's savings model): each Plan row from before holds only its
 * share of what was left after commitments (`keep`, in percent), and gets its amount (`save`) here (planInRinggit).
 * Every release runs that conversion again for the Expenses apps already on revision 10 that hold a row without an
 * amount (plansInRinggit): a row the code from before wrote in percent while the release ran (the deploy window) is
 * converted by the next one, and reads as its share until then (values.ts savingsOf).
 * Usage: pnpm templates:upgrade. Runs in pnpm release, after templates:seed.
 *
 * An Expenses app is one setup made (as madeFrom in src/lib/templates/templates.ts finds it: the template's slug, its
 * `setup` in the config, the engine's state, read here across tenants). A To-do app is one adopted as it is, with no
 * setup: the template's slug and its fixed `layout` in the config. An app adopted from the old Finance template of the
 * same slug has neither and is left alone, as is every other app. A card the revision keeps is updated in place (its id
 * stays, so the page keeps its place by it), a new one is added and one it dropped is deleted: a fixed layout has only
 * the template's cards. Neither template's cards take setup answers.
 *
 * Idempotent: an upgraded app holds the current revision, so a second run finds nothing. One transaction per app, which
 * locks its row and looks at its revision again, so two runs at once upgrade it once.
 */
import "dotenv/config";
import { pathToFileURL } from "node:url";
import { and, asc, eq, gte, inArray, isNotNull, lt, sql } from "drizzle-orm";
import { currentPm, pmInfo, pmOf, shownOf } from "@storelah/shared/money/calendar";
import { payMonth, planOn, savingsOf } from "@storelah/shared/money/values";
import { inCurrency } from "@storelah/shared/templates/setup";
import { db, pool, withTenant, type Tx } from "@/lib/db/client";
import * as t from "@/lib/db/schema";
import { serverToday } from "@/lib/money/clock";
import { findMoneyApp, MONEY_COLUMNS, readFacts } from "@/lib/money/store";
import { writeRecords } from "@/lib/record-write";
import { DEFAULT_TEMPLATES } from "@/lib/templates/defaults";
import { appConfigOf, type TemplateSpec } from "@/lib/templates/spec";

type Card = { type: string; config: Record<string, unknown> };

/** Whether a stored card is the spec's `card`: the same `blocks` key, or the same type on the same table. */
const sameCard = (stored: Card, card: Card): boolean =>
  stored.type === card.type &&
  (card.type === "blocks" ? stored.config.key === card.config.key : stored.config.collection === card.config.collection);

/**
 * Whether a template's apps can be upgraded, and what marks one as made from its current spec rather than an older
 * spec of the same slug: the setup that made it, or the fixed layout it was adopted with.
 */
const upgradeable = (spec: TemplateSpec): boolean => !!spec.setup || spec.layout?.fixed === true;

/**
 * Revision 10's Plan in ringgit. Each Plan row that holds only its share (`keep`, in percent) is given its amount
 * (`save`): that share of what was left after commitments in the pay month it starts in (the pay month its natural start
 * shows in), as the engine counted that month with the share, in whole ringgit. That first month's figures stay as they
 * were; the months after it save the same amount however their money in moves.
 *
 * The pay month under way never moves on the day this runs: its Savings, Free, per day and Daily limit are the same just
 * before and just after. The row that covers it (planOn) and starts in it is given this month's amount to the sen. One
 * that started earlier (or later, the first row standing in) keeps its own first month's amount, and when this month's
 * share came to another amount, a row is added at this pay month's start with that amount to the sen and the same
 * share, so the months from here save what this one does.
 *
 * Its `keep` stays stored, and a row that has an amount is left alone (as is a pay month that has a row already), so a
 * second run changes nothing. In the app's own locked transaction, as the app (only the app writes a locked table).
 * Returns how many rows it gave an amount or added.
 */
export async function planInRinggit(tx: Tx, tenantId: string, appId: string, today = serverToday()): Promise<number> {
  const app = await findMoneyApp(tx, tenantId, appId, "id");
  if (!app) return 0;
  const facts = await readFacts(tx, app, today);
  const firstPm = (from: string) => pmOf(facts.state, shownOf(facts.state, from)) ?? 0;
  const current = currentPm(facts.state, facts.today);
  const natural = pmInfo(facts.state, current).natural;
  const covering = planOn(facts.plan, natural);
  // In sen, as the engine counted it with the share; stored in ringgit.
  const month = payMonth(facts, current);
  const now = month.keepAmount;
  const amounts = facts.plan
    .filter((row) => typeof row.save !== "number")
    .map((row) => {
      const pm = firstPm(row.from);
      const exact = row === covering && pm === current;
      return { id: row.id, save: exact ? now / 100 : Math.round(payMonth(facts, pm).keepAmount / 100) };
    });
  // Through the one writer of `records` (record-write.ts), as the money store writes the app's locked rows: a merge
  // that isn't a person's edit. Only rows read without an amount in this same locked transaction are given one.
  const who = { tenantId };
  for (const { id, save } of amounts) {
    await writeRecords(tx, who, { op: "silentPatch", id, values: { [MONEY_COLUMNS.plan.save]: save } });
  }
  // This pay month's row, when the row covering it started in another month and its amount would save another sum
  // this month than its share did (an amount is never more than what's left: values.ts savingsOf).
  const given = covering ? amounts.find((a) => a.id === covering.id) : undefined;
  const left = Math.max(0, month.moneyIn - month.commitments);
  const would = given ? savingsOf({ id: given.id, from: natural, save: Math.round(given.save * 100) }, left) : now;
  const added = !!covering && !!given && firstPm(covering.from) !== current && would !== now && !facts.plan.some((row) => row.from === natural);
  if (added && covering) {
    const keep = typeof covering.keep === "number" ? { [MONEY_COLUMNS.plan.keep]: covering.keep } : {};
    const data = { [MONEY_COLUMNS.plan.from]: natural, ...keep, [MONEY_COLUMNS.plan.save]: now / 100 };
    await writeRecords(tx, who, { op: "insert", rows: [{ collectionId: app.tables.plan, data, source: "app" }] });
  }
  return amounts.length + (added ? 1 : 0);
}

/**
 * The conversion again, for the Expenses apps already on `revision` or later that still hold a Plan row without an
 * amount (one the code from before wrote in percent during the deploy window): each in its own locked transaction, as
 * the app. Idempotent: a second run finds none. Returns the ids of the apps it converted a row in.
 */
export async function plansInRinggit(slug: string, spec: TemplateSpec, revision: number, today?: string): Promise<string[]> {
  const planKey = spec.engine?.tables.plan;
  if (!planKey) return [];
  const waiting = await db
    .select({ id: t.apps.id, tenantId: t.apps.tenantId })
    .from(t.apps)
    .where(
      and(
        eq(t.apps.templateSlug, slug),
        gte(t.apps.templateRevision, revision),
        isNotNull(t.apps.engineState),
        sql`exists (select 1 from ${t.records} r join ${t.collections} c on c.id = r.collection_id where c.app_id = ${t.apps.id} and c.key = ${planKey} and not (r.data ? ${MONEY_COLUMNS.plan.save}))`,
      ),
    );
  const converted: string[] = [];
  for (const { id, tenantId } of waiting) {
    const n = await withTenant(tenantId, async (tx) => {
      await tx.select({ id: t.apps.id }).from(t.apps).where(eq(t.apps.id, id)).for("update");
      return planInRinggit(tx, tenantId, id, today);
    }, { actor: "app" });
    if (n > 0) converted.push(id);
  }
  return converted;
}

/** Upgrades the apps made from `slug` to `spec`'s revision. Returns the ids of the apps it upgraded. */
export async function upgradeTemplateApps(slug: string, spec: TemplateSpec, { log = true, today }: { log?: boolean; today?: string } = {}): Promise<string[]> {
  const revision = spec.revision ?? 1;
  const config = appConfigOf(spec);
  if (!upgradeable(spec)) throw new Error(`template ${slug} has neither a setup nor a fixed layout, so no app of it is known as its own`);
  const behind = await db
    .select({ id: t.apps.id, tenantId: t.apps.tenantId })
    .from(t.apps)
    .where(
      and(
        eq(t.apps.templateSlug, slug),
        lt(t.apps.templateRevision, revision),
        spec.setup ? sql`${t.apps.config} ? 'setup'` : sql`${t.apps.config} -> 'layout' ->> 'fixed' = 'true'`,
        spec.engine ? isNotNull(t.apps.engineState) : undefined,
      ),
    );
  const upgraded: string[] = [];
  for (const { id, tenantId } of behind) {
    // As the app: its tables' columns are its template's, which only the app may change (fields_schema_locked).
    const done = await withTenant(tenantId, async (tx) => {
      const [app] = await tx
        .select({ revision: t.apps.templateRevision, config: t.apps.config, engineState: t.apps.engineState })
        .from(t.apps)
        .where(eq(t.apps.id, id))
        .for("update");
      if (!app || (app.revision ?? 1) >= revision) return false;
      const stored = await tx.select().from(t.components).where(eq(t.components.appId, id)).orderBy(asc(t.components.position));
      const kept = new Set<string>();
      for (const [position, card] of spec.components.entries()) {
        const values = { type: card.type, version: card.version, title: card.title, config: card.config, position };
        const found = stored.find((c) => !kept.has(c.id) && sameCard(c, card));
        if (found) {
          kept.add(found.id);
          await tx.update(t.components).set(values).where(eq(t.components.id, found.id));
        } else {
          await tx.insert(t.components).values({ tenantId, appId: id, ...values });
        }
      }
      const dropped = stored.filter((c) => !kept.has(c.id)).map((c) => c.id);
      if (dropped.length) await tx.delete(t.components).where(inArray(t.components.id, dropped));
      // The spec's words and options for the fields it has, as the model and the server read them on a new entry; a
      // field it lacks (a later revision's column, as 6's notes) is added where the spec puts it.
      // In the app's own currency, as setup wrote them: an app set up in Singapore dollars keeps them.
      const currency = app.engineState?.currency;
      const tables = await tx.select({ id: t.collections.id, key: t.collections.key }).from(t.collections).where(eq(t.collections.appId, id));
      for (const table of inCurrency(spec.collections, currency)) {
        const own = tables.find((c) => c.key === table.key);
        if (!own) continue;
        const has = new Set(
          (await tx.select({ key: t.fields.key }).from(t.fields).where(eq(t.fields.collectionId, own.id))).map((f) => f.key),
        );
        for (const [position, f] of table.fields.entries()) {
          if (!has.has(f.key)) {
            await tx
              .insert(t.fields)
              .values({ tenantId, collectionId: own.id, key: f.key, label: f.label, type: f.type, options: f.options, description: f.description, position })
              .onConflictDoNothing();
            continue;
          }
          await tx
            .update(t.fields)
            .set({ description: f.description, options: f.options })
            .where(and(eq(t.fields.collectionId, own.id), eq(t.fields.key, f.key), eq(t.fields.type, f.type)));
        }
      }
      // The Plan in ringgit, once the table has its Savings column (revision 10 on).
      if (spec.engine && revision >= 10 && spec.collections.some((c) => c.key === spec.engine?.tables.plan && c.fields.some((f) => f.key === MONEY_COLUMNS.plan.save)))
        await planInRinggit(tx, tenantId, id, today);
      await tx.update(t.apps).set({ templateRevision: revision, config: { ...app.config, ...config } }).where(eq(t.apps.id, id));
      return true;
    }, { actor: "app" });
    if (done) upgraded.push(id);
  }
  if (log) console.log(`template ${slug}: ${upgraded.length} app${upgraded.length === 1 ? "" : "s"} upgraded to revision ${revision}`);
  return upgraded;
}

/** Revision 10 of Expenses: the first whose Plan holds its savings in ringgit (`save`). */
const PLAN_IN_RINGGIT = 10;

/**
 * Upgrades the apps of every default template that setup builds or that fixes its layout: Expenses and To-do. Then the
 * Plan conversion again for Expenses apps already on revision 10 or later (the deploy window: plansInRinggit).
 */
export async function upgradeTemplates({ log = true }: { log?: boolean } = {}): Promise<void> {
  for (const d of DEFAULT_TEMPLATES) {
    if (!upgradeable(d.spec)) continue;
    await upgradeTemplateApps(d.slug, d.spec, { log });
    if (d.spec.engine && (d.spec.revision ?? 1) >= PLAN_IN_RINGGIT) {
      const converted = await plansInRinggit(d.slug, d.spec, PLAN_IN_RINGGIT);
      if (log && converted.length) console.log(`template ${d.slug}: a Plan row in percent given its amount in ${converted.length} app${converted.length === 1 ? "" : "s"}`);
    }
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  upgradeTemplates()
    .catch((e) => {
      console.error(e);
      process.exitCode = 1;
    })
    .finally(() => pool.end());
}
