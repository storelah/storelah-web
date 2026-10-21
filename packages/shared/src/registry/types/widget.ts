/**
 * widget: one card a template configures through data, drawn by the generic widget renderer (Expo:
 * apps/mobile/src/renderer/views/widget.tsx; web: a simple fallback card). `kind` picks the shape (a total, daily
 * bars, a to-do board…), the rest says what it reads (field, aggregation, period) and its thresholds (a budget's
 * `limit`, a weekly `goal`). `home` puts it on Home's band (two per app, by `order`); `page` tunes it on the app page,
 * `false` leaves it off. What it computes lives in ../../widgets/derive.ts, the data it reads in ../../widgets/data.ts.
 * Templates only: the app builder never picks it.
 */
import { Type, type Static } from "@sinclair/typebox";
import { defineComponent, Key, literals } from "../module";

export const WIDGET_KINDS = ["total", "daily_bars", "group_share", "entries", "open_items", "item_board", "week_bars", "week_days", "heatmap", "top_values"] as const;
export type WidgetKind = (typeof WIDGET_KINDS)[number];
/** What the card's corner says: the change against the previous period, a streak, how many are overdue, the daily limit. */
export const WIDGET_STATUS = ["trend", "streak", "overdue", "per_day_limit"] as const;

const VALUE_LABELS = ["all", "today", "none"] as const;
export type ValueLabels = (typeof VALUE_LABELS)[number];
const CAPTION_PARTS = ["of_limit", "left", "days_left"] as const;
export type CaptionPart = (typeof CAPTION_PARTS)[number];

/** How a widget is drawn on one surface (Home or the app page); every key falls back to its kind's default. */
const SURFACE_PROPS = {
  /** Overrides the component's title; "{month}" becomes the current month's name. */
  title: Type.Optional(Type.String({ minLength: 1, maxLength: 60 })),
  /** Words after the value, in grey: " spent", " left", " workouts". */
  unit: Type.Optional(Type.String({ minLength: 1, maxLength: 24 })),
  /** The line under the value, its parts in this order. */
  caption: Type.Optional(Type.Array(literals(CAPTION_PARTS), { maxItems: CAPTION_PARTS.length })),
  /** Which bars carry their value: every bar, today's only, or none. */
  valueLabels: Type.Optional(literals(VALUE_LABELS)),
  /** A chart's height in points. */
  height: Type.Optional(Type.Integer({ minimum: 24, maximum: 400 })),
  layout: Type.Optional(literals(["stacked", "inline"] as const)),
  /** Most rows (or groups) listed. */
  rows: Type.Optional(Type.Integer({ minimum: 1, maximum: 50 })),
  /** Weeks a heatmap spans. */
  weeks: Type.Optional(Type.Integer({ minimum: 1, maximum: 52 })),
  /** A heatmap cell's size and the gap between cells, in points. */
  cell: Type.Optional(Type.Integer({ minimum: 4, maximum: 40 })),
  gap: Type.Optional(Type.Integer({ minimum: 0, maximum: 12 })),
  /** A heatmap's less-to-more scale under it. */
  scale: Type.Optional(Type.Boolean()),
  /** Drawn on the page without the grey card. */
  bare: Type.Optional(Type.Boolean()),
};
const WidgetSurfaceSchema = Type.Object(SURFACE_PROPS, { additionalProperties: false });
export type WidgetSurface = Static<typeof WidgetSurfaceSchema>;

export const WidgetV1 = Type.Object(
  {
    collection: Key,
    kind: literals(WIDGET_KINDS),
    aggregate: Type.Optional(literals(["sum", "count", "max"] as const)),
    /** The number it aggregates (sum, max). */
    field: Type.Optional(Key),
    /** The date it buckets by; default the collection's date field. */
    dateField: Type.Optional(Key),
    period: Type.Optional(literals(["today", "week", "month"] as const)),
    /** A rolling window of days ending today (daily bars). */
    days: Type.Optional(Type.Integer({ minimum: 1, maximum: 31 })),
    compare: Type.Optional(Type.Literal("previous")),
    /** Whether a rise is good (up, default) or bad (down: spending). */
    goodDirection: Type.Optional(literals(["up", "down"] as const)),
    status: Type.Optional(literals(WIDGET_STATUS)),
    /** A ceiling over the period (a monthly budget). */
    limit: Type.Optional(Type.Number({ exclusiveMinimum: 0 })),
    /** A target over the period (workouts a week). */
    goal: Type.Optional(Type.Number({ exclusiveMinimum: 0 })),
    /** The shortest run of days that shows as a streak. */
    streakMin: Type.Optional(Type.Integer({ minimum: 1, maximum: 31 })),
    /** A select (or text) field it groups by. */
    groupBy: Type.Optional(Key),
    /** An entry's line: its title, grey details, and the value at the end. */
    titleField: Type.Optional(Key),
    metaFields: Type.Optional(Type.Array(Key, { maxItems: 4 })),
    trailingField: Type.Optional(Key),
    /** Entries under day headings (Today, Yesterday, 19 Oct). */
    groupByDay: Type.Optional(Type.Boolean()),
    /** A to-do's due date, its done flag (a boolean) and when it was done. */
    dueField: Type.Optional(Key),
    doneField: Type.Optional(Key),
    doneAtField: Type.Optional(Key),
    /** Another collection counted per day beside each entry: "5 exercises". */
    related: Type.Optional(
      Type.Object(
        { collection: Key, dateField: Type.Optional(Key), label: Type.String({ minLength: 1, maxLength: 24 }) },
        { additionalProperties: false },
      ),
    ),
    /** Days a top value still counts as new. */
    recentDays: Type.Optional(Type.Integer({ minimum: 1, maximum: 365 })),
    home: Type.Optional(Type.Object({ ...SURFACE_PROPS, order: Type.Union([Type.Literal(1), Type.Literal(2)]) }, { additionalProperties: false })),
    page: Type.Optional(Type.Union([WidgetSurfaceSchema, Type.Literal(false)])),
  },
  { additionalProperties: false, description: "A template's card: a kind of figure, list or chart configured by data." },
);
export type WidgetConfig = Static<typeof WidgetV1>;

export const widget = defineComponent({
  type: "widget",
  schema: WidgetV1,
  label: "Widget",
  builder: false,
  onOverview: true,
  tile: () => ({ size: "l" }),
  // TODO: required keys per kind, field types, limit and goal above 0, and lintRelated for `related`.
  lint: () => [],
  fieldKeys: (cfg) => [...builtOn(cfg), ...(cfg.metaFields ?? [])],
  // A removed detail line is dropped from the list; any other field it reads takes the widget with it.
  onFieldRemoved: (cfg, key) => {
    if (builtOn(cfg).includes(key)) return "remove";
    if (cfg.metaFields?.includes(key)) return { update: { ...cfg, metaFields: cfg.metaFields.filter((k) => k !== key) } };
    return "keep";
  },
});

/** The fields a widget cannot do without: every one it reads but its detail lines. */
function builtOn(cfg: WidgetConfig): (string | undefined)[] {
  return [cfg.field, cfg.dateField, cfg.groupBy, cfg.titleField, cfg.trailingField, cfg.dueField, cfg.doneField, cfg.doneAtField];
}
