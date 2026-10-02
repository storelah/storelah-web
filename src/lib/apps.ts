/**
 * Read-side queries for app structure (apps, collections, fields, components, captures).
 * Record reads live in records.ts. Every call runs inside a tenant-scoped transaction.
 */
import { and, asc, desc, eq, inArray, sql } from "drizzle-orm";
import { withTenant } from "@/lib/db/client";
import * as t from "@/lib/db/schema";
import { migrateConfig, type ComponentType, type TableConfig } from "@/lib/registry/components";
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

/** What a table component needs to fetch a page: its (migrated, validated) config and its collection. */
export async function getTableContext(tenantId: string, componentId: string): Promise<{ config: TableConfig; collection: CollectionWithFields } | null> {
  return withTenant(tenantId, async (tx) => {
    const [comp] = await tx.select().from(t.components).where(eq(t.components.id, componentId)).limit(1);
    if (!comp || comp.type !== "table") return null;
    const migrated = migrateConfig("table", comp.version, comp.config);
    if (!validateComponentConfig("table", migrated.version, migrated.config).ok) return null;
    const config = migrated.config as TableConfig;
    const [col] = await tx
      .select()
      .from(t.collections)
      .where(and(eq(t.collections.appId, comp.appId), eq(t.collections.key, config.collection)))
      .limit(1);
    if (!col) return null;
    const fields = await tx.select().from(t.fields).where(eq(t.fields.collectionId, col.id)).orderBy(asc(t.fields.position));
    return { config, collection: { ...col, fields } };
  });
}

export type CaptureLogRow = t.Capture & { appName: string | null; appSlug: string | null; collectionLabel: string | null };
export type CaptureLogPage = { rows: CaptureLogRow[]; nextCursor: string | null };

/**
 * One page of what the user has said or typed, newest first, with the app and table each
 * entry was filed under. `appId` narrows it to one app. Keyset on (created_at, id), so a
 * deep page costs the same as the first.
 */
export async function captureLog(tenantId: string, opts: { appId?: string; cursor?: string | null; limit?: number } = {}): Promise<CaptureLogPage> {
  const limit = Math.min(opts.limit ?? 50, 100);
  let after: { at: string; id: string } | null = null;
  if (opts.cursor) {
    try {
      const c = JSON.parse(Buffer.from(opts.cursor, "base64url").toString()) as { at?: unknown; id?: unknown };
      if (typeof c.at === "string" && typeof c.id === "string") after = { at: c.at, id: c.id };
    } catch {}
  }
  const rows = await withTenant(tenantId, (tx) =>
    tx
      .select({
        capture: t.captures,
        appName: t.apps.name,
        appSlug: t.apps.slug,
        collectionLabel: t.collections.label,
        at: sql<string>`${t.captures.createdAt}::text`, // full precision, for the cursor
      })
      .from(t.captures)
      .leftJoin(t.collections, eq(t.captures.collectionId, t.collections.id))
      .leftJoin(t.apps, eq(t.collections.appId, t.apps.id))
      .where(
        and(
          opts.appId ? eq(t.collections.appId, opts.appId) : undefined,
          after ? sql`(${t.captures.createdAt}, ${t.captures.id}) < (${after.at}::timestamptz, ${after.id}::uuid)` : undefined,
        ),
      )
      .orderBy(desc(t.captures.createdAt), desc(t.captures.id))
      .limit(limit + 1),
  );
  const page = rows.slice(0, limit);
  const last = page[page.length - 1];
  return {
    rows: page.map((r) => ({ ...r.capture, appName: r.appName, appSlug: r.appSlug, collectionLabel: r.collectionLabel })),
    nextCursor: rows.length > limit && last ? Buffer.from(JSON.stringify({ at: last.at, id: last.capture.id })).toString("base64url") : null,
  };
}

/** The S3 key of a capture's audio, if it has one and belongs to this tenant. */
export async function captureMediaKey(tenantId: string, captureId: string): Promise<string | null> {
  const [row] = await withTenant(tenantId, (tx) => tx.select({ mediaKey: t.captures.mediaKey }).from(t.captures).where(eq(t.captures.id, captureId)).limit(1));
  return row?.mediaKey ?? null;
}

/** Changes an app's colour and/or whether that colour's template tints the app's own pages. */
export async function updateAppAppearance(tenantId: string, slug: string, patch: { color?: t.AppColor | null; themed?: boolean }) {
  return withTenant(tenantId, (tx) => tx.update(t.apps).set(patch).where(eq(t.apps.slug, slug)).returning({ slug: t.apps.slug }));
}
