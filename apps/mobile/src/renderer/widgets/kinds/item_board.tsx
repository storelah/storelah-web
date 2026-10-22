// item_board: every to-do, by when it is due. A segmented control picks Today (overdue, today), Upcoming (tomorrow,
// later) or Done; each section has its heading and count ("Overdue (1)" with the count in red) over plain rows parted
// by hairlines: a tick box, the title and its time. Ticking one completes it (or, under Done, opens it again).
import { useState } from "react";
import { StyleSheet, View } from "react-native";

import { boardEmptyText, boardSections, clockTime, dueText, type BoardSectionKey } from "@storelah/shared/widgets/derive";

import { useNow } from "@/lib/now";
import { WIDGET } from "@/ui/tokens";

import { EmptyLine, Segmented, SectionHeader, StatCard, TaskRow } from "../../blocks";
import { itemTitle } from "../lines";
import { useTick } from "../useTick";
import type { KindProps } from "./types";

type Segment = "today" | "upcoming" | "done";

const SEGMENTS: { value: Segment; label: string }[] = [
  { value: "today", label: "Today" },
  { value: "upcoming", label: "Upcoming" },
  { value: "done", label: "Done" },
];

const SECTION_LABEL: Record<BoardSectionKey, string> = {
  overdue: "Overdue",
  today: "Today",
  tomorrow: "Tomorrow",
  later: "Later",
  done: "Done",
};

export function ItemBoardKind({ cfg, data, ctx, look, title }: KindProps<"item_board">) {
  const clock = useNow();
  const now = ctx.now ?? clock;
  const { tick, marking } = useTick(cfg, ctx.col);
  const [segment, setSegment] = useState<Segment>("today");
  const sections = boardSections(data.items, segment, ctx.today);
  const size = look.bare ? "page" : "card";
  const body = (
    <View style={styles.board} testID={`widget-${ctx.componentId}-board`}>
      <Segmented options={SEGMENTS} value={segment} onChange={setSegment} testID="board-segments" />
      {sections.length === 0 ? (
        <View style={styles.section}>
          <EmptyLine text={boardEmptyText(data, segment)} />
        </View>
      ) : (
        sections.map((s) => {
          const items = s.items.slice(0, look.rows ?? s.items.length);
          return (
            <View key={s.key} style={styles.section}>
              <SectionHeader label={SECTION_LABEL[s.key]} count={s.count} countTone={s.key === "overdue" ? "bad" : "ink2"} />
              <View accessibilityRole="list" testID={`board-${s.key}`}>
                {items.map((item, i) => {
                  // Under "Tomorrow" the heading already says the day: a timed one shows its time ("9:30").
                  const due =
                    s.key === "tomorrow" && item.time
                      ? { label: clockTime(item.time), tone: "neutral" as const }
                      : !item.done && item.due
                        ? dueText(now, { date: item.due, time: item.time })
                        : null;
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
                      size={size}
                      divider={i < items.length - 1}
                      testID={`task-${item.id}`}
                    />
                  );
                })}
              </View>
            </View>
          );
        })
      )}
    </View>
  );
  if (look.bare) return <View testID={`widget-${ctx.componentId}`}>{body}</View>;
  return (
    <StatCard title={title} testID={`widget-${ctx.componentId}`}>
      {body}
    </StatCard>
  );
}

// The page's gap before each section (its head adds its own step above it), as between the page's cards.
const styles = StyleSheet.create({ board: { gap: 0 }, section: { marginTop: WIDGET.section.groupGap } });
