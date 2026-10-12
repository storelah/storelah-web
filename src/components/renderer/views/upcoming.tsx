/** upcoming: due and overdue entries, soonest first, with a second line when `subtitleField` is set. */
import { upcomingRows } from "@/lib/records";
import { fieldValuesById } from "@/lib/records-lists";
import { UPCOMING_DEFAULTS } from "@/lib/registry/components";
import { previewUpcoming } from "@/lib/templates/preview-data";
import { cardFill } from "../color-card";
import { UpcomingComponent, type UpcomingItem } from "../UpcomingComponent";
import { defineView } from "./view";

export const upcomingView = defineView<"upcoming", UpcomingItem[]>("upcoming", {
  skeleton: () => ({ lines: 5 }),
  load: async ({ tenantId, col, config, filters }) => {
    const rows = await upcomingRows(
      tenantId,
      col,
      {
        dateField: config.dateField,
        titleField: config.titleField,
        statusField: config.statusField,
        doneValue: config.doneValue,
        overdueDays: config.overdueDays ?? UPCOMING_DEFAULTS.overdueDays,
        limit: config.limit ?? UPCOMING_DEFAULTS.limit,
      },
      filters,
    );
    const subtitle = config.subtitleField ? col.fields.find((f) => f.key === config.subtitleField) : undefined;
    if (!subtitle) return rows;
    const subs = await fieldValuesById(tenantId, col, rows.map((r) => r.id), subtitle.key);
    return rows.map((r) => ({ ...r, subtitle: subs.get(r.id) }));
  },
  preview: ({ table, config, today }) => previewUpcoming(table, config, today),
  render: (rows, { title, config, today, colors, field }) => (
    <UpcomingComponent
      title={title}
      today={today}
      rows={rows}
      titleField={field(config.titleField)}
      subtitleField={field(config.subtitleField)}
      statusField={field(config.statusField)}
      allDone={config.doneValue != null}
      fill={cardFill(config.card, colors)}
    />
  ),
});
