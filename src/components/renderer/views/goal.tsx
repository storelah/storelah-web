/** goal: the figure so far and where an even pace would have it; a thumb draws a gauge as a ring (no canvas). */
import { goalData, type GoalData } from "@/lib/metrics-data";
import { previewGoal } from "@/lib/templates/preview-data";
import { GoalComponent } from "../GoalComponent";
import { defineView } from "./view";

export const goalView = defineView<"goal", GoalData>("goal", {
  skeleton: () => ({ lines: 2 }),
  load: ({ tenantId, col, config, filters }) => goalData(tenantId, col, config, filters),
  preview: ({ table, config, today }) => previewGoal(table, config, today),
  render: ({ value, pace }, { mode, title, config, colors, field }) => {
    // The gauge is an ECharts canvas: a thumb draws the ring instead.
    const shown = mode === "thumb" && config.style === "gauge" ? { ...config, style: "ring" as const } : config;
    return <GoalComponent title={title} config={shown} value={value} pace={pace} field={config.aggregate !== "count" ? field(config.field) : undefined} colors={colors} />;
  },
});
