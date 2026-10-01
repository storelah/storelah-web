/** Read-side queries. Every call runs inside a tenant-scoped transaction. */
import { asc, desc, eq, inArray } from "drizzle-orm";
import { withTenant } from "@/lib/db/client";
import * as t from "@/lib/db/schema";
import { migrateConfig, type ComponentType } from "@/lib/registry/components";
import { validateComponentConfig } from "@/lib/registry/validate";

export type CollectionWithFields = t.Collection & { fields: t.Field[] };

export type AppBundle = {
  app: t.App;
  collections: CollectionWithFields[];
  components: (t.Component & { valid: boolean; errors: string[] })[];
};

export async function listApps(tenantId: string) {
  return withTenant(tenantId, (tx) => tx.select().from(t.apps).orderBy(desc(t.apps.createdAt)));
}

/** All collections (with fields) across the tenant's apps, for the capture pipeline's routing question. */
export async function listCollections(tenantId: string, appId?: string) {
  return withTenant(tenantId, async (tx) => {
    const apps = await tx.select().from(t.apps).where(appId ? eq(t.apps.id, appId) : undefined);
    if (apps.length === 0) return [];
    const cols = await tx
      .select()
      .from(t.collections)
      .where(inArray(t.collections.appId, apps.map((a) => a.id)))
      .orderBy(asc(t.collections.position));
    const fieldRows =
      cols.length === 0
        ? []
        : await tx
            .select()
            .from(t.fields)
            .where(inArray(t.fields.collectionId, cols.map((c) => c.id)))
            .orderBy(asc(t.fields.position));
    const appById = new Map(apps.map((a) => [a.id, a]));
    return cols.map((c) => ({
      ...c,
      app: appById.get(c.appId)!,
      fields: fieldRows.filter((f) => f.collectionId === c.id),
    }));
  });
}

export async function getAppBundle(tenantId: string, slug: string): Promise<AppBundle | null> {
  return withTenant(tenantId, async (tx) => {
    const [app] = await tx.select().from(t.apps).where(eq(t.apps.slug, slug)).limit(1);
    if (!app) return null;
    const cols = await tx.select().from(t.collections).where(eq(t.collections.appId, app.id)).orderBy(asc(t.collections.position));
    const fieldRows =
      cols.length === 0
        ? []
        : await tx.select().from(t.fields).where(inArray(t.fields.collectionId, cols.map((c) => c.id))).orderBy(asc(t.fields.position));
    const comps = await tx.select().from(t.components).where(eq(t.components.appId, app.id)).orderBy(asc(t.components.position));
    return {
      app,
      collections: cols.map((c) => ({ ...c, fields: fieldRows.filter((f) => f.collectionId === c.id) })),
      // Before render: bring old configs up to the latest schema version, then validate.
      components: comps.map((comp) => {
        try {
          const migrated = migrateConfig(comp.type as ComponentType, comp.version, comp.config);
          const v = validateComponentConfig(comp.type, migrated.version, migrated.config);
          return { ...comp, version: migrated.version, config: migrated.config, valid: v.ok, errors: v.ok ? [] : v.errors };
        } catch (e) {
          return { ...comp, valid: false, errors: [(e as Error).message] };
        }
      }),
    };
  });
}

export async function listRecords(tenantId: string, collectionIds: string[], limit = 500) {
  if (collectionIds.length === 0) return [];
  return withTenant(tenantId, (tx) =>
    tx.select().from(t.records).where(inArray(t.records.collectionId, collectionIds)).orderBy(desc(t.records.createdAt)).limit(limit),
  );
}

export async function listCaptures(tenantId: string, limit = 20) {
  return withTenant(tenantId, (tx) => tx.select().from(t.captures).orderBy(desc(t.captures.createdAt)).limit(limit));
}

export async function setAppColor(tenantId: string, slug: string, color: t.AppColor | null) {
  return withTenant(tenantId, (tx) => tx.update(t.apps).set({ color }).where(eq(t.apps.slug, slug)).returning({ slug: t.apps.slug }));
}
