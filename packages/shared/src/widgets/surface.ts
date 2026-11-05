/**
 * How a widget is drawn on each surface: Home's band (`home`) or the app page (`page`), the config's surface keys
 * merged over its kind's defaults. And which widgets an app puts on Home.
 */
import type { WidgetConfig, WidgetKind, WidgetSurface } from "../registry/types/widget";

export type Surface = "home" | "page";

/** Each kind's look on each surface when the config says nothing: Home compact, the page roomier. */
const DEFAULTS: Record<WidgetKind, Record<Surface, WidgetSurface>> = {
  total: { home: { caption: ["of_limit", "days_left"] }, page: { caption: ["of_limit", "left", "days_left"] } },
  daily_bars: { home: { valueLabels: "today", height: 72 }, page: { valueLabels: "all", height: 120 } },
  group_share: { home: { rows: 3 }, page: { rows: 4 } },
  entries: { home: { rows: 3 }, page: { rows: 20 } },
  open_items: { home: { rows: 3 }, page: { rows: 10 } },
  item_board: { home: { rows: 3 }, page: { rows: 50, bare: true } },
  week_bars: { home: { layout: "inline", valueLabels: "none", height: 28 }, page: { valueLabels: "all", height: 72 } },
  week_days: { home: {}, page: {} },
  heatmap: { home: { weeks: 26, cell: 11, gap: 2 }, page: { weeks: 12, gap: 3, scale: true } },
  top_values: { home: { rows: 3 }, page: { rows: 3 } },
  progress: { home: { weeks: 12, height: 56 }, page: { weeks: 12, height: 120 } },
  cost_per_use: { home: {}, page: {} },
};

/** The widget's look on `surface`, its kind's defaults under the config's; null when it is not drawn there. */
export function surfaceOf(cfg: WidgetConfig, surface: Surface): WidgetSurface | null {
  const defaults = DEFAULTS[cfg.kind]?.[surface] ?? {};
  if (surface === "home") {
    if (!cfg.home) return null;
    const { order: _order, ...own } = cfg.home;
    void _order;
    return { ...defaults, ...own };
  }
  if (cfg.page === false) return null;
  return { ...defaults, ...(cfg.page ?? {}) };
}

const isHomeWidget = (c: { type: string; config: unknown }): c is { type: "widget"; config: WidgetConfig } =>
  c.type === "widget" && !!c.config && typeof c.config === "object" && !!(c.config as WidgetConfig).home;

/** The widgets of an app that go on Home (those with `home`), by their order (ties keep page order). */
export function homeWidgets<C extends { type: string; config: unknown }>(
  components: C[],
): (C & { type: "widget"; config: WidgetConfig })[] {
  return components
    .filter((c): c is C & { type: "widget"; config: WidgetConfig } => isHomeWidget(c))
    .map((c, i) => ({ c, i }))
    .sort((a, b) => a.c.config.home!.order - b.c.config.home!.order || a.i - b.i)
    .map(({ c }) => c);
}
