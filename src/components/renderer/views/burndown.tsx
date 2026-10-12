/** burndown: spending per day over the period; a thumb draws the running total as a line. */
import { addLocalDays } from "@/lib/format";
import type { DayBucket, DayRange, SeriesPoint } from "@/lib/records";
import { burndownDays, burndownRange } from "@/lib/records-charts";
import { previewBurndown } from "@/lib/templates/preview-data";
import { ThumbChart } from "@/components/templates/ThumbChart";
import { BurndownComponent } from "../BurndownComponent";
import { cardFill } from "../color-card";
import { defineView } from "./view";

export const burndownView = defineView<"burndown", { range: DayRange; days: DayBucket[] }>("burndown", {
  skeleton: () => ({ lines: 4 }),
  load: async ({ tenantId, col, config, filters }) => ({ range: burndownRange(config), days: await burndownDays(tenantId, col, config, filters) }),
  preview: ({ table, config, today }) => previewBurndown(table, config, today),
  render: ({ range, days }, { mode, title, config, today, colors, field }) => {
    if (mode === "thumb") {
      const byDay = new Map(days.map((d) => [d.day, d.value]));
      let total = 0;
      const points: SeriesPoint[] = [];
      for (let day = range.from; day < range.to && day <= today; day = addLocalDays(day, 1)) points.push({ label: day, value: (total += byDay.get(day) ?? 0) });
      return <ThumbChart title={title} kind="line" series={points} fill={cardFill(config.card, colors)} colors={colors} />;
    }
    return <BurndownComponent title={title} config={config} range={range} today={today} days={days} colors={colors} field={field(config.field)} />;
  },
});
