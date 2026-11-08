// daily_bars: the last few days as bars, today last and labelled "Today". With a `limit` (a monthly budget) the corner
// says what a day may take ("RM 97/day"), a dotted line marks it and the bars over it turn red. Days without entries
// are stubs; days without anything at all are "Nothing yet".
import { WEEKDAYS } from "@storelah/shared/format";
import { dailyLimit, lastDays } from "@storelah/shared/widgets/derive";

import { BarChart, StatCard, StatusNote } from "../../blocks";
import { fmtFor } from "../format";
import { byOf, type KindProps } from "./types";

/** "Thu" for a YYYY-MM-DD day. */
const weekday = (day: string) => WEEKDAYS[new Date(`${day}T00:00:00Z`).getUTCDay()];

export function DailyBarsKind({ cfg, data, ctx, look, title }: KindProps<"daily_bars">) {
  const fmt = fmtFor(byOf(cfg) === "count" ? undefined : ctx.field(cfg.field));
  const days = lastDays(ctx.today, cfg.days ?? 7, data.days, byOf(cfg));
  const perDay = cfg.limit ? dailyLimit(cfg.limit, ctx.today) : null;
  const labels = days.map((d) => (d.today ? "Today" : weekday(d.day)));
  const spoken = days.map(({ value }, i) => `${labels[i]} ${fmt.full(value)}`).join(", ");
  return (
    <StatCard
      title={title}
      status={
        cfg.status === "per_day_limit" && perDay != null ? <StatusNote text={`${fmt.whole(perDay)}/day`} /> : null
      }
      bare={look.bare}
      testID={`widget-${ctx.componentId}`}
    >
      <BarChart
        values={days.map(({ value }) => value)}
        labels={labels}
        todayIndex={days.findIndex((d) => d.today)}
        limit={perDay}
        highlight={perDay != null ? "over_limit" : "none"}
        valueLabels={look.valueLabels}
        format={fmt.bare}
        height={look.height ?? 72}
        accessibilityLabel={`${title}: ${spoken}`}
      />
    </StatCard>
  );
}
