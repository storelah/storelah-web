/**
 * Read-side queries for app structure (apps, collections, fields, components, captures).
 * Record reads live in records.ts. Every call runs inside a tenant-scoped transaction (RLS is the boundary), and
 * every query also names its tenant (`eq(table.tenantId, tenantId)`) so a policy mistake alone cannot leak a row.
 */
import { and, asc, desc, eq, inArray, isNull, ne, or, sql, type AnyColumn, type SQL } from "drizzle-orm";
import { db, withTenant } from "@/lib/db/client";
import { serverToday } from "@/lib/money/clock";
import * as t from "@/lib/db/schema";
import { isComponentType, migrateConfig, type TableConfig, type UpcomingConfig } from "@/lib/registry/components";
import { lintCustom, type CustomConfig } from "@/lib/registry/custom";
import { validateComponentConfig } from "@/lib/registry/validate";
import { cachedSchema, invalidateTenantSchema } from "@/lib/ingest/schema-cache";
import { countRecords, tableCount, tablePage, todayEntries, type DataOrder, type DayRange, type TableRow } from "@/lib/records";
import { MAX_PAGE_SIZE } from "@/lib/records-shape";
import type { CommandFacts } from "@storelah/shared/money/commands";
import { MAX_SEARCH, type ColumnSort, type DataPeriod, type DataQuery } from "@/lib/data-query";
import { resolvePeriod } from "@storelah/shared/records/period-preset";
import type { TableData } from "@storelah/shared/templates/spec";
import { captureConfig } from "@/lib/ingest/config";
import type { PendingEntry } from "@storelah/shared/domain/dto";
import type { ResponseOf } from "@storelah/shared/api/contracts";
import { APP_VIEWS } from "@storelah/shared/app/views";
import { fullTableConfig } from "@storelah/shared/render/table";
import { matchTableRows, tableDataOf, tableModel } from "@storelah/shared/templates/data-view";
import { isLayoutFixed, LAYOUT_FIXED_REASON } from "@storelah/shared/templates/spec";
import { captureRowEntries } from "@storelah/shared/location";
import { isTimestampText, isUuid } from "@/lib/route-checks";
import { activeTheme, resolveThemeTokens } from "@storelah/shared/theme/palettes";
import { deleteObjects } from "@/lib/storage/s3";


/** `recordCount` is optional so hand-made collections (docs demos, template previews) need not invent one. */
export type CollectionWithFields = Omit<t.Collection, "recordCount"> & { recordCount?: number; fields: t.Field[] };

export type AppBundle = {
  app: t.App;
  collections: CollectionWithFields[];
  components: (t.Component & { valid: boolean; errors: string[] })[];
};

export async function listApps(tenantId: string) {
  return withTenant(tenantId, (tx) => tx.select().from(t.apps).where(eq(t.apps.tenantId, tenantId)).orderBy(desc(t.apps.createdAt)));
}

/**
 * `listCollections(tenantId)` for the capture pipeline, from a short per-tenant cache (src/lib/ingest/schema-cache.ts)
 * that the write paths of apps, tables and fields invalidate. Always the whole tenant: an entry recorded inside an app
 * can still belong to another one (src/lib/ingest/plan.ts captureScopes).
 */
export async function listCollectionsCached(tenantId: string): Promise<{ collections: Awaited<ReturnType<typeof listCollections>>; hit: boolean }> {
  const { value, hit } = await cachedSchema(tenantId, captureConfig().schemaCacheMs, () => listCollections(tenantId));
  return { collections: value, hit };
}

/** All collections (with fields) across the tenant's apps, for the capture pipeline's routing question. */
export async function listCollections(tenantId: string, appId?: string) {
  return withTenant(tenantId, async (tx) => {
    const apps = await tx.select().from(t.apps).where(and(eq(t.apps.tenantId, tenantId), appId ? eq(t.apps.id, appId) : undefined));
    if (apps.length === 0) return [];
    const cols = await tx
      .select()
      .from(t.collections)
      .where(and(eq(t.collections.tenantId, tenantId), inArray(t.collections.appId, apps.map((a) => a.id))))
      .orderBy(asc(t.collections.position));
    const fieldRows =
      cols.length === 0
        ? []
        : await tx
            .select()
            .from(t.fields)
            .where(and(eq(t.fields.tenantId, tenantId), inArray(t.fields.collectionId, cols.map((c) => c.id))))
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
    const [app] = await tx.select().from(t.apps).where(and(eq(t.apps.tenantId, tenantId), eq(t.apps.slug, slug))).limit(1);
    if (!app) return null;
    const cols = await tx.select().from(t.collections).where(and(eq(t.collections.tenantId, tenantId), eq(t.collections.appId, app.id))).orderBy(asc(t.collections.position));
    const fieldRows =
      cols.length === 0
        ? []
        : await tx.select().from(t.fields).where(and(eq(t.fields.tenantId, tenantId), inArray(t.fields.collectionId, cols.map((c) => c.id)))).orderBy(asc(t.fields.position));
    const comps = await tx.select().from(t.components).where(and(eq(t.components.tenantId, tenantId), eq(t.components.appId, app.id))).orderBy(asc(t.components.position));
    return {
      app,
      collections: cols.map((c) => ({ ...c, fields: fieldRows.filter((f) => f.collectionId === c.id) })),
      // Before render: bring old configs up to the latest schema version, then validate.
      // Rows of a type no longer in the registry (the retired "code" view) are skipped on read rather than shown as
      // broken; the rows themselves are left alone.
      components: comps.flatMap((comp) => {
        const type = comp.type;
        if (!isComponentType(type)) return [];
        try {
          const migrated = migrateConfig(type, comp.version, comp.config);
          const v = validateComponentConfig(type, migrated.version, migrated.config);
          return [{ ...comp, version: migrated.version, config: migrated.config, valid: v.ok, errors: v.ok ? [] : v.errors }];
        } catch (e) {
          return [{ ...comp, valid: false, errors: [(e as Error).message] }];
        }
      }),
    };
  });
}

type ConfigOf = { table: TableConfig; upcoming: UpcomingConfig };

/**
 * A component of `type` with its (migrated, validated) config and its collection, or null when it is not this
 * tenant's, not of that type, or its config no longer validates.
 */
async function getComponentContext<K extends keyof ConfigOf>(tenantId: string, componentId: string, type: K): Promise<{ config: ConfigOf[K]; collection: CollectionWithFields } | null> {
  if (!isUuid(componentId)) return null;
  return withTenant(tenantId, async (tx) => {
    const [comp] = await tx.select().from(t.components).where(and(eq(t.components.tenantId, tenantId), eq(t.components.id, componentId))).limit(1);
    if (!comp || comp.type !== type) return null;
    const migrated = migrateConfig(type, comp.version, comp.config);
    if (!validateComponentConfig(type, migrated.version, migrated.config).ok) return null;
    const config = migrated.config as ConfigOf[K];
    const [col] = await tx
      .select()
      .from(t.collections)
      .where(and(eq(t.collections.tenantId, tenantId), eq(t.collections.appId, comp.appId), eq(t.collections.key, config.collection)))
      .limit(1);
    if (!col) return null;
    const fields = await tx.select().from(t.fields).where(and(eq(t.fields.tenantId, tenantId), eq(t.fields.collectionId, col.id))).orderBy(asc(t.fields.position));
    return { config, collection: { ...col, fields } };
  });
}

/** What a table component needs to fetch a page: its (migrated, validated) config and its collection. */
export function getTableContext(tenantId: string, componentId: string): Promise<{ config: TableConfig; collection: CollectionWithFields } | null> {
  return getComponentContext(tenantId, componentId, "table");
}

/** What an Upcoming card needs to page through its entries: its (migrated, validated) config and its collection. */
export function getUpcomingContext(tenantId: string, componentId: string): Promise<{ config: UpcomingConfig; collection: CollectionWithFields } | null> {
  return getComponentContext(tenantId, componentId, "upcoming");
}

export type CaptureLogRow = t.Capture & {
  appName: string | null;
  appSlug: string | null;
  /** The app's home-screen icon, so a log row can show where the entry went (appIconOf turns null into a derived one). */
  appIcon: string | null;
  appIconColor: string | null;
  collectionLabel: string | null;
};
export type CaptureLogPage = { rows: CaptureLogRow[]; nextCursor: string | null };

/**
 * One page of what the user has said or typed, newest first, with the app and table each
 * entry was filed under. `appId` narrows it to one app. Keyset on (created_at, id), so a
 * deep page costs the same as the first.
 */
export async function captureLog(tenantId: string, opts: { appId?: string; cursor?: string | null; limit?: number } = {}): Promise<CaptureLogPage> {
  const limit = Math.min(opts.limit ?? 50, 100);
  const { rows, ats } = await captureLogRows(tenantId, { appId: opts.appId, after: decodeLogCursor(opts.cursor), limit: limit + 1 });
  const page = rows.slice(0, limit);
  const last = page.length ? { at: ats[page.length - 1], id: page[page.length - 1].id } : null;
  return { rows: page, nextCursor: rows.length > limit && last ? encodeLogCursor(last) : null };
}

/**
 * A time as fixed-width UTC text to the microsecond ("2026-11-25T01:02:03.000004Z"): what a cursor carries, and what
 * orders two logs' rows the same way Postgres does when they are merged.
 */
export const utcText = (at: SQL | AnyColumn) => sql<string>`to_char(${at} at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"')`;

/** Where a page of a log ends: the last row's time, at full precision, and its id. */
export type LogCursor = { at: string; id: string };

export const encodeLogCursor = (c: LogCursor): string => Buffer.from(JSON.stringify(c)).toString("base64url");

/** The cursor, or null when there is none or it doesn't decode: checked, not just typed, so a tampered one starts from the top. */
export function decodeLogCursor(cursor: string | null | undefined): LogCursor | null {
  if (!cursor) return null;
  try {
    const c = JSON.parse(Buffer.from(cursor, "base64url").toString()) as { at?: unknown; id?: unknown };
    if (isTimestampText(c.at) && isUuid(c.id)) return { at: c.at, id: c.id };
  } catch {}
  return null;
}

/**
 * Up to `limit` captures after `after`, newest first, each with its `created_at` at full precision in `ats`: what a page
 * of the log reads, and what GET /api/notifications merges with the money engine's lines.
 */
export async function captureLogRows(tenantId: string, opts: { appId?: string; after: LogCursor | null; limit: number }): Promise<{ rows: CaptureLogRow[]; ats: string[] }> {
  const { after, limit } = opts;
  const rows = await withTenant(tenantId, (tx) =>
    tx
      .select({
        capture: t.captures,
        appName: t.apps.name,
        appSlug: t.apps.slug,
        appIcon: t.apps.icon,
        appIconColor: t.apps.iconColor,
        collectionLabel: t.collections.label,
        at: utcText(t.captures.createdAt), // full precision, for the cursor
      })
      .from(t.captures)
      .leftJoin(t.collections, and(eq(t.captures.collectionId, t.collections.id), eq(t.collections.tenantId, tenantId)))
      .leftJoin(t.apps, and(eq(t.collections.appId, t.apps.id), eq(t.apps.tenantId, tenantId)))
      .where(
        and(
          eq(t.captures.tenantId, tenantId),
          opts.appId ? eq(t.collections.appId, opts.appId) : undefined,
          after ? sql`(${t.captures.createdAt}, ${t.captures.id}) < (${after.at}::timestamptz, ${after.id}::uuid)` : undefined,
        ),
      )
      .orderBy(desc(t.captures.createdAt), desc(t.captures.id))
      .limit(limit),
  );
  return {
    rows: rows.map((r) => ({ ...r.capture, entries: captureRowEntries(r.capture.entries), appName: r.appName, appSlug: r.appSlug, appIcon: r.appIcon, appIconColor: r.appIconColor, collectionLabel: r.collectionLabel })),
    ats: rows.map((r) => r.at),
  };
}

/**
 * How many of the tenant's captures are Unsaved and waiting on the person (needs_confirmation, for any reason: which
 * app, details it could not read, amounts to check). The Expo app's bar shows a red dot on Notifications while this is
 * above zero; GET /api/captures sends it with the log's first page. One count over the tenant's own captures.
 */
export async function unsavedCount(tenantId: string): Promise<number> {
  const [row] = await withTenant(tenantId, (tx) =>
    tx
      .select({ n: sql<number>`count(*)::int` })
      .from(t.captures)
      .where(and(eq(t.captures.tenantId, tenantId), eq(t.captures.status, "needs_confirmation"))),
  );
  return row?.n ?? 0;
}

/** An entry routed to a table and still being filled in: one definition, in the shared package. */
export type { PendingEntry };

/**
 * The entries on their way into a table, newest first: captures the job has routed there (collection_id written at
 * "routed") and is still filling in. The table shows each as a muted "Saving…" row until it is saved, so an app
 * the card just flew into does not look empty.
 */
export async function pendingEntries(tenantId: string, collectionId: string): Promise<PendingEntry[]> {
  return withTenant(tenantId, (tx) =>
    tx
      .select({ captureId: t.captures.id, transcript: t.captures.transcript })
      .from(t.captures)
      .where(and(eq(t.captures.tenantId, tenantId), eq(t.captures.collectionId, collectionId), eq(t.captures.status, "processing"), inArray(t.captures.stage, ["routed", "extracting", "saving"])))
      .orderBy(desc(t.captures.createdAt))
      .limit(5),
  );
}

/** The S3 key of a capture's audio, if it has one and belongs to this tenant. */
export async function captureMediaKey(tenantId: string, captureId: string): Promise<string | null> {
  const [row] = await withTenant(tenantId, (tx) => tx.select({ mediaKey: t.captures.mediaKey }).from(t.captures).where(and(eq(t.captures.tenantId, tenantId), eq(t.captures.id, captureId))).limit(1));
  return row?.mediaKey ?? null;
}

/** Changes an app's colour and/or whether that colour's template tints the app's own pages. */
// The "My data" table config is built from the fields alone, so it lives in the shared package.
export { fullTableConfig };

/** A collection with its fields, by id, for the "My data" rows endpoint. */
export async function getCollectionContext(tenantId: string, collectionId: string): Promise<CollectionWithFields | null> {
  if (!isUuid(collectionId)) return null;
  return withTenant(tenantId, async (tx) => {
    const [col] = await tx.select().from(t.collections).where(and(eq(t.collections.tenantId, tenantId), eq(t.collections.id, collectionId))).limit(1);
    if (!col) return null;
    const fieldRows = await tx.select().from(t.fields).where(and(eq(t.fields.tenantId, tenantId), eq(t.fields.collectionId, col.id))).orderBy(asc(t.fields.position));
    return { ...col, fields: fieldRows };
  });
}

/** What narrows and orders a Data table besides its search (src/lib/data-query.ts), already checked against its fields. */
export type DataNarrowing = Pick<DataQuery, "filters" | "period" | "sort">;

/**
 * A column's order as a Data order: its field, and for a When column (To-do's) the time after the day, in the same
 * direction. The entry number breaks ties (dataOrderSql), so pages never overlap.
 */
export function columnOrder(data: TableData | undefined, sort: ColumnSort): DataOrder {
  const when = data?.columns.find((c) => "when" in c && c.when.date === sort.field);
  const time = when && "when" in when ? when.when.time : undefined;
  return time ? [{ by: sort.field, dir: sort.dir }, { by: time, dir: sort.dir }] : [{ by: sort.field, dir: sort.dir }];
}

/** A Data period's days, today's in the app time zone; null for all. */
function periodDays(period: DataPeriod | null): DayRange | null {
  if (!period) return null;
  const resolved = resolvePeriod(period);
  return "range" in resolved ? resolved.range : null;
}

/**
 * What a Data table's pages read with: its config and order, the search in the words Data shows, the filters and the
 * period on its own date. One place, so the web page's first page and the rows route's next pages agree on the cursor.
 */
function dataPageArgs(appConfig: unknown, col: CollectionWithFields, q: string | null, order: "added" | undefined, narrow: DataNarrowing | undefined) {
  const data = tableDataOf(appConfig)[col.key];
  const words = q?.trim().slice(0, MAX_SEARCH);
  const search = words ? { q: words, columns: data?.columns } : undefined;
  const base = order ? { ...fullTableConfig(col), order } : myDataConfig(appConfig, col);
  // A column's order replaces the table's own; Recently added keeps its own.
  const cfg = !order && narrow?.sort ? { ...base, order: columnOrder(data, narrow.sort) } : base;
  const range = col.dateFieldKey ? periodDays(narrow?.period ?? null) : null;
  return { cfg, search, filters: narrow?.filters, range };
}

/**
 * A page of GET /api/collections/[id]/rows: in the table's `data.sort` when its app keeps one, else as "My data" is, and
 * narrowed by `q` in the words Data shows, with "Added by" when the table has that column. `order: "added"` reads the
 * newest added first instead, a page at a time: To-do's Recently added reads each list's first. `narrow` (the web's
 * Data page) adds filters, a period and a column's order; a narrowed first page says how many match (`matched`), as a
 * search's does.
 */
export async function tableRowsPage(tenantId: string, col: CollectionWithFields, cursor: string | null, q: string | null, order?: "added", narrow?: DataNarrowing) {
  const [app] = await withTenant(tenantId, (tx) =>
    tx.select({ config: t.apps.config }).from(t.apps).where(and(eq(t.apps.tenantId, tenantId), eq(t.apps.id, col.appId))).limit(1),
  );
  const { cfg, search, filters, range } = dataPageArgs(app?.config, col, q, order, narrow);
  const page = await tablePage(tenantId, col, cfg, cursor, filters, search, range);
  if (cursor || page.matched !== undefined || (!filters?.length && !range)) return page;
  return { ...page, matched: await tableCount(tenantId, col, { filters, search, range }) };
}

/**
 * The most rows a search on a locked table with computed columns reads: past it, later rows are never matched. A known
 * limit, and fine for the engine's tables (Commitments, Plan), which hold tens.
 */
const MAX_COMPUTED_SEARCH = 1000;

/**
 * The web's Data page for one table (src/app/(app)/apps/[slug]/page.tsx): its first page under `query` and how many rows
 * it shows under the same narrowing (the count pill). Newest added first until a column is picked (the rows route's
 * `order=added`, which its Load more asks for too, so the cursor goes on in the same order); the phone's Data keeps its
 * table's own order.
 *
 * A table with computed columns (a locked table's On, Until, From) shows words the database doesn't hold, so its search
 * can't be SQL: under a search it is read whole, with its filters, period and order, and matched in the words each row
 * shows (tableModel over the engine's `facts`, matchTableRows), as the phone's Data matches it. All of it is one page.
 */
export async function dataTablePage(tenantId: string, appConfig: unknown, col: CollectionWithFields, query: DataQuery, facts: CommandFacts | null = null) {
  const order = query.sort ? undefined : "added";
  const data = tableDataOf(appConfig)[col.key];
  if (query.q && data?.columns.some((c) => "computed" in c)) {
    const { cfg, filters, range } = dataPageArgs(appConfig, col, null, order, query);
    const rows: TableRow[] = [];
    for (let cursor: string | null = null; rows.length < MAX_COMPUTED_SEARCH; ) {
      const page = await tablePage(tenantId, col, { ...cfg, limit: MAX_PAGE_SIZE }, cursor, filters, undefined, range);
      rows.push(...page.rows);
      cursor = page.nextCursor;
      if (!cursor) break;
    }
    const hits = new Set(matchTableRows(tableModel(col.fields, { ...data, sort: [] }, rows, facts).rows, query.q).map((r) => r.id));
    const matched = rows.filter((r) => hits.has(r.id));
    return { page: { rows: matched, nextCursor: null }, total: matched.length };
  }
  const { cfg, search, filters, range } = dataPageArgs(appConfig, col, query.q, order, query);
  // A search's first page counts its matches itself.
  const [page, count] = await Promise.all([tablePage(tenantId, col, cfg, null, filters, search, range), search ? null : tableCount(tenantId, col, { filters, range })]);
  return { page, total: page.matched ?? count ?? 0 };
}

/**
 * A table's "My data" config, in its `data.sort`, every key, when its app keeps one: the web's first page and every
 * page after it (tableRowsPage) read in this one order, so a cursor from one is the other's, and the phone, which sorts
 * what it has loaded by the same keys (templates/data-view.ts tableModel), never sees a later page land among them.
 */
export function myDataConfig(appConfig: unknown, col: CollectionWithFields): TableConfig & { order?: DataOrder } {
  const config = fullTableConfig(col);
  const order = tableDataOf(appConfig)[col.key]?.sort;
  return order ? { ...config, order } : config;
}

/**
 * GET /api/collections/[id]/summary: how many entries the table shows, the ones still on their way in, and today's
 * entries with the day's total (todayEntries), or null when the table is not this tenant's.
 */
export async function collectionSummary(tenantId: string, collectionId: string): Promise<ResponseOf<"collectionSummary"> | null> {
  const col = await getCollectionContext(tenantId, collectionId);
  if (!col) return null;
  const [total, pending, today] = await Promise.all([countRecords(tenantId, col.id), pendingEntries(tenantId, col.id), todayEntries(tenantId, col)]);
  return { total, pending, today };
}

export type AppDeleteDeps = { deleteObjects: (keys: string[]) => Promise<number> };

/**
 * Deletes an app with everything under it: collections, fields, records and components through the FK cascades, and
 * its recordings (captures) with their audio in the bucket, which no FK reaches (captures.collection_id is ON DELETE
 * SET NULL and captures.app_id has none), so they would stay behind as "Unsaved" entries that claim to be saved.
 * A recording is the app's when it was sent from inside the app (app_id) and not filed into another app's table, or
 * filed into one of its tables; a held one (needs_confirmation) that was only suggested a table here is kept, since it
 * can still be put in another app.
 * The audio goes first: a bucket failure throws and keeps the app, rather than leaving rows whose audio is gone.
 */
export async function deleteApp(tenantId: string, slug: string, deps: AppDeleteDeps = { deleteObjects }): Promise<boolean> {
  // The app's tables as a subquery (plain SQL, so it runs inside whichever tenant transaction uses it).
  const appTables = (appId: string) => db.select({ id: t.collections.id }).from(t.collections).where(and(eq(t.collections.tenantId, tenantId), eq(t.collections.appId, appId)));
  // captures.app_id is where the entry was recorded and is never rewritten, so one recorded here but filed into another
  // app's table (widening, or "Another app…") belongs to that app and stays.
  const appCaptures = (appId: string) =>
    and(
      eq(t.captures.tenantId, tenantId),
      or(
        and(eq(t.captures.appId, appId), or(isNull(t.captures.collectionId), inArray(t.captures.collectionId, appTables(appId)))),
        and(inArray(t.captures.collectionId, appTables(appId)), ne(t.captures.status, "needs_confirmation")),
      ),
    );
  const found = await withTenant(tenantId, async (tx) => {
    const [app] = await tx.select({ id: t.apps.id }).from(t.apps).where(and(eq(t.apps.tenantId, tenantId), eq(t.apps.slug, slug))).limit(1);
    if (!app) return null;
    const media = await tx.select({ key: t.captures.mediaKey }).from(t.captures).where(appCaptures(app.id));
    return { appId: app.id, keys: media.flatMap((m) => (m.key?.startsWith(`${tenantId}/`) ? [m.key] : [])) };
  });
  if (!found) return false;
  await deps.deleteObjects(found.keys);
  const rows = await withTenant(tenantId, async (tx) => {
    await tx.delete(t.captures).where(appCaptures(found.appId));
    return tx.delete(t.apps).where(and(eq(t.apps.tenantId, tenantId), eq(t.apps.id, found.appId))).returning({ id: t.apps.id });
  });
  invalidateTenantSchema(tenantId);
  return rows.length > 0;
}

export async function updateAppAppearance(
  tenantId: string,
  slug: string,
  patch: { color?: t.AppColor | null; themed?: boolean; name?: string; icon?: string; iconColor?: string },
) {
  // The app's name is part of the speech-to-text vocabulary and of the routing question.
  return withTenant(tenantId, (tx) => tx.update(t.apps).set(patch).where(and(eq(t.apps.tenantId, tenantId), eq(t.apps.slug, slug))).returning({ slug: t.apps.slug })).finally(() =>
    invalidateTenantSchema(tenantId),
  );
}

/**
 * Saves a designed view (a "custom" component) at the end of the app's page. The config is checked
 * again here (schema and references), whoever sent it. Returns errors instead of saving a broken view.
 */
export async function saveView(tenantId: string, slug: string, title: string, config: unknown): Promise<{ ok: true; id: string } | { ok: false; errors: string[] }> {
  const valid = validateComponentConfig("custom", 1, config);
  if (!valid.ok) return valid;
  const cfg = valid.value as CustomConfig;
  return withTenant(tenantId, async (tx) => {
    const [app] = await tx.select({ id: t.apps.id, config: t.apps.config }).from(t.apps).where(and(eq(t.apps.tenantId, tenantId), eq(t.apps.slug, slug))).limit(1);
    if (!app) return { ok: false as const, errors: ["App not found"] };
    if (isLayoutFixed(app.config)) return { ok: false as const, errors: [LAYOUT_FIXED_REASON] };
    const [col] = await tx
      .select()
      .from(t.collections)
      .where(and(eq(t.collections.tenantId, tenantId), eq(t.collections.appId, app.id), eq(t.collections.key, cfg.collection)))
      .limit(1);
    if (!col) return { ok: false as const, errors: [`Unknown collection ${cfg.collection}`] };
    const fieldRows = await tx.select().from(t.fields).where(and(eq(t.fields.tenantId, tenantId), eq(t.fields.collectionId, col.id)));
    const errors = lintCustom(cfg, fieldRows);
    if (errors.length) return { ok: false as const, errors };
    const [{ next }] = await tx
      .select({ next: sql<number>`coalesce(max(${t.components.position}), -1) + 1` })
      .from(t.components)
      .where(and(eq(t.components.tenantId, tenantId), eq(t.components.appId, app.id)));
    const [row] = await tx
      .insert(t.components)
      .values({ tenantId, appId: app.id, type: "custom", version: 1, title: title.trim().slice(0, 60) || "My view", config: cfg, position: next })
      .returning({ id: t.components.id });
    return { ok: true as const, id: row.id };
  });
}

/**
 * Removes one component from its app's page: any type, from the hold or right-click menu on a component. Only the
 * component goes; its table, fields and entries are untouched, so a removed form or chart loses no data. "fixed" when
 * the app's layout is its template's (layout.fixed), and nothing is removed.
 */
export async function removeComponent(tenantId: string, componentId: string): Promise<boolean | "fixed"> {
  if (!isUuid(componentId)) return false;
  return withTenant(tenantId, async (tx) => {
    const [app] = await tx
      .select({ config: t.apps.config })
      .from(t.components)
      .innerJoin(t.apps, eq(t.apps.id, t.components.appId))
      .where(and(eq(t.components.tenantId, tenantId), eq(t.components.id, componentId)))
      .limit(1);
    if (!app) return false;
    if (isLayoutFixed(app.config)) return "fixed" as const;
    const rows = await tx.delete(t.components).where(and(eq(t.components.tenantId, tenantId), eq(t.components.id, componentId))).returning({ id: t.components.id });
    return rows.length > 0;
  });
}

/**
 * Saves the order the person dragged an app's components into: `ids` in their new order get positions 0, 1, 2…
 * Ids of another app are ignored. Components of other views are not listed and keep their positions; each view
 * shows only its own types, so the interleaving never shows. "fixed" when the app's layout is its template's.
 */
export async function reorderComponents(tenantId: string, slug: string, ids: string[]): Promise<boolean | "fixed"> {
  return withTenant(tenantId, async (tx) => {
    const [app] = await tx.select({ id: t.apps.id, config: t.apps.config }).from(t.apps).where(and(eq(t.apps.tenantId, tenantId), eq(t.apps.slug, slug)));
    if (!app) return false;
    if (isLayoutFixed(app.config)) return "fixed" as const;
    for (const [position, id] of ids.entries()) {
      await tx.update(t.components).set({ position }).where(and(eq(t.components.tenantId, tenantId), eq(t.components.id, id), eq(t.components.appId, app.id)));
    }
    return true;
  });
}

// ---- wire shapes for the JSON routes (GET /api/apps, /api/apps/[slug], /api/apps/[slug]/spec) -------------------------
// Mapped field by field so a new column never leaks to a client by accident: no tenantId, no prompt, dates as ISO
// strings (always through Date: a Postgres text timestamp does not match ISO_PATTERN).

type AppsBody = ResponseOf<"apps">;
type AppBody = ResponseOf<"app">;
type WireApp = AppBody["app"];
type WireCollection = AppBody["collections"][number];
type WireField = WireCollection["fields"][number];
type WireComponent = AppBody["components"][number];

const iso = (d: Date | string) => new Date(d).toISOString();

function wireApp(a: t.App): WireApp {
  return {
    id: a.id,
    slug: a.slug,
    name: a.name,
    description: a.description,
    color: a.color,
    themed: a.themed,
    icon: a.icon,
    iconColor: a.iconColor,
    templateSlug: a.templateSlug,
    templateRevision: a.templateRevision,
    config: a.config,
    createdAt: iso(a.createdAt),
  };
}

function wireField(f: t.Field): WireField {
  return { id: f.id, key: f.key, label: f.label, type: f.type, options: f.options, required: f.required, description: f.description, position: f.position };
}

function wireCollection(c: CollectionWithFields): WireCollection {
  return {
    id: c.id,
    appId: c.appId,
    key: c.key,
    label: c.label,
    description: c.description,
    dateFieldKey: c.dateFieldKey,
    position: c.position,
    ...(c.recordCount === undefined ? {} : { recordCount: c.recordCount }),
    writePolicy: c.writePolicy,
    schemaLocked: c.schemaLocked,
    signedFieldKey: c.signedFieldKey,
    createdAt: iso(c.createdAt),
    fields: c.fields.map(wireField),
  };
}

function wireComponent(c: AppBundle["components"][number]): WireComponent {
  return { id: c.id, type: c.type, version: c.version, title: c.title, config: c.config, position: c.position, valid: c.valid, errors: c.errors };
}

/** GET /api/apps: the tenant's apps, newest first, each with its tables and their columns. Read fresh (not the capture cache). */
export async function appsResponse(tenantId: string): Promise<AppsBody> {
  const [apps, cols] = await Promise.all([listApps(tenantId), listCollections(tenantId)]);
  const byApp = new Map<string, WireCollection[]>();
  for (const c of cols) {
    const list = byApp.get(c.appId) ?? [];
    list.push(wireCollection(c));
    byApp.set(c.appId, list);
  }
  return { apps: apps.map((a) => ({ ...wireApp(a), collections: byApp.get(a.id) ?? [] })) };
}

/**
 * GET /api/apps/[slug]: what the app page draws from: the app, its tables and components (migrated and validated), the
 * palette as resolved tokens (the same values the web's `themeVars` emits), the page's views and today's local day.
 * Null when the app is not the tenant's.
 */
export async function appBundleResponse(tenantId: string, slug: string): Promise<AppBody | null> {
  const bundle = await getAppBundle(tenantId, slug);
  if (!bundle) return null;
  const { app } = bundle;
  const theme = activeTheme(app);
  return {
    app: wireApp(app),
    collections: bundle.collections.map(wireCollection),
    components: bundle.components.map(wireComponent),
    theme: { name: theme ? app.color : null, chart: theme?.chart ?? [], tokens: resolveThemeTokens(theme) },
    views: [...APP_VIEWS],
    today: serverToday(),
  };
}
