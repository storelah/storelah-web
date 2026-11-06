/**
 * Seeds Storelah's default templates (src/lib/templates/defaults.ts, today Expenses and To-do) as published rows with no
 * tenant, author "Storelah", then takes every other Storelah template off the gallery. Usage: pnpm templates:seed.
 * Runs in pnpm release.
 *
 * Idempotent, keyed by slug: a default that exists is rewritten from the file (name, description, "good for", story and things
 * to say, category, starter, icon, palette, spec) and stays published; its adoption count and creation time are kept. A
 * default without a story or examples is written with none, so one taken out of the file goes from its page too. Runs on the owner connection, as app_user
 * can never write a row without a tenant. Refuses to seed a spec that fails its checks or draws any lint warning.
 *
 * Retiring (docs/architecture/template-foundation.md, "Expenses only"): a published row with no tenant whose slug is
 * not a default goes back to draft, the status a template off the gallery has, so it is no longer listed, opened or
 * adopted. Nothing else writes rows without a tenant (app_user can't), so "not a default" is exactly the templates
 * Storelah stopped shipping. The row is never deleted and keeps its spec and adoption count, so apps made from it keep
 * working. Repeatable: a second run finds nothing to retire.
 *
 * scripts/mobile-e2e-seed.ts calls seedTemplates too, so the app's Templates flow has a gallery to show.
 */
import "dotenv/config";
import { pathToFileURL } from "node:url";
import { and, eq, isNull, notInArray, sql } from "drizzle-orm";
import { db, pool } from "@/lib/db/client";
import * as t from "@/lib/db/schema";
import { DEFAULT_TEMPLATES } from "@/lib/templates/defaults";
import { seedProblems } from "@/lib/templates/spec";
import { STORELAH_AUTHOR } from "@/lib/templates/templates";

/** Upserts every default template, then retires the rest (see above); `log: false` keeps it quiet. */
export async function seedTemplates({ log = true }: { log?: boolean } = {}): Promise<void> {
  await upsertDefaults({ log });
  await retireRemoved({ log });
}

/** Upserts every default template as published. */
export async function upsertDefaults({ log = true }: { log?: boolean } = {}): Promise<void> {
  for (const d of DEFAULT_TEMPLATES) {
    const problems = seedProblems(d.spec);
    if (problems.length) throw new Error(`${d.slug}:\n  ${problems.join("\n  ")}`);
  }
  for (const d of DEFAULT_TEMPLATES) {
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
      authorName: STORELAH_AUTHOR,
    };
    await db
      .insert(t.templates)
      .values({ slug: d.slug, tenantId: null, publishedAt: new Date(), ...values })
      .onConflictDoUpdate({ target: t.templates.slug, set: { ...values, updatedAt: new Date() }, setWhere: sql`${t.templates.tenantId} is null` });
    if (log) console.log(`${d.starter ? "starter" : "template"} ${d.slug}: ${d.spec.components.length} components`);
  }
}

/**
 * Takes every published Storelah row (no tenant) that is not a default off the gallery, as a draft. Returns the slugs
 * it retired, none on a second run.
 */
export async function retireRemoved({ log = true }: { log?: boolean } = {}): Promise<string[]> {
  const retired = await db
    .update(t.templates)
    .set({ status: "draft", updatedAt: new Date() })
    .where(
      and(
        isNull(t.templates.tenantId),
        eq(t.templates.status, "published"),
        notInArray(
          t.templates.slug,
          DEFAULT_TEMPLATES.map((d) => d.slug),
        ),
      ),
    )
    .returning({ slug: t.templates.slug });
  const slugs = retired.map((r) => r.slug).sort();
  if (log) for (const slug of slugs) console.log(`template ${slug}: off the gallery (draft), row kept`);
  return slugs;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  seedTemplates()
    .catch((e) => {
      console.error(e);
      process.exitCode = 1;
    })
    .finally(() => pool.end());
}
