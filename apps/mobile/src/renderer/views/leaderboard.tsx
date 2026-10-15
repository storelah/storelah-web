// leaderboard: the stub card until its native view lands; typed by its config and the data the server sends for it.
import type { ComponentDataByType } from "@storelah/shared/records/component-data";
import type { ConfigOf } from "@storelah/shared/registry/components";

import { StubCard } from "./stub";
import { defineView, type RenderCtx, type ViewProps } from "./view";

function LeaderboardView({ data, ctx }: ViewProps<ConfigOf<"leaderboard">, ComponentDataByType["leaderboard"]>) {
  return <StubCard type="leaderboard" ctx={ctx as RenderCtx<unknown>} glance={data[0]?.label ?? null} />;
}

export const leaderboardView = defineView("leaderboard", {
  skeleton: () => ({ lines: 5 }),
  Render: LeaderboardView,
});
