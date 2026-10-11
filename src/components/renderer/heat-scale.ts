/**
 * The heat scale of a CSS-grid heatmap (HeatmapComponent): which shade a value gets and what that shade looks like.
 * Same steps as the month heatmap (CalendarComponent) and the canvas ones (echarts-base heatShades): an empty level
 * plus up to HEAT_SHADES shades of the data colour, mixed into the surface by SHADE_MIX.
 *
 * Plain functions, no directive: usable from server and client components.
 */
import type { CSSProperties } from "react";
import { HEAT_SHADES } from "@/lib/registry/vocab";
import { SHADE_MIX } from "./echarts-base";

/**
 * The lowest value of each shade, ascending, at most HEAT_SHADES. Given ones are used as they are. Otherwise the
 * active cells (value > 0) are split at their quartiles rather than at quarters of the largest, so one huge day in a
 * year does not leave every other day in the palest shade. Whole numbers for counts, so one entry always shows.
 */
export function heatThresholds(given: number[] | undefined, values: number[], whole: boolean): number[] {
  if (given?.length) return given.slice(0, HEAT_SHADES);
  const floor = whole ? 1 : 0.01;
  const active = values.filter((v) => v > 0).sort((a, b) => a - b);
  if (active.length === 0) return [floor];
  const at = (q: number) => active[Math.min(active.length - 1, Math.floor(q * active.length))];
  const raw = [floor, at(0.25), at(0.5), at(0.75)].slice(0, HEAT_SHADES);
  const steps = raw.map((t) => (whole ? Math.max(1, Math.ceil(t)) : Math.max(floor, Math.round(t * 100) / 100)));
  return steps.filter((t, i) => i === 0 || t > steps[i - 1]);
}

/** 0 when below the first threshold, else how many thresholds the value reaches. */
export function heatLevel(value: number, steps: number[]): number {
  return steps.filter((t) => value >= t).length;
}

/** Fewer thresholds than shades spread over the scale, so the darkest level is always the full data colour. */
export function heatMix(level: number, count: number): number {
  return SHADE_MIX[Math.round((level * SHADE_MIX.length) / count) - 1];
}

/**
 * The fill of a level above 0: the data colour mixed into the surface, with readable ink on the dark shades. A colour
 * card (color-card.tsx) declares --heat-<mix> and --heat-ink-<mix> for its own white scale, which win over these.
 */
export function heatStyle(level: number, count: number): CSSProperties {
  const mix = heatMix(level, count);
  return {
    background: `var(--heat-${mix}, color-mix(in srgb, var(--color-data) ${mix}%, var(--color-surface)))`,
    color: `var(--heat-ink-${mix}, ${mix >= 70 ? "var(--color-data-ink)" : "var(--color-ink-2)"})`,
  };
}
