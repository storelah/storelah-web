// progress: one group's figure over the weeks as a line (a lift's heaviest set each week), the latest week's figure as
// the card's own with the detail of the entry that set it after it in grey ("55 kg × 8"). The group with the most
// entries is drawn first; on the page a row of chips switches among the most-logged ones (at most five), on Home the
// corner names the group drawn. The line's peak is the best there was: nothing else repeats it.
import { useState } from "react";

import { formatDate } from "@storelah/shared/format";
import { periodRange } from "@storelah/shared/records/shape";
import { progressPoints } from "@storelah/shared/widgets/derive";

import { ChoiceChips, LineChart, StatCard, StatusNote } from "../../blocks";
import { fmtFor, valueText } from "../format";
import { byOf, type KindProps } from "./types";

export function ProgressKind({ cfg, data, ctx, look, title, on }: KindProps<"progress">) {
  const [chosen, setChosen] = useState<string | null>(null);
  const fmt = fmtFor(byOf(cfg) === "count" ? undefined : ctx.field(cfg.field));
  const groupField = ctx.field(cfg.groupBy);
  const name = (group: string) => valueText(group, groupField) || group;
  const line = data.lines.find((l) => l.group === chosen) ?? data.lines[0];
  const points = line ? progressPoints(line, ctx.today, look.weeks ?? 12) : [];
  const values = points.map(({ value }) => value);
  const latest = points[points.length - 1];
  const last = values[values.length - 1];
  const detail = latest?.detail != null ? ` × ${valueText(latest.detail, ctx.field(cfg.detailField))}` : undefined;
  const chooser = on === "page" && data.lines.length > 1;
  const thisWeek = periodRange("week", 0, ctx.today)?.from;
  const week = (day: string) =>
    day === thisWeek ? "This week" : formatDate(day, day.slice(0, 4) !== ctx.today.slice(0, 4));
  const best = values.length ? Math.max(...values) : 0;
  return (
    <StatCard
      title={title}
      status={!chooser && line ? <StatusNote text={name(line.group)} /> : null}
      value={latest ? fmt.full(last) : undefined}
      unit={detail}
      empty={points.length === 0}
      bare={look.bare}
      testID={`widget-${ctx.componentId}`}
    >
      {chooser ? (
        <ChoiceChips
          options={data.lines.map((l) => ({ value: l.group, label: name(l.group) }))}
          value={line?.group ?? ""}
          onChange={setChosen}
          accessibilityLabel={`${title}: which one`}
          testID="progress-choices"
        />
      ) : null}
      <LineChart
        values={values}
        labels={{ first: points[0] ? week(points[0].week) : "", last: latest ? week(latest.week) : "" }}
        height={look.height ?? 56}
        accessibilityLabel={
          line && latest
            ? `${title}, ${name(line.group)}: ${fmt.full(last)}${detail ?? ""} lately, ${fmt.full(best)} at best`
            : title
        }
      />
    </StatCard>
  );
}
