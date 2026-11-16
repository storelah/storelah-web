// table (web TableComponent.tsx without a delete URL): a table component's columns over the entries the server sent
// with the page's data (its first page and total), more pages from GET /api/components/[id]/rows under the same page
// filters, and the collection's form behind "Add Entry" when the app has one. Rows are not selectable here: deleting
// lives in "My data". Entries still being filled in draw no row (`poc.html` v70: no loading row in any list; the
// capture card says how far a capture has got).
import { useMemo } from "react";

import type { ComponentDataByType } from "@storelah/shared/records/component-data";
import type { ConfigOf } from "@storelah/shared/registry/components";

import { flattenRows, useComponentRows } from "@/lib/api/queries/rows";

import { DataTable } from "../DataTable";
import { defineView, type Field, type ViewProps } from "./view";

function TableView({ data, ctx }: ViewProps<ConfigOf<"table">, ComponentDataByType["table"]>) {
  const { config, col } = ctx;
  const query = useComponentRows(ctx.componentId, ctx.f, data.initial);
  const rows = flattenRows(query.data);
  const fields = useMemo(
    () => config.columns.map((k) => col.fields.find((f) => f.key === k)).filter((f): f is Field => f !== undefined),
    [config.columns, col.fields],
  );
  return (
    <DataTable
      title={ctx.title}
      col={col}
      fields={fields}
      rows={rows}
      total={data.total}
      addForm={ctx.addForm}
      today={ctx.today}
      error={query.isFetchNextPageError ? "More entries did not load. Try again." : null}
      hasMore={query.hasNextPage}
      loadingMore={query.isFetchingNextPage}
      onLoadMore={() => void query.fetchNextPage()}
      testID={`card-${ctx.componentId}`}
    />
  );
}

export const tableView = defineView("table", {
  skeleton: () => ({ lines: 5, wide: true }),
  Render: TableView,
});
