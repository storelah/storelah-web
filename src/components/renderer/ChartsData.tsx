/**
 * The data components of the chart types in src/lib/registry/charts.ts, for Renderer's switch: each runs its own
 * query (src/lib/records-charts.ts) with the page filters on its collection, inside its own Suspense boundary, and hands
 * the result to its renderer. Server Components, like the ones in Renderer.tsx.
 */
import { localToday } from "@/lib/format";
import { burndownDays, burndownRange, chartData, funnelStages, heatmapData } from "@/lib/records-charts";
import type { BurndownConfig, ChartSeriesOptions, FunnelConfig, HeatmapConfig } from "@/lib/registry/charts";
import type { ChartConfig } from "@/lib/registry/components";
import { BurndownComponent } from "./BurndownComponent";
import { ChartComponent } from "./ChartComponent";
import { FunnelComponent } from "./FunnelComponent";
import { HeatmapComponent } from "./HeatmapComponent";
import { load, type DataProps } from "./Renderer";

/** chart@1, with or without `series` (the plain chart when no series is set). */
export function SeriesChartData({ tenantId, col, comp, config, filters, colors }: DataProps<ChartConfig & ChartSeriesOptions> & { colors?: string[] }) {
  return load(
    comp.title,
    () => chartData(tenantId, col, config, filters),
    ({ series, grouped }) => <ChartComponent title={comp.title} config={config} series={series} grouped={grouped} colors={colors} />,
  );
}

export function FunnelData({ tenantId, col, comp, config, filters, colors }: DataProps<FunnelConfig> & { colors?: string[] }) {
  const field = config.field ? col.fields.find((f) => f.key === config.field) : undefined;
  return load(
    comp.title,
    () => funnelStages(tenantId, col, config, filters),
    (stages) => <FunnelComponent title={comp.title} config={config} stages={stages} colors={colors} field={field} />,
  );
}

export function HeatmapData({ tenantId, col, comp, config, filters, colors }: DataProps<HeatmapConfig> & { colors?: string[] }) {
  const field = config.field ? col.fields.find((f) => f.key === config.field) : undefined;
  return load(
    comp.title,
    () => heatmapData(tenantId, col, config, filters),
    ({ days, cells }) => <HeatmapComponent title={comp.title} config={config} today={localToday()} days={days} cells={cells} field={field} colors={colors} />,
  );
}

export function BurndownData({ tenantId, col, comp, config, filters, colors }: DataProps<BurndownConfig> & { colors?: string[] }) {
  const field = col.fields.find((f) => f.key === config.field);
  return load(
    comp.title,
    () => burndownDays(tenantId, col, config, filters),
    (days) => <BurndownComponent title={comp.title} config={config} range={burndownRange(config)} today={localToday()} days={days} colors={colors} field={field} />,
  );
}
