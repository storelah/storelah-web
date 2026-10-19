/**
 * The heat scale of a CSS-grid heatmap (HeatmapComponent): which shade a value gets and what that shade looks like.
 * Same steps as the month heatmap (CalendarComponent) and the canvas ones (echarts-base heatShades). Which shade is
 * @storelah/shared/render/heat-scale's; this file adds what it looks like (heatStyle).
 *
 * Plain functions, no directive: usable from server and client components.
 */
import type { CSSProperties } from "react";
import { heatMix } from "@storelah/shared/render/heat-scale";

export { heatLegendLabels, heatLevel, heatMix, heatThresholds } from "@storelah/shared/render/heat-scale";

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
