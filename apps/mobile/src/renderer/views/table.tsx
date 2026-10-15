// table: the stub card until its native view lands; typed by its config and the data the server sends for it.
import type { ComponentDataByType } from "@storelah/shared/records/component-data";
import type { ConfigOf } from "@storelah/shared/registry/components";

import { StubCard } from "./stub";
import { defineView, type RenderCtx, type ViewProps } from "./view";

function TableView({ data, ctx }: ViewProps<ConfigOf<"table">, ComponentDataByType["table"]>) {
  return (
    <StubCard
      type="table"
      ctx={ctx as RenderCtx<unknown>}
      glance={`${data.total} ${data.total === 1 ? "entry" : "entries"}`}
    />
  );
}

export const tableView = defineView("table", {
  skeleton: () => ({ lines: 5, wide: true }),
  Render: TableView,
});
