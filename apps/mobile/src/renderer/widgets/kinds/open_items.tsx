// open_items: what is left to do. The corner says how many are overdue (red, only when some are), the figure how many
// are left (" left" in grey), and the next few follow, overdue first, each with a tick box and its due day or time
// ("Yesterday" in red, "9:00", "Today"). Ticking one completes it. The figure counts every open one (openLeft: the
// server's total, past the rows it sends); with none open it says "All done" once the table has any to-do, else
// "Nothing yet".
import { View } from "react-native";

import { dueText, openItems, openLeft } from "@storelah/shared/widgets/derive";

import { useNow } from "@/lib/now";

import { StatCard, StatusBadge, TaskRow } from "../../blocks";
import { itemTitle } from "../lines";
import { useTick } from "../useTick";
import type { KindProps } from "./types";

export function OpenItemsKind({ cfg, data, ctx, look, title }: KindProps<"open_items">) {
  const clock = useNow();
  const now = ctx.now ?? clock;
  const { tick, marking } = useTick(cfg, ctx.col);
  const { overdue, next } = openItems(data.items, ctx.today);
  const shown = next.slice(0, look.rows ?? 3);
  return (
    <StatCard
      title={title}
      status={cfg.status === "overdue" && overdue > 0 ? <StatusBadge label={`${overdue} overdue`} tone="bad" /> : null}
      value={String(openLeft(data))}
      unit={look.unit}
      empty={shown.length === 0}
      emptyText={data.any ? "All done" : undefined}
      bare={look.bare}
      tight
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
              toggle={{ pendingLabel: marking }}
              slideOut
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
