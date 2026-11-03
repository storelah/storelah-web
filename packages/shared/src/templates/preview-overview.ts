/**
 * A template's Overview as cards ready to draw, with no database: each Overview component of the spec in page order
 * (the app's arrangeOverview rules), the table it reads, and the data its type's view would load live, computed from
 * the spec's sample entries (sample.ts + preview-data.ts). The one preview pipeline: the web's TemplatePreview and the
 * Expo app's template gallery and page both draw these cards, each through its own views.
 *
 * Deterministic: (spec, today) in, cards out. A card whose table is unknown or whose data could not be computed
 * carries the reason instead of data, so one bad card never stops the rest.
 */
import type { CollectionDTO } from "../domain/dto";
import { arrangeOverview } from "../layout/bento";
import type { ComponentDataByType, ComponentDataResult } from "../records/component-data";
import { collectionOf, OVERVIEW_TYPES, type ComponentType, type HeatmapConfig } from "../registry/components";
import type { MoneyFacts } from "../money/values";
import * as P from "./preview-data";
import { sampleRecords, type SampleRow } from "./sample";
import type { TemplateComponent, TemplateSpec } from "./spec";

/** A component of the spec with the id a preview gives it (its position and type: stable for one spec). */
export type PreviewComponent = TemplateComponent & { id: string };

export type PreviewCard = {
  comp: PreviewComponent;
  /**
   * The table the card reads, as the web's views take it (wireCollection gives the API's shape), without its sample
   * entries, so the memo does not keep them; absent when its key names no table.
   */
  col?: P.PreviewCollection;
  result: ComponentDataResult;
};

/** Cards in a gallery thumb, and the types it leaves out (filter chips say little at a thumb's size). */
export const THUMB_CARDS = 6;
const THUMB_SKIPS = new Set<string>(["filter_chips"]);

/**
 * What one component type's view loads live, computed over a preview table's sample entries. `tables` (every table of
 * the spec, by key) is for a component that also reads other tables: a heatmap's `also`, a `blocks` card's reads.
 * `facts` are the money engine's, for a `blocks` card that picks its values (a spec's `preview.facts`).
 */
export function previewComponentData<K extends ComponentType>(
  type: K,
  table: P.PreviewTable,
  config: unknown,
  today: string,
  tables?: ReadonlyMap<string, P.PreviewTable>,
  facts?: MoneyFacts | null,
): ComponentDataByType[K];
export function previewComponentData(
  type: ComponentType,
  table: P.PreviewTable,
  config: unknown,
  today: string,
  tables: ReadonlyMap<string, P.PreviewTable> = new Map(),
  facts: MoneyFacts | null = null,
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
      return heatmapWithOthers(table, cfg, tables, today);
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
    case "widget":
      return P.previewWidget(table, cfg, today, tables);
    case "blocks":
      return P.previewBlocks(table, cfg, today, tables, facts);
    default: {
      // A new component type fails here at compile time, and loudly at run time, until it has a preview.
      const never: never = type;
      throw new Error(`no preview for ${String(never)}`);
    }
  }
}

const isOverviewType = (type: string): type is ComponentType => (OVERVIEW_TYPES as string[]).includes(type);

/** A card's collection as the API sends one (an ISO timestamp, not a Date), for the Expo app's views. */
export const wireCollection = (col: P.PreviewCollection): CollectionDTO => ({
  ...col,
  createdAt: col.createdAt.toISOString(),
});

/**
 * Cards by memo key + variant, for today only and a bounded number of them: a gallery draws the same thumbs on every
 * request (web) or scroll (Expo), and the samples behind them (hundreds of rows per template) only change with the
 * spec or the day.
 */
const MEMO = new Map<string, PreviewCard[]>();
const MEMO_MAX = 200;
let memoDay = "";

type PreviewOptions = {
  /** Only the top of the page: the first THUMB_CARDS cards, without filter chips. */
  thumb?: boolean;
  /**
   * Names this spec for the memo (a template's slug and updatedAt: its spec never changes without the latter).
   * Without one the cards are computed afresh (a draft being published).
   */
  memoKey?: string;
};

/**
 * The Overview an app made from `spec` opens on, drawn from sample entries: forms and tables left out (they live in
 * My data), filter chips placed above their cards.
 */
export function previewOverview(
  spec: TemplateSpec,
  today: string,
  { thumb = false, memoKey }: PreviewOptions = {},
): PreviewCard[] {
  if (!memoKey) return computeOverview(spec, today, thumb);
  if (today !== memoDay) {
    MEMO.clear();
    memoDay = today;
  }
  const key = `${memoKey}|${thumb ? "thumb" : "full"}`;
  let cards = MEMO.get(key);
  if (!cards) {
    cards = computeOverview(spec, today, thumb);
    if (MEMO.size >= MEMO_MAX) {
      // The oldest entry goes first: a Map iterates in insertion order.
      const [oldest] = MEMO.keys();
      MEMO.delete(oldest);
    }
    MEMO.set(key, cards);
  }
  return cards;
}

/** A heatmap reading more tables (`also`): each one the spec has, by its own date field. */
function heatmapWithOthers(table: P.PreviewTable, cfg: HeatmapConfig, tables: ReadonlyMap<string, P.PreviewTable>, today: string) {
  const others = (cfg.also ?? []).flatMap((o) => {
    const other = tables.get(o.collection);
    return other ? [{ table: other, dateField: o.dateField }] : [];
  });
  return P.previewHeatmap(table, cfg, today, others);
}

/** A template's sample entries: the rows its preview carries for a table, and made-up ones for the rest. */
export function previewRecords(spec: Pick<TemplateSpec, "app" | "collections" | "preview">, today: string): Record<string, SampleRow[]> {
  return { ...sampleRecords(spec, today), ...((spec.preview?.records ?? {}) as Record<string, SampleRow[]>) };
}

function computeOverview(spec: TemplateSpec, today: string, thumb: boolean): PreviewCard[] {
  const tables = P.previewTables(spec, previewRecords(spec, today), today);
  const overview = spec.components
    .map((c, i): PreviewComponent => ({ ...c, id: `${i}-${c.type}` }))
    .filter((c) => isOverviewType(c.type));
  const { shown } = arrangeOverview(overview);
  const comps = thumb ? shown.filter((c) => !THUMB_SKIPS.has(c.type)).slice(0, THUMB_CARDS) : shown;
  return comps.map((comp): PreviewCard => {
    const key = collectionOf(comp.config);
    const table = key ? tables.get(key) : undefined;
    if (!table) return { comp, result: { ok: false, error: `Unknown table in ${comp.title}` } };
    const { col } = table;
    try {
      const facts = (spec.preview?.facts ?? null) as MoneyFacts | null;
      return { comp, col, result: { ok: true, data: previewComponentData(comp.type, table, comp.config, today, tables, facts) } };
    } catch (e) {
      // Logged, then drawn as a problem card, so one bad card never stops the rest of the page.
      console.error(`Template preview failed for ${comp.title}`, e);
      return { comp, col, result: { ok: false, error: `${comp.title} could not be previewed.` } };
    }
  });
}
