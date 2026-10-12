/** heatmap: per-day buckets (layout year) or weekday x hour cells. */
import type { DayBucket, WeekdayHourBucket } from "@/lib/records";
import { heatmapData } from "@/lib/records-charts";
import { previewHeatmap } from "@/lib/templates/preview-data";
import { HeatmapComponent } from "../HeatmapComponent";
import { defineView } from "./view";

export const heatmapView = defineView<"heatmap", { days: DayBucket[]; cells: WeekdayHourBucket[] }>("heatmap", {
  skeleton: () => ({ lines: 4 }),
  load: ({ tenantId, col, config, filters }) => heatmapData(tenantId, col, config, filters),
  preview: ({ table, config, today }) => previewHeatmap(table, config, today),
  render: ({ days, cells }, { mode, title, config, today, colors, field }) => (
    <HeatmapComponent title={title} config={config} today={today} days={days} cells={cells} field={field(config.field)} colors={colors} labels={mode !== "thumb"} />
  ),
});
