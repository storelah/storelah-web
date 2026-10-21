// open_items: what is left to do. The corner says how many are overdue (red, only when some are), the figure how many
// are left (" left" in grey), and the next few follow, overdue first, each with a tick box and its due day or time
// ("Yesterday" in red, "9:00", "Today"). Ticking one completes it.
import { View } from "react-native";

import { dueText, openItems } from "@storelah/shared/widgets/derive";

import { useNow } from "@/lib/now";

import { StatCard, StatusBadge, TaskRow } from "../../blocks";
import { itemTitle } from "../lines";
import { useTick } from "../useTick";
import type { KindProps } from "./types";

export function OpenItemsKind({ cfg, data, ctx, look, title }: KindProps<"open_items">) {
  const clock = useNow();
  const now = ctx.now ?? clock;
  const tick = useTick(cfg, ctx.col.id);
  const { left, overdue, next } = openItems(data.items, ctx.today);
  const shown = next.slice(0, look.rows ?? 3);
  return (
    <StatCard
      title={title}
      status={cfg.status === "overdue" && overdue > 0 ? <StatusBadge label={`${overdue} overdue`} tone="bad" /> : null}
      value={String(left)}
      unit={look.unit}
      empty={shown.length === 0}
      emptyText={data.items.length > 0 ? "All done" : undefined}
      bare={look.bare}
      testID={`widget-${ctx.componentId}`}
    >
      <View accessibilityRole="list">
        {shown.map((item, i) => {
          const due = item.due ? dueText(now, { date: item.due, time: item.time }) : null;
          return (
            <TaskRow
              key={item.id}
              title={itemTitle(item, cfg, ctx.col)}
              due={due ?? undefined}
              dueStyle="text"
              done={item.done}
              onToggle={tick ? () => tick(item) : undefined}
              size="card"
              divider={i < shown.length - 1}
              testID={`task-${item.id}`}
            />
          );
        })}
      </View>
    </StatCard>
  );
}
