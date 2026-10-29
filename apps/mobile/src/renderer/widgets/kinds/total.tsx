// total: one figure over a period ("RM 1,284" spent this month), the trend against the period before in the corner,
// and with a `limit` the progress bar toward it; on the page, the grey line under it ("of RM 3,000 · RM 1,716 left · 10
// days left"), never on Home, where the bar alone says it. An empty period (widgetIsEmpty, as the web's card reads it) keeps its real zero but says "Nothing yet" in place
// of the bar, with or without a limit.
import { budgetProgress, daysLeft, widgetIsEmpty } from "@storelah/shared/widgets/derive";

import { ProgressBar, StatCard, TrendIndicator, trendSpoken } from "../../blocks";
import { fmtFor } from "../format";
import type { KindProps } from "./types";

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

export function TotalKind({ cfg, data, ctx, look, title, on }: KindProps<"total">) {
  const { value, previous, range } = data;
  const fmt = fmtFor(cfg.aggregate === "count" ? undefined : ctx.field(cfg.field));
  const limit = cfg.limit;
  const progress = limit ? budgetProgress(value, limit) : null;
  // Home's glance has no line under the bar: the bar already draws the share of the limit (one fact, once).
  const caption = (on === "home" ? [] : (look.caption ?? []))
    .map((part) => {
      if (part === "days_left") return `${plural(daysLeft(ctx.today, range), "day")} left`;
      if (!progress || !limit) return null;
      if (part === "of_limit") return `of ${fmt.whole(limit)}`;
      return progress.over ? `${fmt.whole(progress.overBy)} over` : `${fmt.whole(progress.left)} left`;
    })
    .filter(Boolean)
    .join(" · ");
  const trend =
    cfg.status === "trend" && cfg.compare === "previous" ? (
      <TrendIndicator
        current={value}
        previous={previous}
        goodDirection={cfg.goodDirection}
        label={(t) => `${trendSpoken(t)} on the period before`}
      />
    ) : null;
  return (
    <StatCard
      title={title}
      status={trend}
      value={fmt.whole(value)}
      valueFull={fmt.full(value)}
      unit={look.unit}
      empty={widgetIsEmpty(cfg, data)}
      subtitle={caption || undefined}
      bare={look.bare}
      testID={`widget-${ctx.componentId}`}
    >
      {progress && limit ? <ProgressBar value={value} max={limit} tone={progress.over ? "bad" : "ink"} /> : null}
    </StatCard>
  );
}
