// goal: the stub card until its native view lands; typed by its config and the data the server sends for it.
import { shortNumber } from "@storelah/shared/format";
import type { ComponentDataByType } from "@storelah/shared/records/component-data";
import type { ConfigOf } from "@storelah/shared/registry/components";

import { StubCard } from "./stub";
import { defineView, type RenderCtx, type ViewProps } from "./view";

function GoalView({ data: { value }, ctx }: ViewProps<ConfigOf<"goal">, ComponentDataByType["goal"]>) {
  return <StubCard type="goal" ctx={ctx as RenderCtx<unknown>} glance={shortNumber(value).short} />;
}

export const goalView = defineView("goal", {
  skeleton: () => ({ lines: 2 }),
  Render: GoalView,
});
