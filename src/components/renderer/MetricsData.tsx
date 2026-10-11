/**
 * The server halves of the number components: each runs its own query (src/lib/metrics-data.ts, with the page
 * filters on its collection) and draws its component. Renderer.tsx puts each behind its own Suspense boundary.
 * A failed query becomes an error card for that component only, through Renderer's `load`.
 */
import type { CollectionWithFields } from "@/lib/apps";
import { goalData, leaderboardData, streakData, summaryData } from "@/lib/metrics-data";
import type { SummaryCardConfig } from "@/lib/registry/components";
import type { GoalConfig, LeaderboardConfig, StreakConfig, SummaryCompareConfig } from "@/lib/registry/metrics";
import { load, type DataProps } from "./Renderer";
import { GoalComponent } from "./GoalComponent";
import { LeaderboardComponent } from "./LeaderboardComponent";
import { StreakComponent } from "./StreakComponent";
import { SummaryCard } from "./SummaryCard";

/** The aggregated field of a count / sum / avg, for money or a unit; none for a count. */
const fieldOf = (col: CollectionWithFields, cfg: { aggregate: string; field?: string }) =>
  cfg.aggregate !== "count" && cfg.field ? col.fields.find((f) => f.key === cfg.field) : undefined;

export function GoalData({ tenantId, col, comp, config, filters, colors }: DataProps<GoalConfig> & { colors?: string[] }) {
  return load(
    comp.title,
    () => goalData(tenantId, col, config, filters),
    ({ value, pace }) => <GoalComponent title={comp.title} config={config} value={value} pace={pace} field={fieldOf(col, config)} colors={colors} />,
  );
}

export function StreakData({ tenantId, col, comp, config, filters, colors }: DataProps<StreakConfig> & { colors?: string[] }) {
  const field = config.field ? col.fields.find((f) => f.key === config.field) : undefined;
  return load(
    comp.title,
    () => streakData(tenantId, col, config, filters),
    ({ streak, days, today }) => <StreakComponent title={comp.title} config={config} streak={streak} days={days} today={today} field={field} colors={colors} />,
  );
}

export function LeaderboardData({ tenantId, col, comp, config, filters, colors }: DataProps<LeaderboardConfig> & { colors?: string[] }) {
  return load(
    comp.title,
    () => leaderboardData(tenantId, col, config, filters),
    (points) => <LeaderboardComponent title={comp.title} config={config} points={points} field={fieldOf(col, config)} colors={colors} />,
  );
}

/** summary_card@1, with the optional `compare: "previous"`. */
export function SummaryCardCompareData({ tenantId, col, comp, config, filters, colors }: DataProps<SummaryCardConfig & SummaryCompareConfig> & { colors?: string[] }) {
  const field = config.field ? col.fields.find((f) => f.key === config.field) : undefined;
  return load(
    comp.title,
    () => summaryData(tenantId, col, config, filters),
    ({ value, previous }) => <SummaryCard title={comp.title} config={config} value={value} previous={previous} field={field} colors={colors} />,
  );
}
