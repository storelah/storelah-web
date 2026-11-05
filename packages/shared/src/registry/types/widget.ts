/**
 * widget: one card a template configures through data, drawn by the generic widget renderer (Expo:
 * apps/mobile/src/renderer/views/widget.tsx; web: a simple fallback card). `kind` picks the shape (a total, daily
 * bars, a to-do board, a line over weeks…), the rest says what it reads (field, aggregation, period) and its thresholds
 * (a budget's `limit`, a weekly `goal`, a membership's `cost`). `home` puts it on Home's band (two per app, by `order`); `page` tunes it on the app page,
 * `false` leaves it off. What it computes lives in ../../widgets/derive.ts, the data it reads in ../../widgets/data.ts.
 * Templates only: the app builder never picks it.
 */
import { Type, type Static } from "@sinclair/typebox";
import { DATED, defineComponent, GROUPABLE, Key, lintKit, literals, NUMERIC, type LintCollection } from "../module";

export const WIDGET_KINDS = [
  "total",
  "daily_bars",
  "group_share",
  "entries",
  "open_items",
  "item_board",
  "week_bars",
  "week_days",
  "heatmap",
  "top_values",
  "progress",
  "cost_per_use",
] as const;
export type WidgetKind = (typeof WIDGET_KINDS)[number];
/**
 * What the card's corner says: the change against the previous period, a streak of days, how many are overdue, the
 * daily limit, or a streak of weeks that met the weekly goal.
 */
export const WIDGET_STATUS = ["trend", "streak", "overdue", "per_day_limit", "week_streak"] as const;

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
  /** Weeks a heatmap or a progress line spans. */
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
    /**
     * The current day, week or month: what a figure sums, what a to-do list holds (the to-dos due by its end, earlier
     * ones rolled in), the calendar month a heatmap draws, what a cost is paid for.
     */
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
    /** A fixed cost over the period (a membership a month), divided by the days with an entry in it. */
    cost: Type.Optional(Type.Number({ exclusiveMinimum: 0 })),
    /** The currency the cost is in (ISO 4217, "MYR"). */
    currency: Type.Optional(Type.String({ pattern: "^[A-Z]{3}$" })),
    /** What a day with an entry is called, in the plural: "visits" ("16 visits"); "days" by default. */
    dayLabel: Type.Optional(Type.String({ minLength: 1, maxLength: 24 })),
    /** The shortest run of days that shows as a streak. */
    streakMin: Type.Optional(Type.Integer({ minimum: 1, maximum: 31 })),
    /** A select (or text) field it groups by. */
    groupBy: Type.Optional(Key),
    /**
     * How groups are ranked: largest first (value, the default), or most entries first (count), each then with how
     * often it came up ("9 times").
     */
    rank: Type.Optional(literals(["value", "count"] as const)),
    /** Each group with how long ago its last entry was ("11 days ago"). */
    lastEntry: Type.Optional(Type.Boolean()),
    /** A number beside a progress line's latest value, from the entry that set it: "55 kg × 8" (its reps). */
    detailField: Type.Optional(Key),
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
    /**
     * Only the open to-dos added more than this many days ago, longest waiting first, each with how long ago it was
     * added ("added 23 days ago"); the card is not drawn while none has waited that long.
     */
    waitingDays: Type.Optional(Type.Integer({ minimum: 1, maximum: 365 })),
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
  lint: (cfg, collection) => lintWidget(cfg, collection),
  lintRelated: (cfg, collections) => {
    if (!cfg.related) return [];
    const { related } = cfg;
    if (related.collection === cfg.collection) return [`related.collection is the widget's own collection ${related.collection}`];
    const col = collections.get(related.collection);
    if (!col) return [`related: unknown collection ${related.collection}`];
    const kit = lintKit(col);
    if (related.dateField) kit.need(related.dateField, "related.dateField", DATED, "a date or datetime field");
    else kit.check(hasDate(col), `related: ${related.collection} has no date or datetime field to join by`);
    return kit.errors;
  },
  // A related table's date gone: the entries keep working without their "N exercises". Without a related.dateField the
  // join reads that table's own date, so it goes once its last date or datetime column does (`types`).
  onRelatedFieldRemoved: (cfg, collection, fieldKey, types) => {
    if (!cfg.related || cfg.related.collection !== collection) return "keep";
    const joinedBy = cfg.related.dateField
      ? cfg.related.dateField === fieldKey
      : !!types && isDated(types.removed) && !types.remaining.some(isDated);
    if (!joinedBy) return "keep";
    const rest = { ...cfg };
    delete rest.related;
    return { update: rest };
  },
  fieldKeys: (cfg) => [...builtOn(cfg), ...(cfg.metaFields ?? [])],
  // A field the widget cannot draw without (its measured `field`, the date it buckets by, a key its kind requires)
  // takes the widget with it. One it only reads when there (a trailing value, when a to-do was done, a detail line, the
  // reps beside a heaviest set) is dropped from the config and the widget stays: a list without its minutes, a to-do
  // list whose tick writes no done time, a line of weights without "× 8".
  // A widget that buckets by day without a dateField reads the table's own date: once the last date or datetime column
  // goes (`types`), it goes too, as a Customise build drops it (fitWidget), instead of failing its lint for good.
  onFieldRemoved: (cfg, key, _keys, types) => {
    if (cfg.field === key || cfg.dateField === key) return "remove";
    if (types && DATED_KINDS.includes(cfg.kind) && !cfg.dateField && isDated(types.removed) && !types.remaining.some(isDated))
      return "remove";
    let next: WidgetConfig = cfg;
    for (const k of FIELD_KEYS) {
      if (cfg[k] !== key) continue;
      if (REQUIRED[cfg.kind].includes(k)) return "remove";
      next = { ...next };
      delete next[k];
    }
    if (cfg.metaFields?.includes(key)) next = { ...next, metaFields: cfg.metaFields.filter((k) => k !== key) };
    return next === cfg ? "keep" : { update: next };
  },
});

/** The config keys that name one field of the widget's collection (besides `field`, `dateField` and `metaFields`). */
const FIELD_KEYS = ["groupBy", "titleField", "trailingField", "dueField", "doneField", "doneAtField", "detailField"] as const;

/** Every field the widget reads but its detail lines. */
function builtOn(cfg: WidgetConfig): (string | undefined)[] {
  return [cfg.field, cfg.dateField, ...FIELD_KEYS.map((k) => cfg[k])];
}

const TEXTUAL = ["text", "select"] as const;
const isDated = (type: string) => (DATED as readonly string[]).includes(type);
const hasDate = (col: LintCollection) => col.fields.some((f) => (DATED as readonly string[]).includes(f.type));

/** The keys each kind cannot draw without (beyond collection and kind). */
const REQUIRED: Record<WidgetKind, (keyof WidgetConfig)[]> = {
  total: ["aggregate"],
  daily_bars: ["aggregate"],
  group_share: ["aggregate", "groupBy"],
  entries: ["titleField"],
  open_items: ["titleField", "dueField", "doneField"],
  item_board: ["titleField", "dueField", "doneField"],
  week_bars: ["aggregate"],
  week_days: ["aggregate"],
  heatmap: ["aggregate"],
  top_values: ["aggregate", "groupBy", "field"],
  progress: ["aggregate", "groupBy"],
  cost_per_use: ["cost"],
};

/** The corner status each kind can show. */
const STATUS_OF: Record<WidgetKind, readonly (typeof WIDGET_STATUS)[number][]> = {
  total: ["trend"],
  daily_bars: ["per_day_limit"],
  group_share: [],
  entries: [],
  open_items: ["overdue"],
  item_board: ["overdue"],
  week_bars: ["trend"],
  week_days: ["streak", "week_streak"],
  heatmap: ["trend"],
  top_values: [],
  progress: [],
  cost_per_use: [],
};

/** Kinds drawn from per-day buckets (summed or counted per day). */
const DAY_BUCKET_KINDS: readonly WidgetKind[] = ["daily_bars", "week_bars", "week_days", "heatmap"];

/** Kinds that bucket entries by day, so they need a date to bucket by. */
const DATED_KINDS: readonly WidgetKind[] = [
  "total",
  "daily_bars",
  "week_bars",
  "week_days",
  "heatmap",
  "top_values",
  "progress",
  "cost_per_use",
];

/** The kinds each option is read by: anywhere else it would do nothing, so the lint says so. */
const READ_BY: Partial<Record<keyof WidgetConfig, readonly WidgetKind[]>> = {
  rank: ["group_share"],
  lastEntry: ["group_share"],
  detailField: ["progress"],
  cost: ["cost_per_use"],
  currency: ["cost_per_use"],
  dayLabel: ["cost_per_use"],
  waitingDays: ["open_items"],
};

/** The most weeks a heatmap with a trend may span: its 52 weeks of data hold the window and the one before it. */
export const HEAT_TREND_WEEKS = 26;

function lintWidget(cfg: WidgetConfig, collection: LintCollection): string[] {
  const kit = lintKit(collection);
  const { kind } = cfg;
  for (const key of REQUIRED[kind]) kit.check(cfg[key] !== undefined, `${kind} needs ${key}`);
  if (cfg.aggregate) kit.aggregate(cfg.aggregate, cfg.field);
  else kit.need(cfg.field, "field", NUMERIC, "a number or currency field");
  if (kind === "top_values") kit.check(cfg.aggregate === undefined || cfg.aggregate === "max", "top_values needs aggregate max");
  // Day buckets are summed (a day's max added to the next day's means nothing) while the previous span is a real max:
  // the kinds drawn from day buckets sum or count.
  if (DAY_BUCKET_KINDS.includes(kind)) kit.check(cfg.aggregate !== "max", `${kind} sums or counts each day: aggregate max does not fit`);
  kit.need(cfg.dateField, "dateField", DATED, "a date or datetime field");
  if (DATED_KINDS.includes(kind) && !cfg.dateField) kit.check(hasDate(collection), `${kind} needs a date or datetime field in the collection, or a dateField`);
  kit.choices(kit.need(cfg.groupBy, "groupBy", [...GROUPABLE, ...TEXTUAL], "a select, boolean or text field"), "groupBy");
  kit.need(cfg.titleField, "titleField");
  for (const [i, key] of (cfg.metaFields ?? []).entries()) kit.need(key, `metaFields[${i}]`);
  kit.check(new Set(cfg.metaFields ?? []).size === (cfg.metaFields ?? []).length, "metaFields lists a field twice");
  kit.need(cfg.trailingField, "trailingField");
  kit.need(cfg.dueField, "dueField", DATED, "a date or datetime field");
  kit.need(cfg.doneField, "doneField", ["boolean"], "a boolean field");
  kit.need(cfg.doneAtField, "doneAtField", DATED, "a date or datetime field");
  if (cfg.limit !== undefined) kit.check(cfg.limit > 0, "limit must be above 0");
  if (cfg.goal !== undefined) kit.check(cfg.goal > 0, "goal must be above 0");
  if (cfg.cost !== undefined) kit.check(cfg.cost > 0, "cost must be above 0");
  if (cfg.status) {
    kit.check(STATUS_OF[kind].includes(cfg.status), `status ${cfg.status} does not fit a ${kind} widget`);
    if (cfg.status === "trend") kit.check(cfg.compare === "previous", "status trend needs compare previous");
    if (cfg.status === "per_day_limit") kit.check(cfg.limit !== undefined, "status per_day_limit needs a limit");
    // A week meets its goal in days with an entry: at most the week's 7.
    if (cfg.status === "week_streak") kit.check(cfg.goal !== undefined && cfg.goal <= 7, "status week_streak needs a goal of 1 to 7 days");
  }
  if (cfg.related) kit.check(kind === "entries", "related is only read by an entries widget");
  for (const [key, kinds] of Object.entries(READ_BY) as [keyof WidgetConfig, readonly WidgetKind[]][]) {
    const which = kinds.join(" or ");
    if (cfg[key] !== undefined) kit.check(kinds.includes(kind), `${key} is only read by ${/^[aeiou]/.test(which) ? "an" : "a"} ${which} widget`);
  }
  // The heaviest set's reps: the detail of the entry that reached a week's max, so only a max has one.
  if (cfg.detailField) {
    kit.need(cfg.detailField, "detailField", NUMERIC, "a number or currency field");
    kit.check(cfg.aggregate === "max", "detailField is the value beside a week's max: it needs aggregate max");
  }
  // A cost is paid for a week or a month, never a day.
  if (kind === "cost_per_use") kit.check(cfg.period !== "today", "cost_per_use divides a week's or a month's cost: period week or month");
  // A heatmap's period is the calendar month it draws, with no trend (its weeks are not a window to set against one before).
  if (kind === "heatmap" && cfg.period) {
    kit.check(cfg.period === "month", `a heatmap draws a calendar month: period month, not ${cfg.period}`);
    kit.check(cfg.status !== "trend", "a heatmap over the month has no trend: leave status out");
  }
  // A heatmap's trend compares its weeks with as many before them, and its data holds 52 weeks: 26 at most.
  if (kind === "heatmap" && cfg.status === "trend") {
    const page = cfg.page === false ? undefined : cfg.page;
    for (const [where, weeks] of [["home", cfg.home?.weeks], ["page", page?.weeks]] as const) {
      kit.check(weeks === undefined || weeks <= HEAT_TREND_WEEKS, `a heatmap with a trend spans ${HEAT_TREND_WEEKS} weeks at most (${where}: ${weeks})`);
    }
  }
  return kit.errors;
}
