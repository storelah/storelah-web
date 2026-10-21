// group_share: the largest groups as horizontal bars (a month's spend by category), each with its amount and its grey
// share; bar length against the largest.
import { groupShare } from "@storelah/shared/widgets/derive";

import { CategoryBars, StatCard } from "../../blocks";
import { fmtFor, valueText } from "../format";
import { byOf, type KindProps } from "./types";

export function GroupShareKind({ cfg, data, ctx, look, title }: KindProps<"group_share">) {
  const fmt = fmtFor(byOf(cfg) === "count" ? undefined : ctx.field(cfg.field));
  const groupField = ctx.field(cfg.groupBy);
  const items = groupShare(data.groups, look.rows ?? 4).map(({ label, value, share, ratio }) => ({
    label: valueText(label, groupField) || label,
    amount: fmt.whole(value),
    share,
    ratio,
  }));
  return (
    <StatCard title={title} empty={items.length === 0 || data.total === 0} bare={look.bare} testID={`widget-${ctx.componentId}`}>
      <CategoryBars items={items} />
    </StatCard>
  );
}
