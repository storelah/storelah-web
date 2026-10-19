/**
 * The pure half of a donut's centre (web ChartComponent.tsx, Expo views/chart.tsx): the total as a compact figure
 * ("RM 809", "RM 1.2K"; full precision stays in the tooltip and legend) at the largest font size that fits the hole.
 * Each platform measures text its own way and passes the measure in.
 */
import type { FieldLike } from "../domain/dto";
import { compactNumber, compactValue } from "../format";

/** The total in a donut's centre: compact, no cents. Without a number or currency field (a count), a plain count. */
export const donutCenterValue = (total: number, field?: Pick<FieldLike, "type" | "options">): string =>
  field ? compactValue(total, field) : compactNumber(total);

/**
 * The figure a donut's centre shows for slices `values` under `aggregate`, or null when a total means nothing: only a
 * sum or a count adds up across slices (a sum of averages, minimums or maximums is no "total"). A count carries no
 * currency or unit; a sum carries the field's.
 */
export function donutCenter(aggregate: string, values: readonly number[], field?: Pick<FieldLike, "type" | "options">): string | null {
  if (aggregate !== "sum" && aggregate !== "count") return null;
  const total = values.reduce((t, v) => t + Math.max(0, v), 0);
  return donutCenterValue(total, aggregate === "count" ? undefined : field);
}

/** The centre figure's largest and smallest font size, px, and the room kept between it and the ring. */
export const DONUT_CENTER_FONT = { max: 24, min: 11, padding: 8 } as const;

/** A line's height per px of font size, for the room a line takes across the hole. */
const LINE_HEIGHT = 1.2;

/**
 * The largest font size, from `max` down to `min` in whole px, at which a line of text `measure(size)` px wide fits
 * inside a hole `diameter` px across with `padding` on either side. The line's height takes room too: the chord a line
 * of height h has across a circle of diameter d is sqrt(d² − h²). Returns `min` when nothing larger fits (the text may
 * then be clipped, which a minimum keeps readable).
 */
export function fitFontSize(
  measure: (size: number) => number,
  diameter: number,
  { max = DONUT_CENTER_FONT.max, min = DONUT_CENTER_FONT.min, padding = DONUT_CENTER_FONT.padding }: { max?: number; min?: number; padding?: number } = {},
): number {
  for (let size = Math.floor(max); size > min; size--) {
    const h = size * LINE_HEIGHT;
    const room = (diameter > h ? Math.sqrt(diameter * diameter - h * h) : 0) - 2 * padding;
    if (measure(size) <= room) return size;
  }
  return min;
}

/**
 * A measure for fitFontSize from one measurement: text width scales with font size, so the width at `refSize`
 * gives the width at any size.
 */
export const scaledMeasure = (widthAtRef: number, refSize: number) => (size: number) => (widthAtRef * size) / refSize;
