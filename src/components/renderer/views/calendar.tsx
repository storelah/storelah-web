/** calendar: this month's days, as an agenda or shaded as a heatmap. */
import { calendarMonth, type CalendarDay } from "@/lib/records";
import { previewCalendar } from "@/lib/templates/preview-data";
import { CalendarComponent } from "../CalendarComponent";
import { defineView } from "./view";

export const calendarView = defineView<"calendar", CalendarDay[]>("calendar", {
  skeleton: () => ({ lines: 4 }),
  load: ({ tenantId, col, config, filters, today }) => calendarMonth(tenantId, col, config, today.slice(0, 7), filters),
  preview: ({ table, config, today }) => previewCalendar(table, config, today),
  render: (days, { title, config, today, colors, field }) => (
    <CalendarComponent title={title} today={today} days={days} titleField={field(config.titleField)} config={config} heatField={field(config.heat?.field)} colors={colors} />
  ),
});
