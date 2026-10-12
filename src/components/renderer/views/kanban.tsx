/** kanban: the top cards per column, and each column's sum when `sumField` is set. */
import { groupedRows, seriesData, type RowGroup } from "@/lib/records";
import { KANBAN_DEFAULTS } from "@/lib/registry/components";
import { previewKanban } from "@/lib/templates/preview-data";
import { cardFill } from "../color-card";
import { KanbanComponent } from "../KanbanComponent";
import { byValue } from "./choices";
import { defineView } from "./view";

export const kanbanView = defineView<"kanban", { groups: RowGroup[]; sums?: Record<string, number> }>("kanban", {
  skeleton: () => ({ lines: 5, wide: true }),
  load: async ({ tenantId, col, config, filters }) => {
    const sumField = config.sumField ? col.fields.find((f) => f.key === config.sumField) : undefined;
    const [groups, sums] = await Promise.all([
      groupedRows(tenantId, col, { groupField: config.groupField, perGroup: config.perColumn ?? KANBAN_DEFAULTS.perColumn, order: config.order }, filters),
      sumField
        ? seriesData(tenantId, col, { x: { field: config.groupField, bucket: "value" }, y: { aggregate: "sum", field: sumField.key }, order: "choice" }, filters)
        : Promise.resolve(null),
    ]);
    return { groups, sums: sums ? byValue(col, config.groupField, sums) : undefined };
  },
  preview: ({ table, config }) => previewKanban(table, config),
  render: ({ groups, sums }, { title, config, colors, field }) => (
    <KanbanComponent
      title={title}
      groups={groups}
      sums={sums}
      titleField={field(config.titleField)}
      subtitleField={field(config.subtitleField)}
      amountField={field(config.amountField)}
      dateField={field(config.dateField)}
      sumField={field(config.sumField)}
      fill={cardFill(config.card, colors)}
    />
  ),
});
