/** chart: one series, or split by a select (`series`); a thumb draws its shape as SVG. */
import type { GroupedSeries, SeriesPoint } from "@/lib/records";
import { chartData } from "@/lib/records-charts";
import { ThumbChart } from "@/components/templates/ThumbChart";
import { ChartComponent } from "../ChartComponent";
import { cardFill } from "../color-card";
import { defineView } from "./view";

export const chartView = defineView<"chart", { series: SeriesPoint[]; grouped?: GroupedSeries }>("chart", {
  skeleton: () => ({ lines: 4 }),
  load: ({ tenantId, col, config, filters }) => chartData(tenantId, col, config, filters),
  render: ({ series, grouped }, { mode, title, config, colors, field }) =>
    mode === "thumb" ? (
      <ThumbChart title={title} kind={config.kind} series={series} grouped={grouped} fill={cardFill(config.card, colors)} colors={colors} />
    ) : (
      <ChartComponent title={title} config={config} series={series} grouped={grouped} colors={colors} field={config.y.aggregate !== "count" ? field(config.y.field) : undefined} />
    ),
});
