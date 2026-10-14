/**
 * table: the first page and the total, and the entries still being filled in (pendingEntries; not under page filters,
 * which they cannot be checked against yet); later pages come from the rows endpoint, with the same page filters.
 */
import { pageFilterParams, PAGE_FILTER_PARAM } from "@/lib/page-filters";
import { pendingEntries, type PendingEntry } from "@/lib/apps";
import { countRecords, tablePage, type TablePage } from "@/lib/records";
import { previewTable } from "@/lib/templates/preview-data";
import { TableComponent } from "../TableComponent";
import { defineView } from "./view";

export const tableView = defineView<"table", { initial: TablePage; total: number; pending?: PendingEntry[] }>("table", {
  skeleton: () => ({ lines: 5, wide: true }),
  load: async ({ tenantId, col, config, filters }) => {
    const [initial, total, pending] = await Promise.all([tablePage(tenantId, col, config, null, filters), countRecords(tenantId, col.id, filters), filters?.length ? undefined : pendingEntries(tenantId, col.id)]);
    return { initial, total, pending };
  },
  preview: ({ table, config }) => previewTable(table, config),
  render: ({ initial, total, pending }, { title, config, col, live }) => {
    // Later pages come from the rows endpoint, which applies the same filters when they ride along in its URL.
    const query = live ? new URLSearchParams(pageFilterParams(live.filters).map((v) => [PAGE_FILTER_PARAM, v])).toString() : "";
    const rowsUrl = live && query ? `/api/components/${live.componentId}/rows?${query}` : undefined;
    return <TableComponent componentId={live?.componentId} rowsUrl={rowsUrl} title={title} config={config} collection={col} initial={initial} total={total} filling={pending} addForm={live?.addForm} />;
  },
});
