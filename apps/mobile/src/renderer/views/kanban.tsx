// kanban: the stub card until its native view lands; typed by its config and the data the server sends for it.
import type { ComponentDataByType } from "@storelah/shared/records/component-data";
import type { ConfigOf } from "@storelah/shared/registry/components";

import { StubCard } from "./stub";
import { defineView, type RenderCtx, type ViewProps } from "./view";

function KanbanView({ ctx }: ViewProps<ConfigOf<"kanban">, ComponentDataByType["kanban"]>) {
  return <StubCard type="kanban" ctx={ctx as RenderCtx<unknown>} />;
}

export const kanbanView = defineView("kanban", {
  skeleton: () => ({ lines: 5, wide: true }),
  Render: KanbanView,
});
