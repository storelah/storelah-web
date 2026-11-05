/**
 * Seeds Storelah's default templates (src/lib/templates/defaults.ts), the specific ones and the starters, as published
 * rows with no tenant, author "Storelah". Usage: pnpm templates:seed. Runs in pnpm release.
 *
 * Idempotent, keyed by slug: a default that exists is rewritten from the file (name, description, "good for", story and things
 * to say, category, starter, icon, palette, spec) and stays published; its adoption count and creation time are kept. A
 * default without a story or examples is written with none, so one taken out of the file goes from its page too. Runs on the owner connection, as app_user
 * can never write a row without a tenant. Refuses to seed a spec that fails its checks or draws any lint warning.
 * scripts/mobile-e2e-seed.ts calls seedTemplates too, so the app's Templates and Build flows have a gallery to show.
 */
import "dotenv/config";
import { pathToFileURL } from "node:url";
import { sql } from "drizzle-orm";
import { db, pool } from "@/lib/db/client";
import * as t from "@/lib/db/schema";
import { DEFAULT_TEMPLATES } from "@/lib/templates/defaults";
import { checkTemplateSpec } from "@/lib/templates/spec";
import { STORELAH_AUTHOR } from "@/lib/templates/templates";

/** Upserts every default template as published (see above); `log: false` keeps it quiet. */
export async function seedTemplates({ log = true }: { log?: boolean } = {}): Promise<void> {
  for (const d of DEFAULT_TEMPLATES) {
    const check = checkTemplateSpec(d.spec);
    const problems = check.ok ? check.warnings : [...check.errors, ...check.warnings];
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

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  seedTemplates()
    .catch((e) => {
      console.error(e);
      process.exitCode = 1;
    })
    .finally(() => pool.end());
}
