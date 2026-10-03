/**
 * "@kit": the helpers a coded view may import, next to react and motion/react. Bundled into the sandbox
 * runtime (runtime.tsx), never into the app. Keep it small and stable: saved views call it by name, and
 * the prompt in src/prompts/PROMPTS-DESIGN-VIEW/WRITE-CODE lists exactly what is here.
 */
import { HugeiconsIcon } from "@hugeicons/react";
import { useState } from "react";
import { shortNumber, shortValue } from "@/lib/format";
import { VIEW_ICONS, type CustomIcon } from "@/lib/registry/custom";
import { VIEW_ICON_SVGS } from "@/lib/registry/view-icons";
import type { ViewField, ViewProps, ViewResult } from "@/lib/view-frame";

export type { ViewField, ViewProps, ViewResult };

let fields: Record<string, ViewField> = {};

/** Called by the runtime before each render, so `format(value, "field_key")` knows the field's currency and unit. */
export function _setFields(next: Record<string, ViewField>) {
  fields = next;
}

const compact = new Intl.NumberFormat("en-MY", { notation: "compact", maximumFractionDigits: 1 });

/** Both forms of a value: `short` (from 1,000 up: 1.2K, RM 3.4M) and `full` (the exact figure). */
function forms(value: unknown, as?: string): { short: string; full: string } {
  if (value == null || value === "") return { short: "", full: "" };
  const n = Number(value);
  switch (as) {
    case undefined:
    case "number":
      return Number.isFinite(n) ? shortNumber(n) : { short: String(value), full: String(value) };
    case "currency":
      return shortNumber(n, { currency: "MYR" });
    case "percent": {
      const p = `${Math.round(n * 100)}%`;
      return { short: p, full: p };
    }
    case "compact":
      return { short: compact.format(n), full: shortNumber(n).full };
    default:
      return fields[as] ? shortValue(value, fields[as]) : { short: String(value), full: String(value) };
  }
}

/**
 * A number or field value as the person reads it. `as` is a field key (uses that field's currency, unit or
 * choice labels) or one of "number", "currency" (RM), "percent" (0.42 -> 42%), "compact" (12.3K).
 * Numbers from 1,000 up are shortened (1.2K, RM 3.4M) so they never overflow; formatFull gives the exact figure.
 */
export function format(value: unknown, as?: string): string {
  return forms(value, as).short;
}

/** format() without shortening: the exact figure. */
export function formatFull(value: unknown, as?: string): string {
  return forms(value, as).full;
}

/**
 * A number to show in the view: shortened like format(), with the exact figure as a tooltip on hover and on tap
 * (tap again to shorten). The way to draw any headline or list amount.
 */
export function Num({ value, as }: { value: unknown; as?: string }) {
  const { short, full } = forms(value, as);
  const [open, setOpen] = useState(false);
  if (short === full) return <>{short}</>;
  return (
    <span title={full} style={{ cursor: "help" }} onClick={() => setOpen((o) => !o)}>
      {open ? full : short}
    </span>
  );
}

export const ICON_NAMES = VIEW_ICONS;

/** One of ICON_NAMES as an SVG icon. Unknown names draw nothing rather than throwing. */
export function Icon({ name, size = 20, color = "currentColor", strokeWidth = 1.7 }: { name: CustomIcon; size?: number; color?: string; strokeWidth?: number }) {
  const svg = VIEW_ICON_SVGS[name];
  return svg ? <HugeiconsIcon icon={svg} size={size} color={color} strokeWidth={strokeWidth} /> : null;
}

/** The number of a value query, 0 when missing. */
export function value(data: ViewProps["data"], name: string): number {
  const r = data[name];
  return r?.kind === "value" ? r.value : 0;
}

/** The points of a series query, [] when missing. */
export function series(data: ViewProps["data"], name: string): { label: string; value: number }[] {
  const r = data[name];
  return r?.kind === "series" ? r.points : [];
}

/** The entries of a rows query, [] when missing. */
export function rows(data: ViewProps["data"], name: string): Record<string, unknown>[] {
  const r = data[name];
  return r?.kind === "rows" ? r.rows : [];
}

export const clamp = (x: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, x));

/** a / b, 0 when b is 0. */
export const ratio = (a: number, b: number) => (b ? a / b : 0);

/** A linear map from `domain` to `range`, e.g. scale([0, max], [height, 0]) for an SVG y axis. */
export function scale([d0, d1]: [number, number], [r0, r1]: [number, number]) {
  return (x: number) => (d1 === d0 ? r0 : r0 + ((x - d0) / (d1 - d0)) * (r1 - r0));
}

const polar = (cx: number, cy: number, r: number, deg: number): [number, number] => {
  const a = ((deg - 90) * Math.PI) / 180;
  return [cx + r * Math.cos(a), cy + r * Math.sin(a)];
};

/** An SVG arc path; degrees run clockwise from 12 o'clock. arc(50, 50, 40, 0, 270) is three quarters of a ring. */
export function arc(cx: number, cy: number, r: number, startDeg: number, endDeg: number): string {
  const sweep = clamp(endDeg - startDeg, 0, 359.999);
  const [x0, y0] = polar(cx, cy, r, startDeg);
  const [x1, y1] = polar(cx, cy, r, startDeg + sweep);
  return `M ${x0} ${y0} A ${r} ${r} 0 ${sweep > 180 ? 1 : 0} 1 ${x1} ${y1}`;
}

/** An SVG polyline path through [x, y] points; `smooth` rounds the corners. */
export function line(points: [number, number][], smooth = false): string {
  if (points.length === 0) return "";
  if (!smooth || points.length < 3) return points.map(([x, y], i) => `${i ? "L" : "M"} ${x} ${y}`).join(" ");
  let d = `M ${points[0][0]} ${points[0][1]}`;
  for (let i = 1; i < points.length; i++) {
    const [x0, y0] = points[i - 1];
    const [x1, y1] = points[i];
    const mx = (x0 + x1) / 2;
    d += ` C ${mx} ${y0} ${mx} ${y1} ${x1} ${y1}`;
  }
  return d;
}

/** line() closed down to `baseline`, for a filled area under a line. */
export function area(points: [number, number][], baseline: number, smooth = false): string {
  if (points.length === 0) return "";
  return `${line(points, smooth)} L ${points[points.length - 1][0]} ${baseline} L ${points[0][0]} ${baseline} Z`;
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** "2026-10-02" or an ISO timestamp -> "2 Oct". */
export function shortDate(iso: unknown): string {
  const s = String(iso ?? "");
  const m = s.match(/^(\d{4})-(\d{2})-(\d{2})/);
  return m ? `${Number(m[3])} ${MONTHS[Number(m[2]) - 1]}` : s;
}

/** Whole days from `a` to `b` (dates or ISO strings); negative when b is earlier. */
export function daysBetween(a: unknown, b: unknown): number {
  const day = (x: unknown) => Date.parse(String(x).slice(0, 10));
  return Math.round((day(b) - day(a)) / 86_400_000);
}
