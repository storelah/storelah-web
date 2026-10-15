/** The pure half of a chart card (web: ChartComponent.tsx): the hint under its title. */
import type { ChartConfig } from "../registry/types/chart";

/** What is aggregated, by what, and split by what ("sum of amount by date (week) and category"). */
export function chartHint(config: ChartConfig, split: boolean): string {
  const { x, y } = config;
  return `${y.aggregate}${y.field ? ` of ${y.field}` : ""} by ${x.field}${x.bucket !== "value" ? ` (${x.bucket})` : ""}${split ? ` and ${config.series}` : ""}`;
}
