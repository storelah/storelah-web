// `listCards`: the month's picked date under its grid (`poc.html` tdCalSummary, tdCalCard): "**15th November** to-dos",
// then a white card per list with to-dos that day, its name and how many are still to do on its badge, or "All done",
// opening in place into its rows, one card at a time. "Nothing planned" when the date has none. Nothing shows until a
// date is tapped.
//
// With `in: "sheet"` (revision 8, `poc.html` v88 SHEETS["td-day"], tdLines, tdFree), the date tapped opens in its sheet
// (daySheet.tsx): one list in time order, Work's and Personal's together with no headings, timed ones first and soonest
// first, untimed after them in their list's order (oneList); each a TodoRow's `sheet` line (todo.tsx, `.tl-row`). A
// row opens its preview and coming back shows the sheet again. With none: the empty calendar, "You're
// free today", "You're free tomorrow", "You're free", or for a day gone "Nothing was due"; from today on, "Add a to-do"
// opens the add form on that date.
import { useContext, useState } from "react";
import { Pressable, StyleSheet, View } from "react-native";

import { plainText, type BindScope } from "@storelah/shared/blocks/bind";
import { colonClock } from "@storelah/shared/day-first";
import { daysBetween } from "@storelah/shared/money/ymd";

import { EmptyArt } from "@/ui/EmptyArt";
import { Icon } from "@/ui/Icon";
import { PressableScale } from "@/ui/Pressable";
import { Text } from "@/ui/Text";
import { COLORS, FONTS, SECONDARY_TEXT } from "@/ui/tokens";

import { useBound, useStateValue, useTree, type BlockProps, type TreeNode } from "./bind";
import { DayHead } from "./dayCards";
import { DaySheet, useDaySheet, type Leave } from "./daySheet";
import { ChevronDownGlyph } from "./icons";
import { ListBadge } from "./monthGrid";
import { PageShownContext, PagerStepContext } from "./pager";
import { UNDER_GRID } from "./payCalendar";
import {
  badgeOf,
  fieldWords,
  isDone,
  listsIn,
  listsOn,
  moreOf,
  oneList,
  pickedDay,
  TodoRow,
  TodoRows,
  useReadCol,
  type ListDay,
} from "./todo";

const AFTER_LAYOUT_MS = 60;

export function ListCardsBlock({ node }: BlockProps) {
  if (node.in === "sheet") return <ListsInSheet node={node} />;
  return <InlineLists node={node} />;
}

type Free = { today: string; tomorrow: string; later: string; past: string };

/** A free day's words, by how far it is from today (`poc.html` v88 tdFree). */
export function freeWords(day: string, today: string, free: Free): string {
  const n = daysBetween(today, day);
  return n === 0 ? free.today : n === 1 ? free.tomorrow : n < 0 ? free.past : free.later;
}

/** The date picked, in its sheet while it's open, on the page on show. */
function ListsInSheet({ node }: BlockProps) {
  const scope = useBound(node);
  const { config } = useTree();
  const [stored] = useStateValue(String(node.pick));
  const [open, setOpen] = useDaySheet(String(node.pick));
  const shown = useContext(PageShownContext);
  const day = pickedDay(stored, String(node.pick), scope, config, null);
  if (!shown || !day || open !== day) return null;
  return (
    <DaySheet
      key={day}
      date={day}
      todayWord={String(node.today ?? "Today")}
      onClose={() => setOpen(null)}
      testID="todo-day-sheet"
    >
      {(leave) => <SheetLists node={node} day={day} scope={scope} leave={leave} />}
    </DaySheet>
  );
}

/**
 * A day with no to-dos (`poc.html` v88 tdFree, round 54): the empty calendar's picture over "You're free today" (or
 * tomorrow's, a later day's, "Nothing was due" for a day gone; `empty` with no `free`), and from today on "Add a to-do",
 * the add form with that date set. The day sheet's, and the day under the week's strip (`dayList` bare).
 */
export function FreeDay({ node, day, leave }: { node: TreeNode; day: string; leave: Leave }) {
  const { today, addRow } = useTree();
  const colOf = useReadCol();
  const free = node.free as Free | undefined;
  const words = free ? freeWords(day, today, free) : String(node.empty ?? "");
  const first = listsIn(node)[0];
  const table = first ? colOf(first.days) : undefined;
  const dateField = table?.fields.find((f) => f.type === "date")?.key;
  const canAdd = typeof node.add === "string" && day >= today && !!addRow && !!table && !!dateField;
  return (
    <View style={styles.free} testID="todo-day-free">
      <EmptyArt kind="calendar" width={112} />
      <Text style={styles.freeWords}>{words}</Text>
      {canAdd ? (
        <PressableScale
          onPress={() => leave(() => addRow?.(table.key, { [dateField]: day }))}
          accessibilityRole="button"
          accessibilityLabel={String(node.add)}
          style={styles.add}
          testID="todo-day-add"
        >
          <Icon name="add" size={18} tone="ink" />
          <Text style={styles.addWords}>{String(node.add)}</Text>
        </PressableScale>
      ) : null}
    </View>
  );
}

function SheetLists({ node, day, scope, leave }: BlockProps & { day: string; scope: BindScope; leave: Leave }) {
  const { config, run } = useTree();
  const colOf = useReadCol();
  const lists = listsIn(node);
  const days = listsOn(lists, scope, day);
  const timeField = typeof node.timeField === "string" ? node.timeField : undefined;
  const rows = oneList(days, timeField);
  const more = moreOf(days);
  if (!rows.length) return <FreeDay node={node} day={day} leave={leave} />;
  return (
    <View testID="todo-day-list">
      {rows.map(({ row, list }, i) => (
        <TodoRow
          key={row.id}
          title={fieldWords(colOf(list.days), String(node.titleField), row)}
          sub=""
          time={timeField && typeof row.data[timeField] === "string" ? colonClock(row.data[timeField] as string) : ""}
          badge={badgeOf(node, row)}
          done={isDone(row, config.doneField)}
          line={i > 0}
          padded={false}
          sheet
          onOpen={() => leave(() => run(node.tap, { ...scope, item: row }))}
          onTick={() => run(node.tick, { ...scope, item: row })}
          testID={`todo-${row.id}`}
        />
      ))}
      {more > 0 && typeof node.more === "string" ? (
        <Text style={styles.more}>{plainText(node.more, { ...scope, item: { more } })}</Text>
      ) : null}
    </View>
  );
}

/** Revision 7's and before: the date picked, a card per list under the grid. */
function InlineLists({ node }: BlockProps) {
  const scope = useBound(node);
  const { config } = useTree();
  const [stored] = useStateValue(String(node.pick));
  const day = pickedDay(stored, String(node.pick), scope, config, null);
  // A date picked again opens with its cards closed, so each pick draws them afresh.
  return day ? <DayCards key={day} node={node} day={day} /> : null;
}

function DayCards({ node, day }: BlockProps & { day: string }) {
  const scope = useBound(node);
  const { config, showFoot } = useTree();
  const pager = useContext(PagerStepContext);
  const [open, setOpen] = useState<string | null>(null);
  const days = listsOn(listsIn(node), scope, day).filter((d) => d.rows.length > 0);
  const toggle = (label: string) => {
    if (open === label) {
      setOpen(null);
      return;
    }
    setOpen(label);
    setTimeout(() => showFoot(pager?.growth() ?? 0), AFTER_LAYOUT_MS);
  };
  return (
    <View style={styles.list} testID={node.id}>
      <DayHead text={String(node.head)} scope={{ ...scope, item: { date: day } }} />
      {days.length ? (
        days.map((d) => (
          <ListCard
            key={d.list.label}
            node={node}
            day={d}
            doneField={config.doneField}
            open={open === d.list.label}
            onToggle={() => toggle(d.list.label)}
          />
        ))
      ) : (
        <Text style={styles.quiet} testID={`${node.id}-empty`}>
          {String(node.empty)}
        </Text>
      )}
    </View>
  );
}

function ListCard({
  node,
  day,
  doneField,
  open,
  onToggle,
}: BlockProps & { day: ListDay; doneField: string | undefined; open: boolean; onToggle: () => void }) {
  const scope = useBound(node);
  const left = day.rows.filter((r) => !isDone(r, doneField)).length;
  const { label, tone } = day.list;
  return (
    <View style={styles.card}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`${label}, ${left ? `${left} ${String(node.left)}` : String(node.allDone)}`}
        accessibilityState={{ expanded: open }}
        onPress={onToggle}
        style={styles.head}
        testID={`${node.id}-${label}`}
      >
        <Text style={styles.name} numberOfLines={1}>
          {label}
        </Text>
        <View style={styles.right}>
          <View style={styles.amount}>
            {left ? <ListBadge tone={tone} n={left} ground={COLORS.bg} big /> : null}
            <Text style={styles.words}>{left ? String(node.left) : String(node.allDone)}</Text>
          </View>
          <View style={open ? styles.flipped : null}>
            <ChevronDownGlyph color={COLORS.ink3} />
          </View>
        </View>
      </Pressable>
      {open ? (
        <View style={styles.rows} testID={`${node.id}-${label}-rows`}>
          <TodoRows node={node} days={[day]} scope={scope} named={false} padded={false} />
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  list: { ...UNDER_GRID, gap: 6 },
  card: { backgroundColor: COLORS.bg, borderRadius: 12, borderCurve: "continuous" },
  head: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 10,
    minHeight: 44,
    paddingLeft: 14,
    paddingRight: 10,
  },
  name: { flexShrink: 1, fontFamily: FONTS.regular, fontSize: 16, lineHeight: 22, color: COLORS.ink },
  right: { flexDirection: "row", alignItems: "center", gap: 4, flexShrink: 0 },
  amount: { flexDirection: "row", alignItems: "center", gap: 6 },
  words: { fontFamily: FONTS.regular, fontSize: 16, lineHeight: 22, color: COLORS.ink },
  flipped: { transform: [{ rotate: "180deg" }] },
  rows: { marginHorizontal: 14, paddingBottom: 2, borderTopWidth: 1, borderTopColor: COLORS.line },
  quiet: { fontFamily: FONTS.regular, fontSize: 14, lineHeight: 18, color: SECONDARY_TEXT },
  more: { paddingVertical: 8, fontFamily: FONTS.regular, fontSize: 14, lineHeight: 18, color: SECONDARY_TEXT },
  // `.tday .tnone.art-none` (gap 4, padding 12 / 8; its words 500 17/22), `.tfree-add` 10 under them.
  free: { alignItems: "center", gap: 4, paddingTop: 12, paddingBottom: 8 },
  freeWords: { fontFamily: FONTS.medium, fontSize: 17, lineHeight: 22, color: SECONDARY_TEXT },
  // `.tfree-add`: 40 high, 10 in before the + and 14 after the words, round 10, 600 15/20.
  add: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    height: 40,
    marginTop: 10,
    paddingLeft: 10,
    paddingRight: 14,
    borderRadius: 10,
    borderCurve: "continuous",
    backgroundColor: COLORS.surface,
  },
  addWords: { fontFamily: FONTS.semibold, fontSize: 15, lineHeight: 20, color: COLORS.ink },
});
