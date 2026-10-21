/**
 * The data of an app's components as JSON, for the Expo app: what the web Renderer (src/components/renderer/Renderer.tsx)
 * computes for each card, without drawing it. Same steps in the same order: the bundle's components (migrated and
 * validated; retired types already skipped), the page filters parsed from `?f=` and narrowed to each component's
 * collection, then its view's `load`, timed like a web card (timeCard). A card that cannot be drawn or loaded becomes
 * the Renderer's Problem text instead of data; a view without `load` (a form) gives null.
 *
 *  - overviewData: every Overview component (OVERVIEW_TYPES), loaded in parallel (GET /api/apps/[slug]/data);
 *  - componentData: one component of any type (GET /api/components/[id]/data);
 *  - componentUpcomingPage: an Upcoming card's open entries past its own few (GET /api/components/[id]/upcoming).
 */
import { and, eq } from "drizzle-orm";
import type { ResponseOf } from "@storelah/shared/api/contracts";
import { getAppBundle, getUpcomingContext, type AppBundle, type CollectionWithFields } from "@/lib/apps";
import { withTenant } from "@/lib/db/client";
import * as t from "@/lib/db/schema";
import { localToday } from "@/lib/format";
import { filtersFor, parsePageFilters, type PageFilter } from "@/lib/page-filters";
import { upcomingPage } from "@/lib/records";
import { collectionOf, isComponentType, latestVersion, OVERVIEW_TYPES, UPCOMING_DEFAULTS } from "@/lib/registry/components";
import { timeCard } from "@/lib/usage/card-timing";
import { viewFor } from "@/components/renderer/views";

export type OverviewData = ResponseOf<"appData">;
export type SingleComponentData = ResponseOf<"componentData">;
type Comp = AppBundle["components"][number];
type Result = OverviewData["components"][string];

/** Why a component cannot be drawn (the Renderer's Problem card, as plain text), or null when it can. */
export function componentProblem(comp: Comp, byKey: Map<string, CollectionWithFields>): string | null {
  if (!comp.valid) return `${comp.title} could not be rendered: ${comp.errors.join("; ")}`;
  if (!viewFor(comp.type) || !isComponentType(comp.type) || comp.version !== latestVersion(comp.type)) return `No renderer for ${comp.type}@${comp.version}`;
  const key = collectionOf(comp.config);
  if (!key || !byKey.has(key)) return `Unknown collection ${key}`;
  return null;
}

/** One component's data, or its Problem text. Never throws for a failed query: that is "could not be loaded". */
async function loadOne(tenantId: string, comp: Comp, byKey: Map<string, CollectionWithFields>, filters: PageFilter[], today: string): Promise<Result> {
  const problem = componentProblem(comp, byKey);
  if (problem) return { ok: false, error: problem };
  const view = viewFor(comp.type)!;
  if (!view.load) return { ok: true, data: null };
  const col = byKey.get(collectionOf(comp.config)!)!;
  const own = filtersFor(col.id, filters);
  try {
    const related = (key: string) => {
      const other = byKey.get(key);
      return other ? { col: other, filters: filtersFor(other.id, filters) } : undefined;
    };
    const data = await timeCard({ type: comp.type, componentId: comp.id, collectionId: col.id }, () =>
      view.load!({ tenantId, col, config: comp.config, filters: own, today, related }),
    );
    return { ok: true, data: data ?? null };
  } catch (e) {
    console.error(e);
    return { ok: false, error: `${comp.title} could not be loaded.` };
  }
}

const keyed = (bundle: AppBundle) => new Map(bundle.collections.map((c) => [c.key, c]));

/** Every Overview component's data by component id, with the day and the filters it was computed for; null when the app is not the tenant's. */
export async function overviewData(tenantId: string, slug: string, rawF: string[]): Promise<OverviewData | null> {
  const bundle = await getAppBundle(tenantId, slug);
  if (!bundle) return null;
  const filters = parsePageFilters(rawF, bundle.collections);
  const byKey = keyed(bundle);
  const today = localToday();
  const shown = bundle.components.filter((c) => (OVERVIEW_TYPES as string[]).includes(c.type));
  const results = await Promise.all(shown.map((c) => loadOne(tenantId, c, byKey, filters, today)));
  return { components: Object.fromEntries(shown.map((c, i) => [c.id, results[i]])), today, filters };
}

/** One component's data; 404 when it is not the tenant's (or a retired type), 400 with its Problem text when it cannot be drawn or loaded. */
export async function componentData(
  tenantId: string,
  id: string,
  rawF: string[],
): Promise<{ ok: true; body: SingleComponentData } | { ok: false; status: 400 | 404; error: string }> {
  const slug = await withTenant(tenantId, async (tx) => {
    const [row] = await tx
      .select({ slug: t.apps.slug })
      .from(t.components)
      .innerJoin(t.apps, eq(t.apps.id, t.components.appId))
      .where(and(eq(t.components.tenantId, tenantId), eq(t.components.id, id)))
      .limit(1);
    return row?.slug ?? null;
  });
  const bundle = slug === null ? null : await getAppBundle(tenantId, slug);
  const comp = bundle?.components.find((c) => c.id === id);
  if (!bundle || !comp) return { ok: false, status: 404, error: "Component not found" };
  const filters = parsePageFilters(rawF, bundle.collections);
  const today = localToday();
  const r = await loadOne(tenantId, comp, keyed(bundle), filters, today);
  if (!r.ok) return { ok: false, status: 400, error: r.error };
  return { ok: true, body: { type: comp.type, version: comp.version, data: r.data, today, filters } };
}

/**
 * A page of 50 of an Upcoming card's open entries in its own order (soonest due first), after the entry `after` (from
 * the start without one). Which entries count as open, and the window back, come from the stored config, never the
 * caller. null when the id is not one of the tenant's Upcoming components.
 */
export async function componentUpcomingPage(tenantId: string, componentId: string, after?: string | null): Promise<ResponseOf<"componentUpcoming"> | null> {
  const card = await getUpcomingContext(tenantId, componentId);
  if (!card) return null;
  const { config } = card;
  return upcomingPage(
    tenantId,
    card.collection,
    {
      dateField: config.dateField,
      titleField: config.titleField,
      statusField: config.statusField,
      doneValue: config.doneValue,
      overdueDays: config.overdueDays ?? UPCOMING_DEFAULTS.overdueDays,
    },
    after,
  );
}
