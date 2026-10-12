/** funnel: the stages of a select, in choice order; a thumb draws its shape as SVG. */
import type { SeriesPoint } from "@/lib/records";
import { funnelStages } from "@/lib/records-charts";
import { previewFunnel } from "@/lib/templates/preview-data";
import { ThumbChart } from "@/components/templates/ThumbChart";
import { cardFill } from "../color-card";
import { FunnelComponent } from "../FunnelComponent";
import { defineView } from "./view";

export const funnelView = defineView<"funnel", SeriesPoint[]>("funnel", {
  skeleton: () => ({ lines: 4 }),
  load: ({ tenantId, col, config, filters }) => funnelStages(tenantId, col, config, filters),
  preview: ({ table, config, today }) => previewFunnel(table, config, today),
  render: (stages, { mode, title, config, colors, field }) =>
    mode === "thumb" ? (
      <ThumbChart title={title} kind="funnel" series={stages} fill={cardFill(config.card, colors)} colors={colors} />
    ) : (
      <FunnelComponent title={title} config={config} stages={stages} colors={colors} field={field(config.field)} />
    ),
});
