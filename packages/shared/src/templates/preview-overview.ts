/**
 * A template's Overview as cards ready to draw, with no database: each Overview component of the spec in page order
 * (the app's arrangeOverview rules), the table it reads, and the data its type's view would load live, computed from
 * the spec's sample entries (sample.ts + preview-data.ts). The Expo app's template gallery and template page draw
 * these through the same native views as a real app; the web's TemplatePreview reaches the same functions through
 * each view's `preview`.
 *
 * Pure and deterministic: (spec, today) in, cards out. A card whose table is unknown or whose type has no preview
 * carries the reason instead of data, so one bad card never stops the rest.
 */
import type { CollectionDTO } from "../domain/dto";
import { arrangeOverview } from "../layout/bento";
import type { ComponentDataByType, ComponentDataResult } from "../records/component-data";
import { collectionOf, OVERVIEW_TYPES, type ComponentType } from "../registry/components";
import * as P from "./preview-data";
import { sampleRecords } from "./sample";
import type { TemplateComponent, TemplateSpec } from "./spec";

/** A component of the spec with the id a preview gives it (its position and type: stable for one spec). */
export type PreviewComponent = TemplateComponent & { id: string };

export type PreviewCard = {
  comp: PreviewComponent;
  /** The table the card reads, shaped as the API sends a collection; absent when its key names no table. */
  col?: CollectionDTO;
  result: ComponentDataResult;
};

/** Cards in a gallery thumb, and the types it leaves out (filter chips say little at a thumb's size). */
export const THUMB_CARDS = 6;
const THUMB_SKIPS = new Set<string>(["filter_chips"]);

/** What one component type's view loads live, computed over a preview table's sample entries. */
export function previewComponentData<K extends ComponentType>(
  type: K,
  table: P.PreviewTable,
  config: unknown,
  today: string,
): ComponentDataByType[K];
export function previewComponentData(
  type: ComponentType,
  table: P.PreviewTable,
  config: unknown,
  today: string,
): unknown {
  const cfg = config as never;
  switch (type) {
    case "form":
      return null;
    case "table":
      return P.previewTable(table, cfg);
    case "chart":
      return P.previewChart(table, cfg, today);
    case "summary_card":
      return P.previewSummary(table, cfg, today);
    case "calendar":
      return P.previewCalendar(table, cfg, today);
    case "funnel":
      return P.previewFunnel(table, cfg, today);
    case "heatmap":
      return P.previewHeatmap(table, cfg, today);
    case "burndown":
      return P.previewBurndown(table, cfg, today);
    case "goal":
      return P.previewGoal(table, cfg, today);
    case "streak":
      return P.previewStreak(table, cfg, today);
    case "leaderboard":
      return P.previewLeaderboard(table, cfg, today);
    case "upcoming":
      return P.previewUpcoming(table, cfg, today);
    case "kanban":
      return P.previewKanban(table, cfg);
    case "filter_chips":
      return P.previewFilterChips(table, cfg);
    case "custom":
      return P.previewCustom(
        table,
        (config as { queries?: Parameters<typeof P.previewCustom>[1] }).queries ?? [],
        today,
      );
    default: {
      // A new component type fails here at compile time, and loudly at run time, until it has a preview.
      const never: never = type;
      throw new Error(`no preview for ${String(never)}`);
    }
  }
}

const isOverviewType = (type: string): type is ComponentType => (OVERVIEW_TYPES as string[]).includes(type);

/** A preview table's collection as the wire carries it (an ISO timestamp, not a Date). */
const wireCollection = (t: P.PreviewTable): CollectionDTO => ({ ...t.col, createdAt: t.col.createdAt.toISOString() });

/**
 * The Overview an app made from `spec` opens on, drawn from sample entries: forms and tables left out (they live in
 * My data), filter chips placed above their cards. With `thumb`, only the top of the page: the first THUMB_CARDS
 * cards, without filter chips.
 */
export function previewOverview(
  spec: TemplateSpec,
  today: string,
  { thumb = false }: { thumb?: boolean } = {},
): PreviewCard[] {
  const tables = P.previewTables(spec, sampleRecords(spec, today), today);
  const overview = spec.components
    .map((c, i): PreviewComponent => ({ ...c, id: `${i}-${c.type}` }))
    .filter((c) => isOverviewType(c.type));
  const { shown } = arrangeOverview(overview);
  const comps = thumb ? shown.filter((c) => !THUMB_SKIPS.has(c.type)).slice(0, THUMB_CARDS) : shown;
  return comps.map((comp): PreviewCard => {
    const key = collectionOf(comp.config);
    const table = key ? tables.get(key) : undefined;
    if (!table) return { comp, result: { ok: false, error: `Unknown table in ${comp.title}` } };
    const col = wireCollection(table);
    try {
      return { comp, col, result: { ok: true, data: previewComponentData(comp.type, table, comp.config, today) } };
    } catch {
      return { comp, col, result: { ok: false, error: `${comp.title} could not be previewed.` } };
    }
  });
}
