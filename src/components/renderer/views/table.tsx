/** table: the first page and the total; later pages come from the rows endpoint, with the same page filters. */
import { pageFilterParams, PAGE_FILTER_PARAM } from "@/lib/page-filters";
import { countRecords, tablePage, type TablePage } from "@/lib/records";
import { previewTable } from "@/lib/templates/preview-data";
import { TableComponent } from "../TableComponent";
import { defineView } from "./view";

export const tableView = defineView<"table", { initial: TablePage; total: number }>("table", {
  skeleton: () => ({ lines: 5, wide: true }),
  load: async ({ tenantId, col, config, filters }) => {
    const [initial, total] = await Promise.all([tablePage(tenantId, col, config, null, filters), countRecords(tenantId, col.id, filters)]);
    return { initial, total };
  },
  preview: ({ table, config }) => previewTable(table, config),
  render: ({ initial, total }, { title, config, col, live }) => {
    // Later pages come from the rows endpoint, which applies the same filters when they ride along in its URL.
    const query = live ? new URLSearchParams(pageFilterParams(live.filters).map((v) => [PAGE_FILTER_PARAM, v])).toString() : "";
    const rowsUrl = live && query ? `/api/components/${live.componentId}/rows?${query}` : undefined;
    return <TableComponent componentId={live?.componentId} rowsUrl={rowsUrl} title={title} config={config} collection={col} initial={initial} total={total} addForm={live?.addForm} />;
  },
});
