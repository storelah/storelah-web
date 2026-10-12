/** leaderboard: the top groups by the aggregate. */
import { leaderboardData } from "@/lib/metrics-data";
import type { SeriesPoint } from "@/lib/records";
import { previewLeaderboard } from "@/lib/templates/preview-data";
import { LeaderboardComponent } from "../LeaderboardComponent";
import { defineView } from "./view";

export const leaderboardView = defineView<"leaderboard", SeriesPoint[]>("leaderboard", {
  skeleton: () => ({ lines: 5 }),
  load: ({ tenantId, col, config, filters }) => leaderboardData(tenantId, col, config, filters),
  preview: ({ table, config, today }) => previewLeaderboard(table, config, today),
  render: (points, { title, config, colors, field }) => (
    <LeaderboardComponent title={title} config={config} points={points} field={config.aggregate !== "count" ? field(config.field) : undefined} colors={colors} />
  ),
});
