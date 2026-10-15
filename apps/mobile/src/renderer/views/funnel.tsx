// funnel: the stub card until its native view lands; typed by its config and the data the server sends for it.
import type { ComponentDataByType } from "@storelah/shared/records/component-data";
import type { ConfigOf } from "@storelah/shared/registry/components";

import { StubCard } from "./stub";
import { defineView, type RenderCtx, type ViewProps } from "./view";

function FunnelView({ ctx }: ViewProps<ConfigOf<"funnel">, ComponentDataByType["funnel"]>) {
  return <StubCard type="funnel" ctx={ctx as RenderCtx<unknown>} />;
}

export const funnelView = defineView("funnel", {
  skeleton: () => ({ lines: 4 }),
  Render: FunnelView,
});
