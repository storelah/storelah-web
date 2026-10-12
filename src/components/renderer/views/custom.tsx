/** custom: a designed view's named queries; a thumb leaves out its chart blocks (ECharts). */
import { customData, type CustomResult } from "@/lib/records";
import { previewCustom } from "@/lib/templates/preview-data";
import { CustomComponent } from "../CustomComponent";
import { RemoveComponentButton } from "../RemoveComponentButton";
import { defineView } from "./view";

export const customView = defineView<"custom", Record<string, CustomResult>>("custom", {
  skeleton: (config) => ({ lines: 4, wide: config.wide }),
  load: ({ tenantId, col, config, filters }) => customData(tenantId, col, config.queries, filters),
  preview: ({ table, config, today }) => previewCustom(table, config.queries, today),
  render: (data, { mode, title, config, col, colors, live }) => {
    const shown = mode === "thumb" ? { ...config, blocks: config.blocks.filter((b) => b.type !== "chart") } : config;
    const actions = live ? <RemoveComponentButton id={live.componentId} title={title} /> : undefined;
    return <CustomComponent title={title} actions={actions} config={shown} collection={col} data={data} colors={colors} />;
  },
});
