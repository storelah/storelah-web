// week_days: this week as seven day circles, Monday to Sunday (a filled circle with a tick for a day with an entry),
// the figure against the weekly goal in days trained ("3 of 4" days: two entries on one day are one circle) and the
// streak in the corner once it reaches `streakMin`: of days, or with week_streak of weeks that reached the goal ("3-week
// streak": a rest day breaks nothing). A table with nothing in it keeps its real zero and says "Nothing yet" in place
// of the circles.
import { streakLabel, weekDays, weekDaysDone } from "@storelah/shared/widgets/derive";

import { DayDots, StatCard, StatusBadge } from "../../blocks";
import type { KindProps } from "./types";

export function WeekDaysKind({ cfg, data, ctx, look, title }: KindProps<"week_days">) {
  const days = weekDays(ctx.today, data.days, "count");
  const done = weekDaysDone(ctx.today, data.days);
  const streak =
    cfg.status === "streak"
      ? streakLabel(data.streak.current, cfg.streakMin ?? 2)
      : cfg.status === "week_streak"
        ? streakLabel(data.weeks?.current ?? 0, cfg.streakMin ?? 2, "week")
        : null;
  return (
    <StatCard
      title={title}
      status={streak ? <StatusBadge label={streak} tone="ok" /> : null}
      value={cfg.goal ? `${done} of ${cfg.goal}` : String(done)}
      unit={look.unit}
      empty={data.streak.lastDay == null && done === 0}
      bare={look.bare}
      testID={`widget-${ctx.componentId}`}
    >
      <DayDots days={days.map(({ label, value, when }) => ({ label, done: value > 0, today: when === "today" }))} />
    </StatCard>
  );
}
