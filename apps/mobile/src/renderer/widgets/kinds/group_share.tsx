// group_share: the largest groups as horizontal bars (a month's spend by category), each with its amount; bar length
// against the largest draws the share. With `lastEntry` each bar says how long ago its group's last entry was, in grey
// ("Legs  11 days ago"). Ranked by count (the things bought most often) it is a list instead: each group with how
// often it came up under it ("9 times") and what it came to at the end ("RM 25.20"), no bar (the order already ranks).
import { View } from "react-native";

import { agoText, groupShare, timesText } from "@storelah/shared/widgets/derive";

import { CategoryBars, EntryRow, StatCard } from "../../blocks";
import { fmtFor, valueText } from "../format";
import { byOf, type KindProps } from "./types";

export function GroupShareKind({ cfg, data, ctx, look, title }: KindProps<"group_share">) {
  const fmt = fmtFor(byOf(cfg) === "count" ? undefined : ctx.field(cfg.field));
  const groupField = ctx.field(cfg.groupBy);
  const rank = cfg.rank ?? "value";
  const groups = groupShare(data.groups, look.rows ?? 4, rank);
  const label = (g: string) => valueText(g, groupField) || g;
  if (rank === "count") {
    return (
      <StatCard title={title} empty={groups.length === 0} bare={look.bare} tight testID={`widget-${ctx.componentId}`}>
        <View accessibilityRole="list">
          {groups.map(({ label: group, count, value }, i) => (
            <EntryRow
              key={group}
              title={label(group)}
              meta={timesText(count)}
              trailing={fmt.full(value)}
              divider={i < groups.length - 1}
              size="card"
              testID={`group-${i}`}
            />
          ))}
        </View>
      </StatCard>
    );
  }
  const items = groups.map(({ label: g, value, ratio, last }) => ({
    label: label(g),
    amount: fmt.whole(value),
    ratio,
    ...(cfg.lastEntry && last ? { note: agoText(ctx.today, last) } : {}),
  }));
  return (
    <StatCard
      title={title}
      empty={items.length === 0 || data.total === 0}
      bare={look.bare}
      testID={`widget-${ctx.componentId}`}
    >
      <CategoryBars items={items} />
    </StatCard>
  );
}
