// streak: the stub card until its native view lands; typed by its config and the data the server sends for it.
import type { ComponentDataByType } from "@storelah/shared/records/component-data";
import type { ConfigOf } from "@storelah/shared/registry/components";

import { StubCard } from "./stub";
import { defineView, type RenderCtx, type ViewProps } from "./view";

function StreakView({ data, ctx }: ViewProps<ConfigOf<"streak">, ComponentDataByType["streak"]>) {
  return (
    <StubCard
      type="streak"
      ctx={ctx as RenderCtx<unknown>}
      glance={`${data.streak.current} ${data.streak.current === 1 ? "day" : "days"}`}
    />
  );
}

export const streakView = defineView("streak", {
  skeleton: () => ({ lines: 2 }),
  Render: StreakView,
});
