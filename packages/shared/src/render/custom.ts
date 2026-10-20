/**
 * The block interpreter of a custom component (registry/custom.ts), without the drawing: every value a spec names
 * (numbers, query results, a row's fields, arithmetic, conditions, {placeholders}) is resolved here, so a spec can name
 * a query or a field but never run code. The web (CustomComponent.tsx) and the Expo app draw the blocks from these
 * results. Plain data only: no React, no styles.
 */
import type { FieldLike } from "../domain/dto";
import type { CustomResult } from "../records/component-data";
import type { CustomBlock, CustomCondition, CustomConfig, CustomFormat, CustomIcon, CustomItem, CustomOperand, CustomTone, CustomValue, HeroColor } from "../registry/custom";
import { PLACEHOLDER, type SeriesPickKind } from "../registry/vocab";
import { APP_THEMES } from "../theme/palettes";
import { APP_TZ, formatValue, shortNumber, shortValue } from "../format";
import { locationText } from "../location";

export type CustomRow = Record<string, unknown>;
export type CustomField = Pick<FieldLike, "key" | "type" | "options">;

/**
 * What a view is resolved against: its spec, its query results and the collection's fields by key. `verdict` is the
 * alert's text while the view's alert condition holds (it replaces the hero's aside).
 */
export type CustomCtx = { cfg: CustomConfig; data: Record<string, CustomResult>; fields: Map<string, CustomField>; verdict?: string };
/** A number and the field it came from, so "auto" can show it as money or with its unit. */
export type CustomNum = { value: number; field?: CustomField };

/** The context of a view over a collection's fields. */
export const customCtx = (cfg: CustomConfig, data: Record<string, CustomResult>, fields: CustomField[]): CustomCtx => ({
  cfg,
  data,
  fields: new Map(fields.map((f) => [f.key, f])),
});

let todayFmt: Intl.DateTimeFormat | null = null;
/** Today's date as the person reads it, e.g. "Thursday, 2 October". */
function today(): string {
  todayFmt ??= new Intl.DateTimeFormat("en-MY", { weekday: "long", day: "numeric", month: "long", timeZone: APP_TZ });
  return todayFmt.format(new Date());
}

/** The field a query aggregates (none for a count): what "auto" formats its numbers by. */
function queryField(ctx: CustomCtx, name: string): CustomField | undefined {
  const q = ctx.cfg.queries.find((x) => x.name === name);
  return q?.aggregate !== "count" && q?.field ? ctx.fields.get(q.field) : undefined;
}

/** The highest ("top") or lowest ("bottom") group of a series query, the first one on a tie; none when it is empty. */
export function seriesPick(ctx: CustomCtx, name: string, pick: SeriesPickKind): { label: string; value: number } | undefined {
  const r = ctx.data[name];
  if (r?.kind !== "series") return undefined;
  return r.points.reduce<{ label: string; value: number } | undefined>((best, p) => (!best || (pick === "top" ? p.value > best.value : p.value < best.value) ? p : best), undefined);
}

export function operand(ctx: CustomCtx, v: CustomOperand, row?: CustomRow): CustomNum {
  if ("number" in v) return { value: v.number };
  if ("query" in v) {
    const r = ctx.data[v.query];
    return { value: r?.kind === "value" ? r.value : 0, field: queryField(ctx, v.query) };
  }
  if ("series" in v) return { value: seriesPick(ctx, v.series, v.pick)?.value ?? 0, field: queryField(ctx, v.series) };
  const n = Number(row?.[v.field]);
  return { value: Number.isFinite(n) ? n : 0, field: ctx.fields.get(v.field) };
}

export function resolve(ctx: CustomCtx, v: CustomValue, row?: CustomRow): CustomNum {
  if (!("op" in v)) return operand(ctx, v, row);
  const a = operand(ctx, v.a, row);
  const b = operand(ctx, v.b, row);
  const value = { add: a.value + b.value, sub: a.value - b.value, mul: a.value * b.value, div: b.value === 0 ? 0 : a.value / b.value, min: Math.min(a.value, b.value), max: Math.max(a.value, b.value) }[v.op];
  // A ratio has no unit; anything else keeps the unit of its first operand.
  return { value, field: v.op === "div" ? undefined : (a.field ?? b.field) };
}

/** The number in full, as a placeholder writes it. */
export function show(n: CustomNum, format: CustomFormat = "auto"): string {
  const v = Math.round(n.value * 100) / 100;
  if (format === "percent") return `${Math.round(n.value * 100)}%`;
  if (format === "currency") return shortNumber(v, { currency: n.field?.options.currency ?? "MYR" }).full;
  if (format === "auto" && n.field) return formatValue(v, n.field);
  return shortNumber(v).full;
}

/** The number as a component shows it: shortened from 1,000 up (1.2K), with the exact figure on hover or tap. */
export function shortOf(n: CustomNum, format: CustomFormat = "auto"): { short: string; full: string } {
  const v = Math.round(n.value * 100) / 100;
  if (format === "percent") {
    const p = `${Math.round(n.value * 100)}%`;
    return { short: p, full: p };
  }
  if (format === "currency") return shortNumber(v, { currency: n.field?.options.currency ?? "MYR" });
  if (format === "auto" && n.field) return shortValue(v, n.field);
  return shortNumber(v);
}

/**
 * Replaces {name} with a field of the row (when inside a repeat) or a value query, and {series_name.top} /
 * {series_name.bottom} with the name of that series' highest or lowest group ("—" while it has none).
 */
export function fill(ctx: CustomCtx, s: string, row?: CustomRow): string {
  return s.replace(PLACEHOLDER, (all, name: string, pick: SeriesPickKind | undefined) => {
    if (pick) return ctx.data[name]?.kind === "series" ? (seriesPick(ctx, name, pick)?.label ?? "—") : all;
    if (name === "today") return today();
    if (row && ctx.fields.has(name)) return formatValue(row[name], ctx.fields.get(name)) || "—";
    if (ctx.data[name]?.kind === "value") return show(operand(ctx, { query: name }));
    return all;
  });
}

export function holds(ctx: CustomCtx, c: CustomCondition, row?: CustomRow): boolean {
  const a = resolve(ctx, c.value, row).value;
  const b = resolve(ctx, c.than, row).value;
  return { gt: a > b, gte: a >= b, lt: a < b, lte: a <= b, eq: a === b, neq: a !== b }[c.op];
}

/** The icon a row gets: the first matching case, else the default. */
export function iconFor(b: Extract<CustomItem, { type: "icon" }>, row?: CustomRow): { icon: CustomIcon; tone?: CustomTone } {
  // A place (an object) compares by its words, not "[object Object]".
  const words = (v: unknown) => (v !== null && typeof v === "object" && !Array.isArray(v) ? locationText(v) : String(v ?? ""));
  const hit = row && b.cases?.find((c) => words(row[c.field]) === String(c.equals));
  return hit ? { icon: hit.icon, tone: hit.tone } : { icon: b.icon, tone: b.tone };
}

/** A progress item: how far along (0..1), whether it is past the target, and the percentage as text. */
export function progressOf(ctx: CustomCtx, b: Extract<CustomItem, { type: "progress" }>, row?: CustomRow) {
  const value = resolve(ctx, b.value, row);
  const max = resolve(ctx, b.max, row);
  const ratio = max.value > 0 ? Math.min(Math.max(value.value / max.value, 0), 1) : 0;
  const over = max.value > 0 && value.value > max.value;
  return { value, max, ratio, over, pct: `${Math.round(ratio * 100)}%` };
}

/** A bars block: its series' points, the field they are in, and the largest (each bar's length is a share of it). */
export function barsOf(ctx: CustomCtx, b: Extract<CustomBlock, { type: "bars" }>) {
  const r = ctx.data[b.series];
  const points = r?.kind === "series" ? r.points : [];
  return { points, field: queryField(ctx, b.series), top: Math.max(...points.map((p) => p.value), 0) };
}

/** A chart block as a chart component's config and series. */
export function chartOf(ctx: CustomCtx, b: Extract<CustomBlock, { type: "chart" }>) {
  const r = ctx.data[b.series];
  const q = ctx.cfg.queries.find((x) => x.name === b.series)!;
  const config = { collection: ctx.cfg.collection, kind: b.kind, x: q.groupBy!, y: { aggregate: q.aggregate ?? "count", field: q.field } };
  return { config, series: r?.kind === "series" ? r.points : [] };
}

/** A repeat block's rows (none when its query returned something else). */
export function rowsOf(ctx: CustomCtx, b: Extract<CustomBlock, { type: "repeat" }>): CustomRow[] {
  const r = ctx.data[b.rows];
  return r?.kind === "rows" ? r.rows : [];
}

/** Consecutive stats and rings sit side by side; everything else takes a line of its own. */
export function groups(blocks: CustomBlock[]): CustomBlock[][] {
  const out: CustomBlock[][] = [];
  const tiles = (b: CustomBlock) => b.type === "stat" || (b.type === "progress" && b.style === "ring");
  for (const b of blocks) {
    const last = out[out.length - 1];
    if (last && tiles(b) && tiles(last[0])) last.push(b);
    else out.push([b]);
  }
  return out;
}

/** A hero view is a colour card: the palette's strong tone, or black. */
export const heroFill = (color: HeroColor) => (color === "ink" ? "#0a0a0a" : APP_THEMES[color].accent);

/**
 * How the view looks right now: whether it is a hero (graphs then sit on a glass well), the colour it is filled with
 * (the alert's while its condition holds) and the alert's verdict, if any.
 */
export function customLook(ctx: CustomCtx): { hero: boolean; color: HeroColor; verdict?: string } {
  const look = ctx.cfg.look;
  const alerting = !!look?.alert && holds(ctx, look.alert.when);
  return { hero: look?.style === "hero", color: alerting ? look!.alert!.color : (look?.color ?? "blue"), verdict: alerting ? look!.alert!.text : undefined };
}
