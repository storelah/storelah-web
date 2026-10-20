/**
 * The "custom" component: a niche view designed by a model for one app, stored as data.
 *
 * The model never writes UI code. It writes a small spec in two parts:
 *  - `queries`: named reads of one collection (one number, a grouped series, or a few rows),
 *    turned into parameterised SQL by src/lib/records.ts, so they obey RLS and never load a
 *    collection in bulk;
 *  - `blocks`: a flat list of display primitives (stat, progress bar or ring, bars, chart,
 *    badge, text) drawn by our own renderer (src/components/renderer/CustomComponent.tsx),
 *    whose values point at those queries.
 * A `repeat` block draws its items once per row of a `rows` query, which is how a view like
 * "a progress ring per savings goal" is expressed.
 *
 * The schema is deliberately not recursive (blocks hold items, items hold nothing), because
 * the model's structured-output mode does not accept recursive schemas.
 */
import { Type, type Static, type TSchema } from "@sinclair/typebox";
import { AGGREGATES, BUCKETS, PERIODS, PLACEHOLDER, SERIES_PICKS } from "./vocab";

export { PLACEHOLDER, SERIES_PICKS, type SeriesPickKind } from "./vocab";

const Key = Type.String({ minLength: 1, maxLength: 64, pattern: "^[a-z][a-z0-9_]*$" });
const Label = (max: number) => Type.String({ maxLength: max });
const literals = <T extends string>(values: readonly T[]) => Type.Union(values.map((v) => Type.Literal(v)));

// ---- queries -----------------------------------------------------------------

export const FILTER_OPS = ["eq", "neq", "gt", "gte", "lt", "lte", "contains", "is_empty", "not_empty"] as const;

const Filter = Type.Object(
  {
    field: Key,
    op: literals(FILTER_OPS),
    /** Compared with the field's value. Not used by is_empty / not_empty. */
    value: Type.Optional(Type.Union([Type.String({ maxLength: 120 }), Type.Number(), Type.Boolean()])),
  },
  { additionalProperties: false },
);

export const Query = Type.Object(
  {
    name: Key,
    /** value: one number. series: one number per group. rows: individual entries. */
    kind: literals(["value", "series", "rows"] as const),
    /** value and series: how to combine the entries. */
    aggregate: Type.Optional(literals(AGGREGATES)),
    /** value and series: the numeric field to aggregate (not needed for count). */
    field: Type.Optional(Key),
    /** series only: what to group by. */
    groupBy: Type.Optional(Type.Object({ field: Key, bucket: literals(BUCKETS) }, { additionalProperties: false })),
    /** Only entries dated in this period (by the collection's date field). Default all. */
    period: Type.Optional(literals(PERIODS)),
    filters: Type.Optional(Type.Array(Filter, { maxItems: 4 })),
    /** rows only: order of the entries. Default newest first. */
    sort: Type.Optional(Type.Object({ field: Key, direction: literals(["asc", "desc"] as const) }, { additionalProperties: false })),
    /** rows: how many entries (max 24). series: how many groups (max 24). */
    limit: Type.Optional(Type.Integer({ minimum: 1, maximum: 24 })),
  },
  { additionalProperties: false },
);

// ---- values ------------------------------------------------------------------

/** A number written in the spec. */
const Literal = Type.Object({ number: Type.Number() }, { additionalProperties: false });
/** The result of a `value` query. */
const QueryRef = Type.Object({ query: Key }, { additionalProperties: false });
/** A field of the current row; only inside a repeat block's items. */
const FieldRef = Type.Object({ field: Key }, { additionalProperties: false });
/**
 * The highest ("top") or lowest ("bottom") group of a `series` query, e.g. the channel with the best average sale.
 * A value query cannot say this: its max is the single largest entry, not the largest group. Text names the group
 * with {series_name.top} / {series_name.bottom}.
 */
const SeriesPick = Type.Object({ series: Key, pick: literals(SERIES_PICKS) }, { additionalProperties: false });
const Operand = Type.Union([Literal, QueryRef, FieldRef, SeriesPick]);
/** One arithmetic step, e.g. remaining = target - saved, or share = part / whole. Division by zero gives 0. */
const Calc = Type.Object(
  { op: literals(["add", "sub", "mul", "div", "min", "max"] as const), a: Operand, b: Operand },
  { additionalProperties: false },
);
const Value = Type.Union([Literal, QueryRef, FieldRef, SeriesPick, Calc]);

/**
 * How a number is shown. "auto" uses the format of the field it came from (currency, unit);
 * "percent" expects a ratio (0.42 -> 42%).
 */
const Format = literals(["auto", "number", "currency", "percent"] as const);
const Tone = literals(["neutral", "ok", "warn", "bad"] as const);

/** The icons a view may use, by meaning. Drawn from Hugeicons in CustomComponent.tsx. */
export const VIEW_ICONS = [
  "money", "wallet", "card", "cash", "receipt", "invoice", "piggy_bank", "chart_up", "chart_down", "target", "trophy", "star",
  "alert", "check", "clock", "hourglass", "calendar", "fire", "sun", "moon", "cloud", "rain", "droplet", "leaf",
  "plant", "run", "dumbbell", "heart", "pill", "food", "coffee", "book", "car", "plane", "home", "gift", "user", "briefcase",
] as const;
const Icon = literals(VIEW_ICONS);

/** Fills for a hero view: the strong tone of each app colour palette, or black. */
export const HERO_COLORS = ["blue", "green", "yellow", "red", "purple", "ink"] as const;
const HeroColor = literals(HERO_COLORS);

/** Text with placeholders: {query_name} for a value query, {field_key} for a field of the current row. */
const Text = (max: number) => Type.String({ maxLength: max });

const Condition = Type.Object(
  { value: Value, op: literals(["gt", "gte", "lt", "lte", "eq", "neq"] as const), than: Value },
  { additionalProperties: false },
);

// ---- blocks ------------------------------------------------------------------

const HeadingItem = Type.Object({ type: Type.Literal("heading"), text: Text(80) }, { additionalProperties: false });
const TextItem = Type.Object({ type: Type.Literal("text"), text: Text(240), muted: Type.Optional(Type.Boolean()) }, { additionalProperties: false });
const StatItem = Type.Object(
  { type: Type.Literal("stat"), label: Label(60), value: Value, format: Type.Optional(Format), sub: Type.Optional(Text(80)), icon: Type.Optional(Icon) },
  { additionalProperties: false },
);
const ProgressItem = Type.Object(
  {
    type: Type.Literal("progress"),
    label: Label(60),
    value: Value,
    max: Value,
    /** bar: a horizontal track. ring: a circle, for a few headline goals. */
    style: literals(["bar", "ring"] as const),
    format: Type.Optional(Format),
  },
  { additionalProperties: false },
);
/** Shown only when `when` holds (or always, without it). */
const BadgeItem = Type.Object(
  { type: Type.Literal("badge"), text: Text(40), tone: Tone, when: Type.Optional(Condition) },
  { additionalProperties: false },
);

/**
 * An icon that can depend on the row it is drawn for: the first case whose field equals its value wins,
 * otherwise `icon`. E.g. status paid -> check (ok), overdue -> alert (bad). Cases only work inside repeat items.
 */
const IconItem = Type.Object(
  {
    type: Type.Literal("icon"),
    icon: Icon,
    tone: Type.Optional(Tone),
    cases: Type.Optional(
      Type.Array(
        Type.Object(
          { field: Key, equals: Type.Union([Type.String({ maxLength: 120 }), Type.Number(), Type.Boolean()]), icon: Icon, tone: Type.Optional(Tone) },
          { additionalProperties: false },
        ),
        { maxItems: 8 },
      ),
    ),
  },
  { additionalProperties: false },
);

/** What a repeat block draws per row. */
const Item = Type.Union([HeadingItem, TextItem, StatItem, ProgressItem, BadgeItem, IconItem]);

/**
 * The headline of a view, drawn large: an optional eyebrow line (e.g. "{today}"), the number with an icon
 * beside it, a short note at the top right (like "Sunny" on a weather card) and a caption under it.
 */
const Hero = Type.Object(
  {
    type: Type.Literal("hero"),
    value: Value,
    format: Type.Optional(Format),
    icon: Type.Optional(Icon),
    eyebrow: Type.Optional(Text(60)),
    aside: Type.Optional(Text(40)),
    caption: Type.Optional(Text(120)),
  },
  { additionalProperties: false },
);

const Bars = Type.Object(
  { type: Type.Literal("bars"), title: Label(60), series: Key, format: Type.Optional(Format) },
  { additionalProperties: false, description: "Ranked horizontal bars over a series query." },
);
const Chart = Type.Object(
  { type: Type.Literal("chart"), title: Label(60), kind: literals(["bar", "line", "pie"] as const), series: Key },
  { additionalProperties: false },
);
const Divider = Type.Object({ type: Type.Literal("divider") }, { additionalProperties: false });
const Repeat = Type.Object(
  {
    type: Type.Literal("repeat"),
    rows: Key,
    /** How many rows sit side by side on a wide screen (1 on a phone). */
    columns: Type.Integer({ minimum: 1, maximum: 4 }),
    /** grid: cards in columns. strip: a row of small tiles that scrolls sideways, like an hourly forecast. */
    layout: Type.Optional(literals(["grid", "strip"] as const)),
    items: Type.Array(Item, { minItems: 1, maxItems: 6 }),
    empty: Type.Optional(Label(80)),
  },
  { additionalProperties: false },
);

const Block = Type.Union([Hero, HeadingItem, TextItem, StatItem, ProgressItem, BadgeItem, IconItem, Bars, Chart, Divider, Repeat]);

/**
 * How the whole view looks. plain: a white card like the rest of the page. hero: filled with a strong
 * colour and white text, like a weather widget; `alert` switches to another colour while its condition holds.
 */
const Look = Type.Object(
  {
    style: literals(["plain", "hero"] as const),
    color: Type.Optional(HeroColor),
    /** While `when` holds: the fill switches to `color`, and `text` (if given) replaces the hero's aside verdict. */
    alert: Type.Optional(Type.Object({ when: Condition, color: HeroColor, text: Type.Optional(Text(40)) }, { additionalProperties: false })),
  },
  { additionalProperties: false },
);

export const CustomV1 = Type.Object(
  {
    collection: Key,
    /** Spans the full width of the page instead of one column. */
    wide: Type.Boolean(),
    look: Type.Optional(Look),
    queries: Type.Array(Query, { minItems: 1, maxItems: 8 }),
    blocks: Type.Array(Block, { minItems: 1, maxItems: 16 }),
  },
  { additionalProperties: false, description: "A view designed for one app: named queries plus display blocks that read them." },
);

export type CustomConfig = Static<typeof CustomV1>;
export type CustomQuery = Static<typeof Query>;
export type CustomFilter = Static<typeof Filter>;
export type CustomValue = Static<typeof Value>;
export type CustomOperand = Static<typeof Operand>;
export type CustomBlock = Static<typeof Block>;
export type CustomItem = Static<typeof Item>;
export type CustomCondition = Static<typeof Condition>;
export type CustomFormat = Static<typeof Format>;
export type CustomIcon = Static<typeof Icon>;
export type CustomTone = Static<typeof Tone>;
export type HeroColor = Static<typeof HeroColor>;

/** What the model returns: a title for the card and the config. */
export const CustomDraft = Type.Object({ title: Label(60), config: CustomV1 }, { additionalProperties: false });
export type CustomDraftValue = Static<typeof CustomDraft>;

// ---- checks beyond the schema -----------------------------------------------

/** What the checks read of a field: a field row, a blueprint's or a template's all fit. */
type CheckedField = { key: string; type: string };

const NUMERIC = new Set(["number", "currency"]);
/**
 * A query name that says it is an average ("avg_sale", "top_channel_avg"). A value query named so with max or min is
 * the single largest or smallest entry shown as a group's average, e.g. "Highest avg sale" showing the one biggest sale.
 */
const AVERAGE_NAME = /(^|_)(avg|average|mean)(_|$)/;

/** Pushes an error when `key` is not a field of the collection (or, with `numeric`, not a number field). */
function fieldCheck(byKey: Map<string, CheckedField>, errors: string[]) {
  return (where: string, key: string, numeric = false) => {
    const f = byKey.get(key);
    if (!f) errors.push(`${where}: unknown field ${key}`);
    else if (numeric && !NUMERIC.has(f.type)) errors.push(`${where}: field ${key} is ${f.type}, not a number`);
  };
}

/** The checks on a view's queries alone. */
export function lintQueries(list: CustomQuery[], fields: CheckedField[]): string[] {
  const errors: string[] = [];
  const fieldMust = fieldCheck(new Map(fields.map((f) => [f.key, f])), errors);
  const queries = new Map<string, CustomQuery>();
  list.forEach((q, i) => {
    const where = `queries[${i}] (${q.name})`;
    if (queries.has(q.name)) errors.push(`${where}: duplicate query name`);
    queries.set(q.name, q);
    if (q.kind !== "rows") {
      if (!q.aggregate) errors.push(`${where}: ${q.kind} queries need an aggregate`);
      else if (q.kind === "value" && q.aggregate !== "avg" && AVERAGE_NAME.test(q.name))
        errors.push(
          `${where}: the name says an average but the aggregate is ${q.aggregate}, which reads ${q.aggregate === "max" || q.aggregate === "min" ? "one single entry" : "every entry"}; ` +
            `for the highest or lowest average of a group, read a series query with aggregate avg through {"series": name, "pick": "top" | "bottom"}`,
        );
      else if (q.aggregate !== "count") {
        if (!q.field) errors.push(`${where}: aggregate ${q.aggregate} needs a numeric field`);
        else fieldMust(where, q.field, true);
      }
    }
    if (q.kind === "series") {
      if (!q.groupBy) errors.push(`${where}: series queries need groupBy`);
      else fieldMust(where, q.groupBy.field);
    } else if (q.groupBy) errors.push(`${where}: groupBy is only for series queries`);
    if (q.sort && q.kind !== "rows") errors.push(`${where}: sort is only for rows queries`);
    if (q.sort) fieldMust(where, q.sort.field);
    for (const f of q.filters ?? []) {
      fieldMust(where, f.field);
      if (f.op !== "is_empty" && f.op !== "not_empty" && f.value === undefined) errors.push(`${where}: filter on ${f.field} with ${f.op} needs a value`);
    }
  });
  return errors;
}

/**
 * Every reference must resolve: fields exist in the collection, aggregates read numbers,
 * blocks point at queries of the right kind, row fields appear only inside repeat items.
 * Returns readable errors (sent back to the model for one repair), empty when the spec is sound.
 */
export function lintCustom(cfg: CustomConfig, fields: CheckedField[]): string[] {
  const errors = lintQueries(cfg.queries, fields);
  const byKey = new Map(fields.map((f) => [f.key, f]));
  const queries = new Map(cfg.queries.map((q) => [q.name, q]));
  const fieldMust = fieldCheck(byKey, errors);

  const queryOf = (where: string, name: string, kind: CustomQuery["kind"]) => {
    const q = queries.get(name);
    if (!q) errors.push(`${where}: unknown query ${name}`);
    else if (q.kind !== kind) errors.push(`${where}: query ${name} is a ${q.kind} query, expected ${kind}`);
  };
  const operand = (where: string, v: CustomOperand, row: Set<string> | null) => {
    if ("query" in v) queryOf(where, v.query, "value");
    else if ("series" in v) queryOf(where, v.series, "series");
    else if ("field" in v) {
      if (!row) errors.push(`${where}: {field: ${v.field}} only works inside a repeat block's items`);
      else fieldMust(where, v.field);
    }
  };
  const value = (where: string, v: CustomValue, row: Set<string> | null) => {
    if ("op" in v) {
      operand(where, v.a, row);
      operand(where, v.b, row);
    } else operand(where, v, row);
  };
  const text = (where: string, s: string, row: Set<string> | null) => {
    for (const [, name, pick] of s.matchAll(PLACEHOLDER)) {
      if (pick) {
        if (queries.get(name)?.kind !== "series") errors.push(`${where}: placeholder {${name}.${pick}} needs a series query named ${name}`);
        continue;
      }
      if (name === "today") continue;
      if (row && byKey.has(name)) continue;
      if (queries.get(name)?.kind === "value") continue;
      errors.push(`${where}: placeholder {${name}} is neither a value query${row ? " nor a field" : ""}`);
    }
  };
  const item = (where: string, b: CustomItem, row: Set<string> | null) => {
    switch (b.type) {
      case "heading":
      case "text":
        return text(where, b.text, row);
      case "stat":
        value(where, b.value, row);
        text(where, b.label, row);
        if (b.sub) text(where, b.sub, row);
        return;
      case "icon":
        for (const c of b.cases ?? []) {
          if (!row) errors.push(`${where}: icon cases depend on a row, so they only work inside a repeat block's items`);
          else fieldMust(where, c.field);
        }
        return;
      case "progress":
        value(where, b.value, row);
        return value(where, b.max, row);
      case "badge":
        text(where, b.text, row);
        if (b.when) {
          value(where, b.when.value, row);
          value(where, b.when.than, row);
        }
    }
  };

  cfg.blocks.forEach((b, i) => {
    const where = `blocks[${i}] (${b.type})`;
    switch (b.type) {
      case "bars":
      case "chart":
        return queryOf(where, b.series, "series");
      case "divider":
        return;
      case "hero":
        value(where, b.value, null);
        for (const t of [b.eyebrow, b.aside, b.caption]) if (t) text(where, t, null);
        return;
      case "repeat":
        queryOf(where, b.rows, "rows");
        return b.items.forEach((it, j) => item(`${where}.items[${j}]`, it, new Set(byKey.keys())));
      default:
        return item(where, b, null);
    }
  });
  if (cfg.look?.alert) {
    value("look.alert.when", cfg.look.alert.when.value, null);
    value("look.alert.when", cfg.look.alert.when.than, null);
    if (cfg.look.alert.text) text("look.alert.text", cfg.look.alert.text, null);
  }
  return errors;
}

/** Every field key a list of queries reads. */
export function queryFieldKeys(queries: CustomQuery[]): Set<string> {
  const keys = new Set<string>();
  for (const q of queries) {
    if (q.field) keys.add(q.field);
    if (q.groupBy) keys.add(q.groupBy.field);
    if (q.sort) keys.add(q.sort.field);
    for (const f of q.filters ?? []) keys.add(f.field);
  }
  return keys;
}

/** Every field key a custom config depends on, so removing one of them can remove the component. */
export function customFieldKeys(cfg: CustomConfig): Set<string> {
  const keys = queryFieldKeys(cfg.queries);
  const walk = (node: unknown) => {
    if (Array.isArray(node)) return node.forEach(walk);
    if (!node || typeof node !== "object") return;
    for (const [k, v] of Object.entries(node)) {
      if (k === "field" && typeof v === "string") keys.add(v);
      else walk(v);
    }
  };
  walk(cfg.blocks);
  walk(cfg.look);
  return keys;
}

/**
 * The schema as the model's structured-output mode accepts it: no numeric or length limits and
 * no patterns (those are checked afterwards against the full schema). Built once from CustomDraft,
 * so there is a single source of truth.
 */
export function modelSchema(schema: TSchema = CustomDraft): Record<string, unknown> {
  const DROP = new Set(["minimum", "maximum", "minLength", "maxLength", "pattern", "minItems", "maxItems", "description", "$id"]);
  const strip = (node: unknown): unknown => {
    if (Array.isArray(node)) return node.map(strip);
    if (!node || typeof node !== "object") return node;
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(node)) if (!DROP.has(k)) out[k] = strip(v);
    // TypeBox marks its own kinds with symbol keys, which Object.entries skips; optional keys are already absent from `required`.
    return out;
  };
  return strip(JSON.parse(JSON.stringify(schema))) as Record<string, unknown>;
}
