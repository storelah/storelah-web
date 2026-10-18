/** streak: the current and best run, and the last days as dots. */
import { streakData, type StreakData } from "@/lib/metrics-data";
import { StreakComponent } from "../StreakComponent";
import { defineView } from "./view";

export const streakView = defineView<"streak", StreakData>("streak", {
  skeleton: () => ({ lines: 2 }),
  load: ({ tenantId, col, config, filters }) => streakData(tenantId, col, config, filters),
  render: ({ streak, days, today }, { title, config, colors, field }) => (
    <StreakComponent title={title} config={config} streak={streak} days={days} today={today} field={field(config.field)} colors={colors} />
  ),
});
