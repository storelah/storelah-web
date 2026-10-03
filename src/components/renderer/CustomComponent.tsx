/**
 * Draws a custom component (src/lib/registry/custom.ts) from its validated spec and the results
 * of its queries. Has no server-only imports, so the same component draws a saved view on the
 * Overview (real query results) and a design preview in the build chat (example results).
 * Every value is resolved here, so a spec can name a query or a field but never run code.
 */
import { Fragment, type CSSProperties, type ReactNode } from "react";
import { HugeiconsIcon } from "@hugeicons/react";
import type { Field } from "@/lib/db/schema";
import type { CollectionWithFields } from "@/lib/apps";
import type { CustomResult } from "@/lib/records";
import type { CustomBlock, CustomConfig, CustomCondition, CustomFormat, CustomIcon, CustomItem, CustomOperand, CustomTone, CustomValue, HeroColor } from "@/lib/registry/custom";
import { APP_THEMES } from "@/lib/themes";
import { formatValue, shortNumber, shortValue } from "@/lib/format";
import { Card, CardTitle, Chip, Eyebrow, cx } from "@/components/ui";
import { Short } from "@/components/ui/Short";
import { VIEW_ICON_SVGS as ICONS } from "@/lib/registry/view-icons";
import { ChartComponent, ON_COLOR_SERIES } from "./ChartComponent";

type Row = Record<string, unknown>;


const TONE_ICON: Record<CustomTone, string> = { neutral: "bg-surface-2 text-ink", ok: "bg-ok/15 text-ok", warn: "bg-warn/15 text-warn", bad: "bg-bad/15 text-bad" };

/** An icon in a soft round chip, coloured by tone. */
function IconChip({ icon, tone = "neutral", size = 36 }: { icon: CustomIcon; tone?: CustomTone; size?: number }) {
  return (
    <span className={cx("inline-flex shrink-0 items-center justify-center rounded-full", TONE_ICON[tone])} style={{ width: size, height: size }}>
      <HugeiconsIcon icon={ICONS[icon]} size={Math.round(size * 0.55)} strokeWidth={1.7} />
    </span>
  );
}

/**
 * A hero view re-declares the page tokens inside its own box: white text and translucent white surfaces
 * on a strong fill, so every block drawn inside (stats, bars, tiles, badges) reads correctly without
 * knowing it is on colour. Status colours become light tints that stay legible on the fill.
 */
function heroStyle(color: HeroColor): CSSProperties {
  const fill = color === "ink" ? "#0a0a0a" : APP_THEMES[color].accent;
  return {
    background: fill,
    "--color-ink": "#ffffff",
    "--color-ink-2": "rgb(255 255 255 / 0.82)",
    "--color-ink-3": "rgb(255 255 255 / 0.66)",
    "--color-surface": "rgb(255 255 255 / 0.12)",
    "--color-surface-2": "rgb(255 255 255 / 0.2)",
    "--color-line": "rgb(255 255 255 / 0.22)",
    "--color-accent": "#ffffff",
    "--color-accent-ink": fill,
    "--color-data": "#ffffff",
    "--color-data-ink": fill,
    "--color-ok": "#bbf7d0",
    "--color-warn": "#fde68a",
    "--color-bad": "#fecaca",
  } as CSSProperties;
}

/**
 * Graphs on a coloured view sit on a glass well: a white tint of the fill with a hairline edge and a light blur.
 * Being translucent, it takes on whatever colour the view has (blue, green, red, ink...), stays legible on all of
 * them, and still marks the graph off from the rest of the card (design-system.md, "Charts").
 */
function onWell(ctx: Ctx, graph: ReactNode): ReactNode {
  if (!ctx.well) return graph;
  return (
    <div className="rounded-[var(--radius-md)] border border-white/20 bg-white/[0.12] p-4 backdrop-blur-md" style={{ boxShadow: "inset 0 1px 0 rgb(255 255 255 / 0.12)" }}>
      {graph}
    </div>
  );
}

/** Today's date as the person reads it, e.g. "Thursday, 2 October". */
const today = () => new Intl.DateTimeFormat("en-MY", { weekday: "long", day: "numeric", month: "long", timeZone: "Asia/Kuala_Lumpur" }).format(new Date());
/** `verdict`: the alert's text while the view's alert condition holds; it replaces the hero's aside. */
/** `well`: true in a hero view. Graphs (chart, bars) then sit on a glass well and draw in white tints. */
type Ctx = { cfg: CustomConfig; data: Record<string, CustomResult>; fields: Map<string, Field>; colors?: string[]; verdict?: string; well?: boolean };
/** A number and the field it came from, so "auto" can show it as money or with its unit. */
type Num = { value: number; field?: Field };

function operand(ctx: Ctx, v: CustomOperand, row?: Row): Num {
  if ("number" in v) return { value: v.number };
  if ("query" in v) {
    const r = ctx.data[v.query];
    const q = ctx.cfg.queries.find((x) => x.name === v.query);
    return { value: r?.kind === "value" ? r.value : 0, field: q?.aggregate !== "count" && q?.field ? ctx.fields.get(q.field) : undefined };
  }
  const n = Number(row?.[v.field]);
  return { value: Number.isFinite(n) ? n : 0, field: ctx.fields.get(v.field) };
}

function resolve(ctx: Ctx, v: CustomValue, row?: Row): Num {
  if (!("op" in v)) return operand(ctx, v, row);
  const a = operand(ctx, v.a, row);
  const b = operand(ctx, v.b, row);
  const value = { add: a.value + b.value, sub: a.value - b.value, mul: a.value * b.value, div: b.value === 0 ? 0 : a.value / b.value, min: Math.min(a.value, b.value), max: Math.max(a.value, b.value) }[v.op];
  // A ratio has no unit; anything else keeps the unit of its first operand.
  return { value, field: v.op === "div" ? undefined : (a.field ?? b.field) };
}

function show(n: Num, format: CustomFormat = "auto"): string {
  const v = Math.round(n.value * 100) / 100;
  if (format === "percent") return `${Math.round(n.value * 100)}%`;
  if (format === "currency") return new Intl.NumberFormat("en-MY", { style: "currency", currency: n.field?.options.currency ?? "MYR" }).format(v);
  if (format === "auto" && n.field) return formatValue(v, n.field);
  return new Intl.NumberFormat("en-MY", { maximumFractionDigits: 2 }).format(v);
}

/** The number as a component shows it: shortened from 1,000 up (1.2K), with the exact figure on hover or tap (Short). */
function shortOf(n: Num, format: CustomFormat = "auto"): { short: string; full: string } {
  const v = Math.round(n.value * 100) / 100;
  if (format === "percent") {
    const p = `${Math.round(n.value * 100)}%`;
    return { short: p, full: p };
  }
  if (format === "currency") return shortNumber(v, { currency: n.field?.options.currency ?? "MYR" });
  if (format === "auto" && n.field) return shortValue(v, n.field);
  return shortNumber(v);
}

function numeral(n: Num, format?: CustomFormat): ReactNode {
  return <Short {...shortOf(n, format)} />;
}

/** Replaces {name} with a field of the row (when inside a repeat) or a value query. */
function fill(ctx: Ctx, s: string, row?: Row): string {
  return s.replace(/\{([a-z][a-z0-9_]*)\}/g, (all, name: string) => {
    if (name === "today") return today();
    if (row && ctx.fields.has(name)) return formatValue(row[name], ctx.fields.get(name)) || "—";
    if (ctx.data[name]?.kind === "value") return show(operand(ctx, { query: name }));
    return all;
  });
}

function holds(ctx: Ctx, c: CustomCondition, row?: Row): boolean {
  const a = resolve(ctx, c.value, row).value;
  const b = resolve(ctx, c.than, row).value;
  return { gt: a > b, gte: a >= b, lt: a < b, lte: a <= b, eq: a === b, neq: a !== b }[c.op];
}

/**
 * A track toward a target, with a knob where it has got to: a soft recessed groove, a fill that grows in from the
 * left, faint notches at each quarter, and a round knob (the data colour's ink, ringed in the data colour, so it
 * reads on white cards and on coloured views alike). Past the target it turns red. Shared by progress bars and
 * ranked bars; `size` sets the groove and knob.
 */
function Track({ ratio, over, size = "md", notches = true }: { ratio: number; over?: boolean; size?: "sm" | "md"; notches?: boolean }) {
  const r = Math.min(Math.max(ratio, 0), 1);
  const groove = size === "md" ? "h-3" : "h-2.5";
  const knob = size === "md" ? "h-5 w-5 border-[3px]" : "h-4 w-4 border-[2.5px]";
  return (
    // Padding on both sides gives the knob room at 0% and 100% without leaving the card.
    <div className="px-2.5">
      <div className={cx("relative rounded-[var(--radius-pill)] bg-surface-2 shadow-[inset_0_1px_2px_rgb(0_0_0_/_0.08)]", groove)}>
        {/* Notches only on the part still to go: on the fill they would read as dots on the bar. */}
        {notches &&
          [0.25, 0.5, 0.75].filter((n) => n > r + 0.03).map((n) => (
            <span key={n} className="absolute top-1/2 h-1 w-1 -translate-x-1/2 -translate-y-1/2 rounded-full bg-ink-3/30" style={{ left: `${n * 100}%` }} aria-hidden />
          ))}
        <div
          className={cx("track-grow relative h-full rounded-[var(--radius-pill)]", over ? "bg-bad" : "bg-gradient-to-r from-data/55 to-data")}
          style={{ width: `${r * 100}%` }}
        >
          {r > 0 && (
            <span
              className={cx("absolute right-0 top-1/2 translate-x-1/2 -translate-y-1/2 rounded-full bg-data-ink shadow-[0_2px_6px_rgb(0_0_0_/_0.18)]", knob, over ? "border-bad" : "border-data")}
              aria-hidden
            />
          )}
        </div>
      </div>
    </div>
  );
}

/** A ring toward a target. No knob: that is for horizontal tracks only. */
function Ring({ ratio, over }: { ratio: number; over?: boolean }) {
  const r = 25;
  const c = 2 * Math.PI * r;
  return (
    <svg viewBox="0 0 64 64" className="h-16 w-16 shrink-0 -rotate-90" aria-hidden>
      <circle cx="32" cy="32" r={r} fill="none" strokeWidth="8" className="stroke-surface-2" />
      <circle cx="32" cy="32" r={r} fill="none" strokeWidth="8" strokeLinecap="round" className={cx("ring-grow", over ? "stroke-bad" : "stroke-data")} strokeDasharray={`${c * ratio} ${c}`} style={{ "--ring-c": c } as CSSProperties} />
    </svg>
  );
}

/** The icon a row gets: the first matching case, else the default. */
function iconFor(b: Extract<CustomItem, { type: "icon" }>, row?: Row): { icon: CustomIcon; tone?: CustomTone } {
  const hit = row && b.cases?.find((c) => String(row[c.field] ?? "") === String(c.equals));
  return hit ? { icon: hit.icon, tone: hit.tone } : { icon: b.icon, tone: b.tone };
}

/** `compact`: drawn inside a strip tile, centred and small. */
function item(ctx: Ctx, b: CustomItem, row?: Row, compact = false): ReactNode {
  if (compact) {
    switch (b.type) {
      case "heading":
      case "text":
        return <p className={cx("max-w-[7.5rem] truncate text-sm", b.type === "heading" ? "text-ink" : "text-ink-2")}>{fill(ctx, b.text, row)}</p>;
      case "stat":
        return <p className="text-base font-medium tracking-tight text-ink">{numeral(resolve(ctx, b.value, row), b.format)}</p>;
      case "icon": {
        const { icon, tone } = iconFor(b, row);
        return <IconChip icon={icon} tone={tone} size={40} />;
      }
      case "badge":
        if (b.when && !holds(ctx, b.when, row)) return null;
        return <Chip tone={b.tone}>{fill(ctx, b.text, row)}</Chip>;
      default:
        break;
    }
  }
  switch (b.type) {
    case "icon": {
      const { icon, tone } = iconFor(b, row);
      return <IconChip icon={icon} tone={tone} />;
    }
    case "heading":
      return <h4 className="text-sm font-medium text-ink">{fill(ctx, b.text, row)}</h4>;
    case "text":
      return <p className={cx("text-sm leading-relaxed", b.muted ? "text-ink-3" : "text-ink-2")}>{fill(ctx, b.text, row)}</p>;
    case "stat": {
      return (
        <div className="flex items-start gap-3">
          {b.icon && <IconChip icon={b.icon} />}
          <div className="min-w-0">
            <Eyebrow>{fill(ctx, b.label, row)}</Eyebrow>
            {/* Inside a repeat card (row given), a narrow card steps the number down a size so it never overflows. */}
            <p className={cx("mt-1 font-normal tracking-tight text-ink", row ? "text-lg @[11rem]:text-2xl" : "text-2xl")}>{numeral(resolve(ctx, b.value, row), b.format)}</p>
            {b.sub && <p className="mt-0.5 text-xs text-ink-3">{fill(ctx, b.sub, row)}</p>}
          </div>
        </div>
      );
    }
    case "progress": {
      const value = resolve(ctx, b.value, row);
      const max = resolve(ctx, b.max, row);
      const ratio = max.value > 0 ? Math.min(Math.max(value.value / max.value, 0), 1) : 0;
      const over = max.value > 0 && value.value > max.value;
      const pct = `${Math.round(ratio * 100)}%`;
      // "percent" on a progress means: show how far along it is, not the two amounts as percentages.
      const amounts = b.format === "percent" ? pct : numeral(value, b.format);
      const of = b.format === "percent" ? null : numeral(max, b.format);
      if (b.style === "ring") {
        return (
          <div className="flex items-center gap-4">
            <div className="relative">
              <Ring ratio={ratio} over={over} />
              <span className="absolute inset-0 flex items-center justify-center text-xs font-medium text-ink">{pct}</span>
            </div>
            <div className="min-w-0">
              <Eyebrow>{b.label}</Eyebrow>
              <p className="mt-1 truncate text-sm text-ink">
                {amounts} {of && <span className="text-ink-3">of {of}</span>}
              </p>
            </div>
          </div>
        );
      }
      return (
        <div className="space-y-2.5">
          <div className="flex items-baseline justify-between gap-3 text-sm">
            <span className="truncate text-ink-2">{b.label}</span>
            <span className="shrink-0 text-ink">
              {amounts} {of && <span className="text-ink-3">/ {of}</span>}
            </span>
          </div>
          <Track ratio={ratio} over={over} />
        </div>
      );
    }
    case "badge":
      if (b.when && !holds(ctx, b.when, row)) return null;
      return (
        <div>
          <Chip tone={b.tone}>{fill(ctx, b.text, row)}</Chip>
        </div>
      );
  }
}

/**
 * Repeat columns follow the card's own width (container queries), not the screen's: a view in a half-width tile or
 * on a phone gets two cards a row instead of one long column, and the full count only where there is room.
 */
const REPEAT_COLUMNS = { 1: "", 2: "grid-cols-2", 3: "grid-cols-2 @2xl:grid-cols-3", 4: "grid-cols-2 @2xl:grid-cols-4" } as Record<number, string>;

function block(ctx: Ctx, b: CustomBlock): ReactNode {
  switch (b.type) {
    case "hero":
      return (
        <div>
          {(b.eyebrow || b.aside) && (
            <div className="flex items-baseline justify-between gap-4 text-base text-ink-2">
              <span className="truncate">{b.eyebrow && fill(ctx, b.eyebrow)}</span>
              {(ctx.verdict ?? b.aside) && <span className="shrink-0 text-ink">{fill(ctx, ctx.verdict ?? b.aside!)}</span>}
            </div>
          )}
          <div className="mt-2 flex min-w-0 flex-wrap items-center gap-x-4 gap-y-2">
            <p className="min-w-0 break-words text-4xl font-light tracking-tight text-ink sm:text-6xl">{numeral(resolve(ctx, b.value), b.format)}</p>
            {b.icon && <IconChip icon={b.icon} size={52} />}
          </div>
          {b.caption && <p className="mt-2 text-sm text-ink-2">{fill(ctx, b.caption)}</p>}
        </div>
      );
    case "divider":
      return <hr className="border-line" />;
    case "bars": {
      const r = ctx.data[b.series];
      const points = r?.kind === "series" ? r.points : [];
      const q = ctx.cfg.queries.find((x) => x.name === b.series);
      const field = q?.aggregate !== "count" && q?.field ? ctx.fields.get(q.field) : undefined;
      const top = Math.max(...points.map((p) => p.value), 0);
      return onWell(
        ctx,
        <div className="space-y-3">
          <Eyebrow>{b.title}</Eyebrow>
          {points.length === 0 && <p className="text-sm text-ink-3">No data yet.</p>}
          {points.map((p) => (
            <div key={p.label} className="space-y-1.5">
              <div className="flex items-baseline justify-between gap-3 text-sm">
                <span className="truncate text-ink-2">{p.label}</span>
                <span className="shrink-0 text-ink">{numeral({ value: p.value, field }, b.format)}</span>
              </div>
              <Track ratio={top > 0 ? p.value / top : 0} size="sm" notches={false} />
            </div>
          ))}
        </div>,
      );
    }
    case "chart": {
      const r = ctx.data[b.series];
      const q = ctx.cfg.queries.find((x) => x.name === b.series)!;
      const config = { collection: ctx.cfg.collection, kind: b.kind, x: q.groupBy!, y: { aggregate: q.aggregate ?? "count", field: q.field } };
      return onWell(
        ctx,
        <ChartComponent bare onColor={ctx.well} title={b.title} config={config} series={r?.kind === "series" ? r.points : []} colors={ctx.well ? ON_COLOR_SERIES : ctx.colors} />,
      );
    }
    case "repeat": {
      const r = ctx.data[b.rows];
      const rows = r?.kind === "rows" ? r.rows : [];
      if (rows.length === 0) return <p className="text-sm text-ink-3">{b.empty ?? "Nothing here yet."}</p>;
      if (b.layout === "strip") {
        return (
          <div className="scrollbar-none -mx-2 flex gap-1 overflow-x-auto px-2 pb-1">
            {rows.map((row, i) => (
              <div key={i} className="flex min-w-[5.5rem] shrink-0 flex-col items-center gap-2.5 rounded-[var(--radius-md)] px-2 py-1 text-center">
                {b.items.map((it, j) => (
                  <Fragment key={j}>{item(ctx, it, row, true)}</Fragment>
                ))}
              </div>
            ))}
          </div>
        );
      }
      return (
        <div className="@container">
        <div className={cx("grid grid-cols-1 gap-3", REPEAT_COLUMNS[b.columns])}>
          {rows.map((row, i) => (
            // Each card is a container too, so its numbers can step down a size when the card is narrow.
            <div key={i} className="@container min-w-0 space-y-3 rounded-[var(--radius-md)] bg-surface p-4">
              {b.items.map((it, j) => (
                <Fragment key={j}>{item(ctx, it, row)}</Fragment>
              ))}
            </div>
          ))}
        </div>
        </div>
      );
    }
    default:
      return item(ctx, b);
  }
}

/** Consecutive stats and rings sit side by side; everything else takes a line of its own. */
function groups(blocks: CustomBlock[]): CustomBlock[][] {
  const out: CustomBlock[][] = [];
  const tiles = (b: CustomBlock) => b.type === "stat" || (b.type === "progress" && b.style === "ring");
  for (const b of blocks) {
    const last = out[out.length - 1];
    if (last && tiles(b) && tiles(last[0])) last.push(b);
    else out.push([b]);
  }
  return out;
}

export function CustomComponent({
  title,
  actions,
  config,
  collection,
  data,
  colors,
}: {
  title: string;
  /** Drawn at the right of the title: the remove button on the Overview, nothing in a preview. */
  actions?: ReactNode;
  config: CustomConfig;
  collection: CollectionWithFields;
  data: Record<string, CustomResult>;
  colors?: string[];
}) {
  const base: Ctx = { cfg: config, data, fields: new Map(collection.fields.map((f) => [f.key, f])), colors };
  const look = config.look;
  const hero = look?.style === "hero";
  const alerting = !!look?.alert && holds(base, look.alert.when);
  const color = alerting ? look!.alert!.color : (look?.color ?? "blue");
  const ctx: Ctx = { ...base, verdict: alerting ? look!.alert!.text : undefined, well: hero };
  return (
    <Card
      className={cx("space-y-5", config.wide && "lg:col-span-2", hero && "border-transparent text-ink transition-colors duration-500")}
      style={hero ? heroStyle(color) : undefined}
    >
      <div className="-mb-2 flex items-center justify-between gap-3">
        <CardTitle>{title}</CardTitle>
        {actions}
      </div>
      {groups(config.blocks).map((g, i) =>
        g.length > 1 ? (
          // Columns from the card's own width, not the screen's: a half-width card fits two stats, not three overlapping.
          <div key={i} className="grid grid-cols-[repeat(auto-fit,minmax(9rem,1fr))] gap-4">
            {g.map((b, j) => (
              <Fragment key={j}>{block(ctx, b)}</Fragment>
            ))}
          </div>
        ) : (
          <Fragment key={i}>{block(ctx, g[0])}</Fragment>
        ),
      )}
    </Card>
  );
}
