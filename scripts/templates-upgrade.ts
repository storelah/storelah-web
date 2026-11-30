/**
 * Brings every app made from Expenses or To-do up to its template's current revision (founder decision of 2026-11-06,
 * docs/architecture/template-foundation.md section 2, "Versioning and migration"): its cards become the revision's, in
 * its order, and its frozen config is refreshed from the spec (`appConfigOf`), so `minCatalogue` names the catalogue the
 * new cards need. Each field of its tables that the spec has (the same key and type) takes the spec's description and
 * options, which the model and the server read when an entry is said: revision 3 of To-do dates a to-do said with no day
 * today. A field the spec has and its table doesn't is added, at the spec's position: revision 6 of both templates adds
 * `notes`, which its rows simply don't hold yet. The refreshed config carries each table's `data` too, its form and its
 * row's preview: revision 7 of both (round 45) reorders the forms and draws the preview's badges, from the config alone.
 * Revision 8 of both (v88's calendars) changes the calendar cards and To-do's week head alone.
 * Its rows, the fields it has and the engine's state never change: the cards read the same figures. Usage: pnpm
 * templates:upgrade. Runs in pnpm release, after templates:seed.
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
import { and, asc, eq, inArray, isNotNull, lt, sql } from "drizzle-orm";
import { inCurrency } from "@storelah/shared/templates/setup";
import { db, pool, withTenant } from "@/lib/db/client";
import * as t from "@/lib/db/schema";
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

/** Upgrades the apps made from `slug` to `spec`'s revision. Returns the ids of the apps it upgraded. */
export async function upgradeTemplateApps(slug: string, spec: TemplateSpec, { log = true }: { log?: boolean } = {}): Promise<string[]> {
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
      await tx.update(t.apps).set({ templateRevision: revision, config: { ...app.config, ...config } }).where(eq(t.apps.id, id));
      return true;
    }, { actor: "app" });
    if (done) upgraded.push(id);
  }
  if (log) console.log(`template ${slug}: ${upgraded.length} app${upgraded.length === 1 ? "" : "s"} upgraded to revision ${revision}`);
  return upgraded;
}

/** Upgrades the apps of every default template that setup builds or that fixes its layout: Expenses and To-do. */
export async function upgradeTemplates({ log = true }: { log?: boolean } = {}): Promise<void> {
  for (const d of DEFAULT_TEMPLATES) if (upgradeable(d.spec)) await upgradeTemplateApps(d.slug, d.spec, { log });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  upgradeTemplates()
    .catch((e) => {
      console.error(e);
      process.exitCode = 1;
    })
    .finally(() => pool.end());
}
