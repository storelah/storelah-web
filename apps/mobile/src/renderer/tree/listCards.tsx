// `listCards`: the month's picked date under its grid (`poc.html` tdCalSummary, tdCalCard): "**15th November** to-dos",
// then a white card per list with to-dos that day, its name and how many are still to do on its badge, or "All done",
// opening in place into its rows, one card at a time. "Nothing planned" when the date has none. Nothing shows until a
// date is tapped.
//
// With `in: "sheet"` (revision 8, `poc.html` v88 SHEETS["td-day"], tdLines, tdFree), the date tapped opens in its sheet
// (daySheet.tsx): one list in time order, Work's and Personal's together with no headings, timed ones first and soonest
// first, untimed after them in their list's order; each row 52 high, a hairline between them, a 20 pt ring in a 44 pt
// target that fills To-do's orange with a white tick once done (the title struck through, grey), the title, its time
// on the right. A row opens its preview and coming back shows the sheet again. With none: the empty calendar, "You're
// free today", "You're free tomorrow", "You're free", or for a day gone "Nothing was due"; from today on, "Add a to-do"
// opens the add form on that date.
import { useContext, useState } from "react";
import { Pressable, StyleSheet, View } from "react-native";

import { plainText, type BindScope } from "@storelah/shared/blocks/bind";
import { colonClock } from "@storelah/shared/day-first";
import { daysBetween } from "@storelah/shared/money/ymd";
import type { BlockRow } from "@storelah/shared/records/component-data";

import { EmptyArt } from "@/ui/EmptyArt";
import { Icon } from "@/ui/Icon";
import { PressableScale } from "@/ui/Pressable";
import { Text } from "@/ui/Text";
import { COLORS, FONTS, SECONDARY_TEXT, TICK_FILL } from "@/ui/tokens";

import { useBound, useStateValue, useTree, type BlockProps } from "./bind";
import { DayHead } from "./dayCards";
import { DaySheet, useDaySheet, type Leave } from "./daySheet";
import { ChevronDownGlyph, TickGlyph } from "./icons";
import { ListBadge } from "./monthGrid";
import { PageShownContext, PagerStepContext } from "./pager";
import { UNDER_GRID } from "./payCalendar";
import { fieldWords, isDone, listsIn, listsOn, pickedDay, TodoRows, useReadCol, type ListDay } from "./todo";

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

/** A to-do's time as the day sheet sorts it: timed ones by their time, untimed after them ("~"). */
const timeOf = (row: BlockRow, timeField: string | undefined): string =>
  timeField && typeof row.data[timeField] === "string" && row.data[timeField] ? (row.data[timeField] as string) : "~";

/** One list in time order: timed first, soonest first; untimed after them, each list's in its own order (a stable sort). */
export function sheetOrder<T extends { row: BlockRow }>(rows: readonly T[], timeField: string | undefined): T[] {
  return [...rows].sort((a, b) => {
    const [x, y] = [timeOf(a.row, timeField), timeOf(b.row, timeField)];
    return x < y ? -1 : x > y ? 1 : 0;
  });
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

function SheetLists({ node, day, scope, leave }: BlockProps & { day: string; scope: BindScope; leave: Leave }) {
  const { config, today, run, addRow } = useTree();
  const colOf = useReadCol();
  const lists = listsIn(node);
  const days = listsOn(lists, scope, day);
  const timeField = typeof node.timeField === "string" ? node.timeField : undefined;
  const rows = sheetOrder(
    days.flatMap((d) => d.rows.map((row) => ({ row, list: d.list }))),
    timeField,
  );
  const more = days.reduce((n, d) => n + Math.max(0, d.count - d.rows.length), 0);
  if (!rows.length) {
    const free = node.free as Free | undefined;
    const words = free ? freeWords(day, today, free) : String(node.empty ?? "");
    const first = lists[0];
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
            <Icon name="add" size={16} tone="ink" />
            <Text style={styles.addWords}>{String(node.add)}</Text>
          </PressableScale>
        ) : null}
      </View>
    );
  }
  return (
    <View testID="todo-day-list">
      {rows.map(({ row, list }, i) => (
        <SheetTodo
          key={row.id}
          row={row}
          title={fieldWords(colOf(list.days), String(node.titleField), row)}
          time={timeField && typeof row.data[timeField] === "string" ? colonClock(row.data[timeField] as string) : ""}
          done={isDone(row, config.doneField)}
          line={i < rows.length - 1}
          onOpen={() => leave(() => run(node.tap, { ...scope, item: row }))}
          onTick={() => run(node.tick, { ...scope, item: row })}
        />
      ))}
      {more > 0 && typeof node.more === "string" ? (
        <Text style={styles.more}>{plainText(node.more, { ...scope, item: { more } })}</Text>
      ) : null}
    </View>
  );
}

/** One to-do in the day sheet (`.tl-row`): its ring, its title, its time; the ring and the row are each a button. */
function SheetTodo({
  row,
  title,
  time,
  done,
  line,
  onOpen,
  onTick,
}: {
  row: BlockRow;
  title: string;
  time: string;
  done: boolean;
  line: boolean;
  onOpen: () => void;
  onTick: () => void;
}) {
  return (
    <View style={[styles.todo, line ? styles.todoLine : null]} testID={`todo-${row.id}`}>
      <Pressable
        accessibilityRole="checkbox"
        accessibilityLabel={`${done ? "Mark not done" : "Mark done"}: ${title}`}
        accessibilityState={{ checked: done }}
        onPress={onTick}
        style={styles.tickHit}
        testID={`todo-${row.id}-tick`}
      >
        <View style={[styles.tick, done ? styles.ticked : null]}>
          {done ? <TickGlyph size={12} color={COLORS.bg} /> : null}
        </View>
      </Pressable>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={[title, time].filter(Boolean).join(", ")}
        accessibilityHint="Opens it"
        onPress={onOpen}
        style={({ pressed }) => [styles.todoOpen, pressed ? styles.pressed : null]}
        testID={`todo-${row.id}-open`}
      >
        <Text style={[styles.todoTitle, done ? styles.todoDone : null]} numberOfLines={1}>
          {title}
        </Text>
        {time ? (
          <Text style={styles.todoTime} tabular>
            {time}
          </Text>
        ) : null}
      </Pressable>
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
  // `.tl-row`: 52 high, a hairline between; the ring 20 with a 1 pt edge in a 44 target; the time 400 14/20, grey.
  todo: { flexDirection: "row", alignItems: "center", minHeight: 52 },
  todoLine: { borderBottomWidth: 1, borderBottomColor: COLORS.line },
  // `.tl-row`'s first column is 38: the 44 target reaches 12 past the row's edge, the title 38 in.
  tickHit: { width: 44, height: 44, marginLeft: -12, marginRight: 6, alignItems: "center", justifyContent: "center" },
  tick: {
    width: 20,
    height: 20,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: COLORS.lineStrong,
    alignItems: "center",
    justifyContent: "center",
  },
  ticked: { backgroundColor: TICK_FILL, borderColor: TICK_FILL },
  todoOpen: { flex: 1, minWidth: 0, flexDirection: "row", alignItems: "center", gap: 12, alignSelf: "stretch" },
  pressed: { opacity: 0.6 },
  todoTitle: { flex: 1, fontFamily: FONTS.regular, fontSize: 16, lineHeight: 22, color: COLORS.ink },
  todoDone: { color: SECONDARY_TEXT, textDecorationLine: "line-through" },
  todoTime: { fontFamily: FONTS.regular, fontSize: 14, lineHeight: 20, color: SECONDARY_TEXT },
  more: { paddingVertical: 8, fontFamily: FONTS.regular, fontSize: 14, lineHeight: 18, color: SECONDARY_TEXT },
  // `.tnone.art-none`, `.tfree-add`.
  free: { alignItems: "center", gap: 10, paddingTop: 8, paddingBottom: 8 },
  freeWords: { fontFamily: FONTS.regular, fontSize: 15, lineHeight: 20, color: SECONDARY_TEXT },
  // `.tfree-add`: 40 high, 10 in before the + and 14 after the words, round 10, 600 15/20.
  add: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    height: 40,
    paddingLeft: 10,
    paddingRight: 14,
    borderRadius: 10,
    borderCurve: "continuous",
    backgroundColor: COLORS.surface,
  },
  addWords: { fontFamily: FONTS.semibold, fontSize: 15, lineHeight: 20, color: COLORS.ink },
});
