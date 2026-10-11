/**
 * The overview's layout rules, shared by the real page (Renderer, drawn into SortableBento) and the template preview
 * (src/components/templates/TemplatePreview.tsx, drawn into StaticBento): which components show, in what order, how
 * big each one's bento tile is, and how the tiles pack. Pure: no data, no hooks, no directive.
 */
import type { ComponentType, FormConfig, TableConfig } from "@/lib/registry/components";
import type { HeatmapConfig } from "@/lib/registry/charts";
import type { CustomConfig } from "@/lib/registry/custom";
import type { FilterChipsConfig } from "@/lib/registry/lists";

/** What the layout reads of a component: an app's component row, or a template's spec entry. */
export type LayoutComp = { type: string; config: unknown; valid?: boolean };

/**
 * Bento tile sizes. s: half a phone, a quarter of a wide screen. m: a whole phone, half a wide screen. l: the whole width.
 */
export type TileSize = "s" | "m" | "l";

/**
 * How the bento packs, as masonry without holes. The grid's columns pair up into lanes (a phone: one lane of 2
 * columns; a wide screen: two). The tiles, in the person's order, make lane items: two small tiles in a row share a
 * lane side by side (a pair), a medium tile fills a lane, a small one with no small partner after it widens to its
 * lane, and a large tile spans every lane. Each lane item goes to the lane that ends highest (bentoPlace), so a short
 * one tucks under a tall one beside it; a large tile first evens the lanes out, as does the end of the page.
 *
 * A hole could only come from a tile narrower than the space it leaves, so none is: a lane item is always exactly its
 * lanes wide, and when a large tile (or the end) follows a single item, that item widens to the lanes left empty.
 *
 * A lane item: its tiles side by side (one, or a pair of small ones), and how many lanes it spans.
 */
export type BentoItem = { tiles: number[]; lanes: number };
/** `width`: the columns in a lane. */
export type BentoPlan = { items: BentoItem[]; spans: number[]; lanes: number; width: number };

/** The lane items and each tile's column span, for `columns` columns (2 or 4). Depends only on the order and sizes. */
export function bentoPlan(sizes: TileSize[], columns: number): BentoPlan {
  const lanes = Math.max(1, Math.floor(columns / 2));
  const items: BentoItem[] = [];
  /** Items since the last full-width one: fewer than the lanes leave lanes empty, so the last widens over them. */
  let run: BentoItem[] = [];
  const close = () => {
    const last = run.at(-1);
    if (last && run.length < lanes) last.lanes = lanes - (run.length - 1);
    run = [];
  };
  for (let i = 0; i < sizes.length; i++) {
    if (sizes[i] === "l") {
      close();
      items.push({ tiles: [i], lanes });
      continue;
    }
    const pair = sizes[i] === "s" && sizes[i + 1] === "s";
    const item: BentoItem = { tiles: pair ? [i, i + 1] : [i], lanes: 1 };
    if (pair) i++;
    items.push(item);
    run.push(item);
  }
  close();
  const width = columns / lanes;
  const spans = sizes.map(() => 0);
  for (const item of items) for (const t of item.tiles) spans[t] = (item.lanes * width) / item.tiles.length;
  return { items, spans, lanes, width };
}

/** Where a tile sits: its first column (0-based), its span, its first row and how many rows it covers. */
export type BentoPlace = { col: number; span: number; row: number; rows: number };

/** How many items at the end of a run (before a full-width item, or the page's end) are placed to even the lanes out. */
const BALANCED_TAIL = 4;

/**
 * Lays the plan out: `rows[i]` is how many grid rows tile i needs (its height and the gap below it). The tiles of a
 * pair stretch to the taller of the two. Within a run of lane items (up to a full-width item, or the end), each goes
 * to the lane that ends highest (the leftmost of equals), so a short one tucks under a tall one beside it; the last
 * few instead take whichever lanes leave the run's lanes ending closest together. Then the last item of each shorter
 * lane stretches down to the longest, so no lane is left with a hole, and only by what balancing could not even out.
 * The first items of a run take the lanes left to right, as the plan assumed when it widened them.
 */
export function bentoPlace(plan: BentoPlan, rows: number[]): BentoPlace[] {
  const { items, spans, lanes } = plan;
  const top = Array<number>(items.length).fill(0);
  const height = items.map((item) => Math.max(1, ...item.tiles.map((t) => rows[t] ?? 1)));
  const lane = items.map(() => 0);
  let start = 0;
  let k = 0;
  while (k < items.length) {
    if (items[k].lanes === lanes) {
      lane[k] = 0;
      top[k] = start;
      start += height[k];
      k++;
      continue;
    }
    const run: number[] = [];
    while (k < items.length && items[k].lanes < lanes) run.push(k++);
    start = placeRun(run, items, height, lanes, start, lane, top);
  }
  const places: BentoPlace[] = spans.map((span) => ({ col: 0, span, row: 0, rows: 1 }));
  items.forEach((item, k) => {
    let col = lane[k] * plan.width;
    for (const t of item.tiles) {
      places[t] = { col, span: spans[t], row: top[k], rows: height[k] };
      col += spans[t];
    }
  });
  return places;
}

/**
 * Places one run of lane items from row `start` (filling `lane` and `top`, stretching `height` where a lane closes
 * short) and returns the row the run ends at.
 */
function placeRun(run: number[], items: BentoItem[], height: number[], lanes: number, start: number, lane: number[], top: number[]): number {
  /** Places the run with `pick` choosing each item's first lane; the lanes' ends and each lane's last item. */
  const lay = (pick: (k: number, ends: number[], i: number) => number) => {
    const ends = Array<number>(lanes).fill(start);
    const last = Array<number>(lanes).fill(-1);
    const at = run.map((k, i) => {
      const n = items[k].lanes;
      const l = Math.min(pick(k, ends, i), lanes - n);
      const y = Math.max(...ends.slice(l, l + n));
      for (let x = l; x < l + n; x++) {
        ends[x] = y + height[k];
        last[x] = k;
      }
      return { l, y };
    });
    return { at, ends, last };
  };
  /** The lane (of those the item fits) that ends highest, the leftmost of equals. */
  const highest = (k: number, ends: number[]) => {
    const n = items[k].lanes;
    let best = 0;
    for (let l = 1; l + n <= lanes; l++) if (Math.max(...ends.slice(l, l + n)) < Math.max(...ends.slice(best, best + n))) best = l;
    return best;
  };
  const spread = (ends: number[]) => Math.max(...ends) - Math.min(...ends);
  let best = lay(highest);
  // The tail: every way of giving its items lanes, keeping the one whose lanes end closest together (then the one
  // that puts its items highest, then the greedy one). Only with more than one lane to choose from.
  const tail = Math.min(BALANCED_TAIL, run.length);
  if (lanes > 1 && tail > 0 && run.every((k) => items[k].lanes === 1)) {
    const head = run.length - tail;
    const greedy = best;
    const tops = (l: ReturnType<typeof lay>) => l.at.reduce((a, p) => a + p.y, 0);
    for (let mask = 0; mask < lanes ** tail; mask++) {
      const tried = lay((k, ends, i) => (i < head ? highest(k, ends) : Math.floor(mask / lanes ** (i - head)) % lanes));
      const [a, b] = [spread(tried.ends), spread(best.ends)];
      if (a < b || (a === b && tops(tried) < tops(best))) best = tried;
    }
    if (spread(best.ends) === spread(greedy.ends) && tops(best) === tops(greedy)) best = greedy;
  }
  run.forEach((k, i) => {
    lane[k] = best.at[i].l;
    top[k] = best.at[i].y;
  });
  // Close the run level: each shorter lane's last item stretches down to the longest.
  const bottom = Math.max(...best.ends);
  for (const k of new Set(best.last)) if (k >= 0) height[k] = bottom - top[k];
  return bottom;
}

/** Blocks that need room: with any of them, a block view is at least a medium tile. */
const ROOMY_BLOCKS = new Set(["hero", "chart", "bars", "repeat"]);

/**
 * How big a component's tile is, and the width it is designed at (`fit`): narrower than that, it shrinks as a whole.
 * Charts get no fit; they size themselves to their box.
 */
export function tileOf(comp: LayoutComp): { size: TileSize; fit?: number } {
  if (comp.valid === false) return { size: "m" };
  switch (comp.type) {
    case "summary_card":
      return { size: "s", fit: 220 };
    case "table":
    case "kanban":
    case "filter_chips":
      return { size: "l" };
    case "goal":
      return { size: "s", fit: 240 };
    case "streak":
      return { size: "s", fit: 260 };
    case "heatmap":
      return { size: (comp.config as HeatmapConfig).layout === "year" ? "l" : "m" };
    case "custom": {
      const cfg = comp.config as CustomConfig;
      if (cfg.wide) return { size: "l" };
      const charts = cfg.blocks.some((b) => b.type === "chart");
      const compact = cfg.blocks.length <= 4 && !cfg.blocks.some((b) => ROOMY_BLOCKS.has(b.type));
      return compact ? { size: "s", fit: 240 } : { size: "m", fit: charts ? undefined : 360 };
    }
    default:
      return { size: "m" };
  }
}

/**
 * What an app's Overview draws: every card but forms and tables, which live in the My data view (one plain table per
 * table, with Add entry). The app page and the template preview both show exactly these.
 */
export const OVERVIEW_TYPES: ComponentType[] = [
  "filter_chips",
  "summary_card",
  "goal",
  "streak",
  "chart",
  "funnel",
  "heatmap",
  "burndown",
  "leaderboard",
  "upcoming",
  "kanban",
  "calendar",
  "custom",
];

/** What each component is called in its menu. */
export const KIND: Record<ComponentType, string> = {
  form: "Form",
  table: "Table",
  chart: "Chart",
  summary_card: "Summary card",
  calendar: "Calendar",
  funnel: "Funnel",
  heatmap: "Heatmap",
  burndown: "Budget burndown",
  goal: "Goal",
  streak: "Streak",
  leaderboard: "Leaderboard",
  upcoming: "Upcoming",
  kanban: "Board",
  filter_chips: "Filter chips",
  custom: "Block view",
};

const collectionOf = (c: LayoutComp) => (c.config as { collection?: string }).collection;

/** Moves each valid filter_chips component to just before the first other component on its collection. */
export function withChipsFirst<C extends LayoutComp>(comps: C[]): C[] {
  const chips = comps.filter((c) => c.type === "filter_chips" && c.valid !== false);
  if (chips.length === 0) return comps;
  const rest = comps.filter((c) => !chips.includes(c));
  for (const chip of chips) {
    const collection = (chip.config as FilterChipsConfig).collection;
    const at = rest.findIndex((c) => c.valid !== false && collectionOf(c) === collection);
    rest.splice(at === -1 ? rest.length : at, 0, chip);
  }
  return rest;
}

/**
 * The overview's tiles in page order, and the forms that open from a table instead of standing alone: a form whose
 * collection also has a table in this view is folded into that table (`formFor`, by collection key). Components are
 * in the person's order (components.position, set by dragging; a template's array order); filter chips move up to
 * just before the first other card of their collection, so they sit above the cards they narrow.
 */
export function arrangeOverview<C extends LayoutComp>(components: C[]): { shown: C[]; formFor: Map<string, C> } {
  const tabled = new Set(components.filter((c) => c.type === "table" && c.valid !== false).map((c) => (c.config as TableConfig).collection));
  const formFor = new Map(
    components.filter((c) => c.type === "form" && c.valid !== false && tabled.has((c.config as FormConfig).collection)).map((c) => [(c.config as FormConfig).collection, c]),
  );
  const shown = withChipsFirst(components.filter((c) => !(c.type === "form" && formFor.get((c.config as FormConfig).collection) === c)));
  return { shown, formFor };
}
