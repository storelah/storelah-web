// upcoming: the stub card until its native view lands; typed by its config and the data the server sends for it.
import type { ComponentDataByType } from "@storelah/shared/records/component-data";
import type { ConfigOf } from "@storelah/shared/registry/components";

import { StubCard } from "./stub";
import { defineView, type RenderCtx, type ViewProps } from "./view";

function UpcomingView({ data, ctx }: ViewProps<ConfigOf<"upcoming">, ComponentDataByType["upcoming"]>) {
  return (
    <StubCard
      type="upcoming"
      ctx={ctx as RenderCtx<unknown>}
      glance={data.length === 0 ? null : `${data.length} coming up`}
    />
  );
}

export const upcomingView = defineView("upcoming", {
  skeleton: () => ({ lines: 5 }),
  Render: UpcomingView,
});
