// top_values: the best value of each group, highest first (a lift's heaviest weight): the group's name, the day it was
// reached in grey and the value at the end, with a green ↗ when it was reached lately (`recentDays`).
import { View } from "react-native";

import { formatDate } from "@storelah/shared/format";
import { personalBests } from "@storelah/shared/widgets/derive";

import { EntryRow, StatCard } from "../../blocks";
import { fmtFor, valueText } from "../format";
import type { KindProps } from "./types";

export function TopValuesKind({ cfg, data, ctx, look, title }: KindProps<"top_values">) {
  const fmt = fmtFor(ctx.field(cfg.field));
  const groupField = ctx.field(cfg.groupBy);
  const bests = personalBests(data.tops, { today: ctx.today, limit: look.rows ?? 3, recentDays: cfg.recentDays });
  return (
    <StatCard title={title} empty={bests.length === 0} bare={look.bare} tight testID={`widget-${ctx.componentId}`}>
      <View accessibilityRole="list">
        {bests.map(({ group, day, value, recent }, i) => (
          <EntryRow
            key={group}
            title={valueText(group, groupField) || group}
            meta={formatDate(day, false)}
            trailing={fmt.full(value)}
            trailingIcon={recent ? "trendUp" : undefined}
            divider={i < bests.length - 1}
            size="card"
            testID={`best-${i}`}
          />
        ))}
      </View>
    </StatCard>
  );
}
