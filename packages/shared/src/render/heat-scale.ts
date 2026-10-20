/**
 * The heat scale shared by the year and hour heatmaps (web: HeatmapComponent.tsx) and the month heatmap
 * (CalendarComponent.tsx): which shade a value gets. An empty level plus up to HEAT_SHADES shades of the data colour,
 * mixed into the surface by SHADE_MIX. What a shade looks like is each platform's own (web: heat-scale.ts heatStyle).
 */
import { HEAT_SHADES } from "../registry/vocab";
import { SHADE_MIX } from "./color-card";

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
  // Counts that are mostly small (sessions, check-ins: at most HEAT_SHADES on three days in four) get one shade per
  // count, 1, 2, 3 and 4 or more, so a day with two workouts looks different from a day with one. Quartiles would put
  // 1, 1, 1 and 2 at the same steps and the map would read as done / not done. Busier tables (most days 4 to 6) keep
  // quartile steps, so 4, 5 and 6 still look different.
  if (whole && at(0.75) <= HEAT_SHADES) return Array.from({ length: HEAT_SHADES }, (_, i) => i + 1);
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
 * The legend's words for each step: the step's own value when the next one starts right after it (whole counts 1, 2,
 * 3), else its lowest value and up ("RM 50+"); the last step always "and up" ("4+").
 */
export function heatLegendLabels(steps: readonly number[], fmt: (v: number) => string, whole: boolean): string[] {
  return steps.map((t, i) => (whole && i < steps.length - 1 && steps[i + 1] === t + 1 ? fmt(t) : `${fmt(t)}+`));
}
