/** leaderboard: the top groups by the aggregate. */
import { leaderboardData } from "@/lib/metrics-data";
import type { SeriesPoint } from "@/lib/records";
import { LeaderboardComponent } from "../LeaderboardComponent";
import { defineView } from "./view";

export const leaderboardView = defineView<"leaderboard", SeriesPoint[]>("leaderboard", {
  skeleton: () => ({ lines: 5 }),
  load: ({ tenantId, col, config, filters }) => leaderboardData(tenantId, col, config, filters),
  render: (points, { title, config, colors, field }) => (
    <LeaderboardComponent title={title} config={config} points={points} field={config.aggregate !== "count" ? field(config.field) : undefined} colors={colors} />
  ),
});
