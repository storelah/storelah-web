/**
 * Test-only: a row in `templates` as scripts/templates-seed.ts writes one of Storelah's (no tenant, published, author
 * Storelah), under a test slug, for a test that needs a listed template the seed does not ship. Upserted, so a test
 * calls it again right before each use: the seed's retiring step (agent/tests/template-adoption.test.ts runs it) takes
 * any Storelah row it does not ship off the gallery.
 */
import { sql } from "drizzle-orm";
import { db } from "@/lib/db/client";
import * as t from "@/lib/db/schema";
import type { TemplateSpec } from "@/lib/templates/spec";
import { STORELAH_AUTHOR } from "@/lib/templates/templates";

export async function storelahRow(slug: string, spec: TemplateSpec, o: { name?: string } = {}): Promise<string> {
  const values = {
    name: o.name ?? spec.app.name,
    description: spec.app.description,
    category: "other" as const,
    icon: spec.app.icon ?? null,
    iconColor: spec.app.iconColor ?? null,
    color: spec.app.color ?? null,
    spec,
    status: "published" as const,
    authorName: STORELAH_AUTHOR,
    publishedAt: new Date(),
  };
  await db
    .insert(t.templates)
    .values({ slug, tenantId: null, ...values })
    .onConflictDoUpdate({ target: t.templates.slug, set: values, setWhere: sql`${t.templates.tenantId} is null` });
  return slug;
}

/** Deletes the test rows `storelahRow` wrote. */
export async function dropStorelahRows(slugs: string[]): Promise<void> {
  for (const slug of slugs) await db.delete(t.templates).where(sql`${t.templates.slug} = ${slug} and ${t.templates.tenantId} is null`);
}
