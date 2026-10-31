// A template's widget cards across a build that adapts it (/build "Customise"): the design model writes only builder
// components (BlueprintSchema's BUILDER_TYPES), so the template's widgets are left out of the base it is given
// (withoutWidgets) and put back on the blueprint it answers with (carryWidgets), each fitted to the tables as they now
// are by the widget module's own rules, the same ones that run when a column is removed in the Schema tab:
//  - a widget on a collection the build dropped is left out;
//  - for each field it names that the collection no longer has, onFieldRemoved decides: left out (its measured field,
//    its date, a key its kind requires), or kept without that key (a trailing value, when a to-do was done, a detail
//    line);
//  - a `related` table or date that is gone is dropped (onRelatedFieldRemoved), and so is a join by that table's own
//    date once it has no date or datetime column left;
//  - whatever is left must still pass the component's lint on the new tables (a field whose type changed), else it is
//    left out.
// The model never sees the widgets, but it decides their numbers: the prompt lists each kept card's thresholds
// (keptThresholds: a limit, a goal, a cost, with their values), and the reply may set new ones (KeptValues, from the
// person's brief: "my gym is RM 150"); carryWidgets applies them, a limit to every kept widget sharing it on the same
// table (a budget shown twice stays one budget). A builder card the model added that repeats a kept threshold,
// measuring the same thing (a burndown or a goal "down" for the same monthly amount, a goal "up" for the same count or
// sum), is dropped: one number, one card.
// Pure: no React, no network.
import { Type, type Static } from "@sinclair/typebox";

import { moduleFor } from "../registry/components";
import { DATED } from "../registry/module";
import { lintComponent } from "../registry/rules";
import type { Blueprint } from "./blueprint";

const isDated = (type: string) => (DATED as readonly string[]).includes(type);

type Comp = { type: string; version: number; title: string; config: Record<string, unknown> };

/** What the design reply may say about the kept cards' numbers: by title, a new limit, goal or cost (positive). */
export const KeptValuesSchema = Type.Array(
  Type.Object(
    {
      title: Type.String({ minLength: 1, maxLength: 60 }),
      limit: Type.Optional(Type.Number({ exclusiveMinimum: 0 })),
      goal: Type.Optional(Type.Number({ exclusiveMinimum: 0 })),
      cost: Type.Optional(Type.Number({ exclusiveMinimum: 0 })),
    },
    { additionalProperties: false },
  ),
  { maxItems: 20 },
);
export type KeptValues = Static<typeof KeptValuesSchema>;

/** The numbers a kept widget may hold that the person sets: a ceiling, a target, what they pay. */
const THRESHOLDS = ["limit", "goal", "cost"] as const;

/** A kept card's numbers the person may set, with their current values (for the prompt). */
export type KeptThreshold = { title: string; limit?: number; goal?: number; cost?: number; period?: string };

/** Each kept widget by title, with its limit, goal or cost (and the period it is for) when it has one. */
export function keptThresholds(components: readonly Comp[]): KeptThreshold[] {
  return components.filter(isWidget).flatMap((c) => {
    const config = c.config as { limit?: number; goal?: number; cost?: number; period?: string; kind?: string };
    const { period, kind } = config;
    if (THRESHOLDS.every((k) => config[k] === undefined)) return [{ title: c.title }];
    // A daily_bars widget's limit is the period's budget it divides by the days (widgets/derive.ts dailyLimit); a cost
    // is a month's unless its period says otherwise.
    const span =
      period ??
      (kind === "daily_bars" || kind === "cost_per_use"
        ? "month"
        : kind === "week_days" || kind === "week_bars"
          ? "week"
          : undefined);
    return [
      {
        title: c.title,
        ...Object.fromEntries(THRESHOLDS.filter((k) => config[k] !== undefined).map((k) => [k, config[k]])),
        ...(span ? { period: span } : {}),
      },
    ];
  });
}

/**
 * The template's widgets with the reply's numbers: a `limit` set on one sets it on every kept widget of the same table
 * that had the same limit (so a budget drawn twice stays equal); a `goal` and a `cost` likewise. Titles it does not
 * know, and a number for a threshold the widget has not got, are ignored.
 */
export function applyKeptValues(components: readonly Comp[], values: KeptValues = []): Comp[] {
  let out = [...components];
  for (const v of values) {
    const target = out.find((c) => isWidget(c) && c.title === v.title);
    if (!target) continue;
    for (const key of THRESHOLDS) {
      const next = v[key];
      const was = target.config[key];
      if (next === undefined || was === undefined) continue;
      out = out.map((c) =>
        isWidget(c) && c.config.collection === target.config.collection && c.config[key] === was
          ? { ...c, config: { ...c.config, [key]: next } }
          : c,
      );
    }
  }
  return out;
}

/** What a card counts against its threshold: the table, the aggregate, the summed field, the span, whether filtered. */
type Measure = { collection: unknown; aggregate: unknown; field?: unknown; period: unknown; filtered: boolean };

const sameMeasure = (a: Measure, b: Measure) =>
  !a.filtered &&
  !b.filtered &&
  a.collection === b.collection &&
  a.aggregate === b.aggregate &&
  (a.aggregate === "count" || a.field === b.field) &&
  a.period === b.period;

/**
 * A kept widget's threshold as a measure: a limit is a budget over the summed field for the period (a daily_bars
 * widget's limit is the month's, divided by the days); week_days' goal counts this week's days with an entry ("days"),
 * which no builder card counts (a goal counts entries: four exercises on one day are four), so none repeats it.
 */
function keptMeasure(k: Comp): { limit?: Measure; goal?: Measure } {
  const c = k.config as {
    collection?: string;
    kind?: string;
    aggregate?: string;
    field?: string;
    period?: string;
    limit?: number;
    goal?: number;
  };
  const period =
    c.period ??
    (c.kind === "daily_bars" ? "month" : c.kind === "week_days" || c.kind === "week_bars" ? "week" : "month");
  const m: Measure = {
    collection: c.collection,
    aggregate: c.kind === "week_days" ? "days" : (c.aggregate ?? "sum"),
    field: c.field,
    period,
    filtered: false,
  };
  return { ...(c.limit !== undefined ? { limit: m } : {}), ...(c.goal !== undefined ? { goal: m } : {}) };
}

/**
 * Whether a builder card the model added repeats a kept widget's threshold: the same kind of threshold (a burndown or
 * a goal "down" against a kept limit, a goal "up" against a kept goal) measuring the same thing (same table, aggregate,
 * summed field and period, and no `only` filter). A card measuring something else (another field, one category,
 * another period, a fixed span) stays.
 */
function repeatsKept(comp: { type: string; config: Record<string, unknown> }, kept: readonly Comp[]): boolean {
  const c = comp.config as {
    collection?: string;
    aggregate?: string;
    field?: string;
    period?: string;
    only?: unknown;
    direction?: string;
  };
  let side: "limit" | "goal";
  let m: Measure;
  if (comp.type === "burndown") {
    side = "limit";
    // A burndown without a period runs over a fixed span (a trip): never the same as a running week or month.
    m = { collection: c.collection, aggregate: "sum", field: c.field, period: c.period ?? "span", filtered: false };
  } else if (comp.type === "goal") {
    side = c.direction === "down" ? "limit" : "goal";
    m = {
      collection: c.collection,
      aggregate: c.aggregate,
      field: c.field,
      period: c.period,
      filtered: c.only != null,
    };
  } else return false;
  return kept.some((k) => {
    const theirs = keptMeasure(k)[side];
    return !!theirs && sameMeasure(theirs, m);
  });
}

const isWidget = (c: { type: string }) => c.type === "widget";

/** The template's components without its widgets: what the design model is given to adapt. */
export function withoutWidgets<C extends { type: string }>(components: readonly C[]): C[] {
  return components.filter((c) => !isWidget(c));
}

/** One template widget fitted to the blueprint's tables, or null when it cannot draw on them. */
export function fitWidget(comp: Comp, bp: Pick<Blueprint, "collections">): Comp | null {
  const m = moduleFor(comp.type);
  if (!m) return null;
  const collections = new Map(bp.collections.map((c) => [c.key, c]));
  const own = collections.get(String(comp.config.collection ?? ""));
  if (!own) return null;
  let config = comp.config;
  // Fields of its own table that are gone.
  const has = new Set(own.fields.map((f) => f.key));
  for (const key of m.fieldKeys(config)) {
    if (!key || has.has(key)) continue;
    const effect = m.onFieldRemoved(config, key, [...has]);
    if (effect === "remove") return null;
    if (effect !== "keep") config = effect.update as Record<string, unknown>;
  }
  // A related table it reads, or that table's date, that is gone.
  const related = config.related as { collection?: string; dateField?: string } | undefined;
  if (related?.collection) {
    const other = collections.get(related.collection);
    if (!other) {
      config = { ...config };
      delete config.related;
    } else if (related.dateField && !other.fields.some((f) => f.key === related.dateField)) {
      const effect = m.onRelatedFieldRemoved(config, related.collection, related.dateField);
      if (effect === "remove") return null;
      if (effect !== "keep") config = effect.update as Record<string, unknown>;
    } else if (!related.dateField && !other.fields.some((f) => isDated(f.type))) {
      // Joined by that table's own date, and it has none: the card stays without the join.
      config = { ...config };
      delete config.related;
    }
  }
  const fitted = { ...comp, config };
  return lintComponent(fitted, collections, comp.title).length === 0 ? fitted : null;
}

/**
 * The blueprint the model answered with, its template's widgets put back in front (in the template's order, as the
 * template draws them) with the reply's numbers (applyKeptValues) wherever they still fit its tables (fitWidget), and
 * without the model's own cards that repeat a kept threshold (repeatsKept).
 */
export function carryWidgets(bp: Blueprint, templateComponents: readonly Comp[], values: KeptValues = []): Blueprint {
  const carried = applyKeptValues(templateComponents.filter(isWidget), values).flatMap((c) => {
    const fitted = fitWidget(c, bp);
    return fitted ? [fitted] : [];
  });
  if (carried.length === 0) return bp;
  const own = bp.components.filter((c) => !repeatsKept(c, carried));
  return { ...bp, components: [...carried, ...own] } as Blueprint;
}
