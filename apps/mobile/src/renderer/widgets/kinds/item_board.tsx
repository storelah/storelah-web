// item_board: every to-do, by when it is due. A segmented control picks To do or Done; To do holds Today (the overdue
// ones rolled in first, each "from Tue" in grey, never a red count), This week, Later and No date, each section with
// its heading and count over plain rows parted by hairlines: a tick box, the title and when. Ticking one completes it
// (or, under Done, opens it again).
import { useState } from "react";
import { StyleSheet, View } from "react-native";

import {
  boardEmptyText,
  boardSections,
  dueText,
  rolledDueText,
  type BoardSectionKey,
  type BoardSegment,
} from "@storelah/shared/widgets/derive";

import { useNow } from "@/lib/now";
import { WIDGET } from "@/ui/tokens";

import { EmptyLine, Segmented, SectionHeader, StatCard, TaskRow } from "../../blocks";
import { itemTitle } from "../lines";
import { useTick } from "../useTick";
import type { KindProps } from "./types";

const SEGMENTS: { value: BoardSegment; label: string }[] = [
  { value: "open", label: "To do" },
  { value: "done", label: "Done" },
];

const SECTION_LABEL: Record<BoardSectionKey, string> = {
  today: "Today",
  week: "This week",
  later: "Later",
  undated: "No date",
  done: "Done",
};

export function ItemBoardKind({ cfg, data, ctx, look, title }: KindProps<"item_board">) {
  const clock = useNow();
  const now = ctx.now ?? clock;
  const { tick, marking } = useTick(cfg, ctx.col);
  const [segment, setSegment] = useState<BoardSegment>("open");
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
              <SectionHeader label={SECTION_LABEL[s.key]} count={s.count} countTone="ink2" />
              <View accessibilityRole="list" testID={`board-${s.key}`}>
                {items.map((item, i) => {
                  // Under "Today" the heading says the day: an earlier one says where it came from, a timed one its time.
                  const due =
                    item.done || !item.due
                      ? null
                      : s.key === "today"
                        ? rolledDueText(now, { date: item.due, time: item.time })
                        : dueText(now, { date: item.due, time: item.time });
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
