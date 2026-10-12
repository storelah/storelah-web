/** summary_card: the figure, and the previous period's when `compare` is set. */
import { summaryData, type SummaryData } from "@/lib/metrics-data";
import { previewSummary } from "@/lib/templates/preview-data";
import { SummaryCard } from "../SummaryCard";
import { defineView } from "./view";

export const summaryCardView = defineView<"summary_card", SummaryData>("summary_card", {
  skeleton: () => ({ lines: 1 }),
  load: ({ tenantId, col, config, filters }) => summaryData(tenantId, col, config, filters),
  preview: ({ table, config, today }) => previewSummary(table, config, today),
  render: ({ value, previous }, { title, config, colors, field }) => (
    <SummaryCard title={title} config={config} value={value} previous={previous} field={field(config.field)} colors={colors} />
  ),
});
