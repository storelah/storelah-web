// `dayList`: the day the week's tiles picked (`poc.html` v70 tdDayList, `.wk-day`): "Today 15th Nov" or "Tuesday 10th
// Nov" with a chevron that folds its list, then its to-dos as a checklist, one list in time order with Work's and
// Personal's together (the founder, 15 Nov), or "Nothing planned" under a picture of an empty calendar with a sun.
// Nothing picked is today, on the week that holds it; another week shows no day until a tile is tapped.
//
// While the summary shows a set (`set`, one of `sets`), the set takes the day's place, open (`poc.html` tdSetList):
// "Overdue" (in red), "Today", "Tomorrow", "This week" (or revision 2's "Upcoming"), how many are left beside it ("1
// to-do", "4 to-dos", "All done"), the chevron that folds it, then its to-dos by day, soonest first, each day under its
// name ("Friday 13th Nov", "Today", "Tomorrow"; a one-day set, `oneDay`, names none). One ticked while the set shows
// stays in it, struck through, though the set's read no longer sends it, until the set is closed: the card keeps it
// (useKept), as it now stands, so ticking it again shows at once there and in the summary's count.
//
// With `bare` (revision 9, board v93 under the week's one-row strip, round 50) the day has no head of its own, the strip
// marking it, and never folds: its to-dos in the day sheet's single lines (a 20 pt ring, the title, its time on the
// right, a hairline between them), and a day with none says it's free, as the day sheet does ("You're free today",
// "Add a to-do": `free`, `add`).
//
// With `group` (v70 tdTree), a tree button beside the head groups the list by list while its bool state is on, for the
// day and the set alike: "0/2 · Work" (how many of it are done), then Work's types as small headings lined up with the
// titles ("Task", "Meeting", in its field's order; `other` for none), then Personal's to-dos. A day shows on a row only
// there, in a set that spans days.
import { useContext, useEffect, useRef, useState, type RefObject } from "react";
import { Pressable, StyleSheet, View } from "react-native";

import type { BindScope } from "@storelah/shared/blocks/bind";
import { plainText } from "@storelah/shared/blocks/bind";
import { clockTime } from "@storelah/shared/format";
import { addDays, dayWord, monthShort } from "@storelah/shared/money/ymd";
import type { TableField } from "@storelah/shared/templates/data-view";

import { EmptyState } from "@/ui/EmptyState";
import { Text } from "@/ui/Text";
import { FONTS, useShelfInk, useTheme, useThemedStyles, type ThemeLook } from "@/ui/tokens";

import type { Collection } from "../views/view";
import { useBound, useStateValue, useTree, type BlockProps, type TreeNode } from "./bind";
import { weekdayDate } from "./days";
import { ChevronDownGlyph, TreeGlyph } from "./icons";
import { FreeDay } from "./listCards";
import { useDayLook } from "./look";
import { PageShownContext, PagerStepContext } from "./pager";
import { TreeScrollContext } from "./scroll";
import {
  badgeOf,
  byKey,
  fieldWords,
  isDone,
  listsIn,
  listsOn,
  moreOf,
  oneList,
  pickedDay,
  readName,
  timeKey,
  TodoRow,
  useReadCol,
  weekday,
} from "./todo";
import { setLeft, setRead, setsIn, useKept, useSetShown, type SetRow, type SetSpec } from "./sets";

/** "15th Nov". */
const dateWords = (day: string) => `${dayWord(Number(day.slice(8, 10)))} ${monthShort(day)}`;

/** The tree's words: its bool state, the button's name, and the heading of a to-do with no `subField`. */
type Group = { state: string; label: string; other: string };
const groupOf = (node: TreeNode): Group | null => {
  const g = node.group as Partial<Group> | undefined;
  return g && typeof g.state === "string" ? { state: g.state, label: g.label ?? "", other: g.other ?? "" } : null;
};

/** A list as a day or a set names it: its words, the read its rows come from, and the field under a to-do's title. */
type RowList = { label: string; rows: string; subField?: string };

export function DayListBlock({ node }: BlockProps) {
  const [set] = useSetShown(node.set);
  const shown = set ? setsIn(node).find((s) => s.key === set) : undefined;
  // Keyed by the set, so each one shown opens afresh, with nothing kept from the last.
  return shown ? <SetList key={shown.key} node={node} set={shown} /> : <DayList node={node} />;
}

/** Long enough for an opened day's rows to have laid out, so its foot is measured with them. */
const AFTER_LAYOUT_MS = 60;

/**
 * A day opened on the week, on the page on show: its foot brought above the floating bar once its rows have laid out,
 * never its top past the bar (`poc.html` tdShowBelow). Not as the page first draws, and not on Home, which gives no
 * page to scroll.
 */
function useShowWhenOpened(opened: string | null): RefObject<View | null> {
  const ref = useRef<View>(null);
  const scroll = useContext(TreeScrollContext);
  const pager = useContext(PagerStepContext);
  const shown = useContext(PageShownContext);
  // Read when the timer fires: the pager hands a new object every draw.
  const now = useRef({ scroll, pager, shown });
  useEffect(() => {
    now.current = { scroll, pager, shown };
  });
  const was = useRef(opened);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => {
    const before = was.current;
    was.current = opened;
    if (!opened || opened === before || !now.current.shown || !now.current.scroll) return;
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => {
      const { scroll: page, pager: step } = now.current;
      if (ref.current && page) page.showBelow(ref.current, step?.growth() ?? 0);
    }, AFTER_LAYOUT_MS);
  }, [opened]);
  useEffect(
    () => () => {
      if (timer.current) clearTimeout(timer.current);
    },
    [],
  );
  return ref;
}

/** A set's to-do by its day and time: by day, then as `timeKey`. */
const whenKey = (r: SetRow, timeField: string | undefined) => {
  const date = typeof r.row.data.date === "string" ? r.row.data.date.slice(0, 10) : "";
  return `${date} ${timeKey(r.row, timeField)}`;
};

function DayList({ node }: BlockProps) {
  const scope = useBound(node);
  const { config, today, run, slug } = useTree();
  const [stored] = useStateValue(String(node.pick));
  const [shown, setOpen] = useStateValue(String(node.show));
  const bare = node.bare === true;
  const open = bare || shown;
  const group = groupOf(node);
  const [grouped, setGrouped] = useStateValue(group?.state);
  const day = pickedDay(stored, String(node.pick), scope, config, today);
  const shownRef = useShowWhenOpened(day && open ? day : null);
  const themed = useThemedStyles(makeThemed);
  if (!day) return null;
  const days = listsOn(listsIn(node), scope, day);
  const timeField = typeof node.timeField === "string" ? node.timeField : undefined;
  // One list in time order, Work's and Personal's together (`poc.html` v70 tdDayList).
  const rows: SetRow[] = oneList(days, timeField).map(({ row, list }) => ({ row, list: { ...list, rows: list.days } }));
  const more = moreOf(days);
  const name = day === today ? String(node.today) : weekday(day);
  const date = dateWords(day);
  const act = (r: SetRow) => ({ ...scope, item: r.row });
  return (
    <View style={styles.day} testID={node.id} ref={shownRef} collapsable={false}>
      {bare ? null : (
        <HeadRow
          id={node.id}
          name={name}
          sub={date}
          open={!!open}
          onPress={() => setOpen(!open)}
          label={`${name} ${date}`}
          // Not on a template's small phone, which is a picture of the week (`poc.html` tdDayList's preview).
          group={open && rows.length && slug ? group : null}
          grouped={!!grouped}
          onGroup={() => setGrouped(!grouped)}
        />
      )}
      {open ? (
        <View style={bare ? null : styles.body} testID={`${node.id}-list`}>
          {!rows.length ? (
            bare && node.free ? (
              <FreeDay node={node} day={day} leave={now} />
            ) : (
              <Nothing text={String(node.empty)} />
            )
          ) : grouped && group ? (
            <ListTree
              node={node}
              rows={rows}
              lists={listsIn(node).map((l) => ({ label: l.label, rows: l.days, subField: l.subField }))}
              other={group.other}
              withDay={false}
              onOpen={(r) => run(node.tap, act(r))}
              onTick={(r) => run(node.tick, act(r))}
            />
          ) : (
            rows.map((r, i) => (
              <Row
                key={r.row.id}
                node={node}
                r={r}
                sub=""
                line={bare ? i > 0 : undefined}
                onOpen={() => run(node.tap, act(r))}
                onTick={() => run(node.tick, act(r))}
              />
            ))
          )}
          {more > 0 && typeof node.more === "string" ? (
            <Text style={[styles.more, themed.secondary]}>{plainText(node.more, { ...scope, item: { more } })}</Text>
          ) : null}
        </View>
      ) : null}
    </View>
  );
}

/** Under the strip there's no sheet to step aside from: the add form opens at once. */
const now = (go: () => void) => go();

/** A day or a set with nothing in it, as the empty state with no action (board round 75b: "Nothing overdue"). */
function Nothing({ text }: { text: string }) {
  return <EmptyState title={text} testID="todo-nothing" />;
}

/** One to-do of the checklist: its title in its table's words, its time, and its tick. */
function Row({
  node,
  r,
  sub,
  line,
  onOpen,
  onTick,
}: {
  node: TreeNode;
  r: SetRow;
  sub: string;
  /** A day sheet's single line (under the week's strip), with a hairline above it when it follows another. */
  line?: boolean;
  onOpen: () => void;
  onTick: () => void;
}) {
  const { config } = useTree();
  const colOf = useReadCol();
  const timeField = typeof node.timeField === "string" ? node.timeField : undefined;
  const time = timeField && typeof r.row.data[timeField] === "string" ? clockTime(r.row.data[timeField] as string) : "";
  return (
    <TodoRow
      title={fieldWords(colOf(r.list.rows), String(node.titleField), r.row)}
      sub={sub}
      time={time}
      badge={badgeOf(node, r.row)}
      done={isDone(r.row, config.doneField)}
      line={line ?? false}
      padded={line === undefined}
      checklist={line === undefined}
      sheet={line !== undefined}
      onOpen={onOpen}
      onTick={onTick}
      testID={`todo-${r.row.id}`}
    />
  );
}

/** A field's choices in their order, for a list's `subField`: the order its headings go in. */
const choicesOf = (col: Collection | undefined, key: string | undefined): string[] => {
  const field = key ? (col?.fields.find((f) => f.key === key) as TableField | undefined) : undefined;
  return (field?.options.choices ?? []).map(({ value }) => value);
};

/**
 * The list grouped (`poc.html` v70 tdTree): each list with how many of its to-dos are done ("1/2 · Work"); under a list
 * with a `subField`, its values as smaller headings in the field's order, `other` last for none; another list's to-dos
 * straight under it. `withDay` puts each to-do's day under its title: a set that spans days.
 */
function ListTree({
  node,
  rows,
  lists,
  other,
  withDay,
  onOpen,
  onTick,
}: {
  node: TreeNode;
  rows: SetRow[];
  lists: RowList[];
  other: string;
  withDay: boolean;
  onOpen: (r: SetRow) => void;
  onTick: (r: SetRow) => void;
}) {
  const { config, today } = useTree();
  const colOf = useReadCol();
  const themed = useThemedStyles(makeThemed);
  const dayOf = (r: SetRow) => {
    const date = typeof r.row.data.date === "string" ? r.row.data.date.slice(0, 10) : "";
    if (!withDay || !date) return "";
    if (date === today) return String(node.today);
    if (date === addDays(today, 1) && node.tomorrow) return String(node.tomorrow);
    return weekdayDate(date);
  };
  const draw = (g: SetRow[]) =>
    g.map((r) => (
      <Row key={r.row.id} node={node} r={r} sub={dayOf(r)} onOpen={() => onOpen(r)} onTick={() => onTick(r)} />
    ));
  // Each list with to-dos in this list, in the lists' order; the first one's head sits right under the day's.
  const shown = lists.filter((list) => rows.some((r) => r.list.label === list.label));
  return shown.map((list, k) => {
    const g = rows.filter((r) => r.list.label === list.label);
    const done = g.filter((r) => isDone(r.row, config.doneField)).length;
    const head = (
      <View style={[styles.group, k > 0 ? styles.groupLater : null]} accessibilityRole="header" accessible>
        <Text style={[styles.groupCount, themed.secondary]} tabular>{`${done}/${g.length}`}</Text>
        <Text style={[styles.groupCount, themed.secondary]}>·</Text>
        <Text style={[styles.groupName, themed.ink]}>{list.label}</Text>
      </View>
    );
    if (!list.subField) {
      return (
        <View key={list.label} style={styles.rows} testID={`tree-${list.label}`}>
          {head}
          {draw(g)}
        </View>
      );
    }
    const col = colOf(list.rows);
    const order = choicesOf(col, list.subField);
    const valueOf = (r: SetRow) => {
      const v = r.row.data[list.subField!];
      return typeof v === "string" && v ? v : null;
    };
    const found = [...new Set(g.map(valueOf))];
    const kinds = [
      ...order.filter((v) => found.includes(v)),
      ...found.filter((v): v is string => v !== null && !order.includes(v)),
      ...(found.includes(null) ? [null] : []),
    ];
    return (
      <View key={list.label} style={styles.rows} testID={`tree-${list.label}`}>
        {head}
        {kinds.map((kind) => {
          const sample = g.find((r) => valueOf(r) === kind)!;
          const word = kind === null ? other : fieldWords(col, list.subField, sample.row) || kind;
          return (
            <View key={kind ?? "~"} style={styles.rows}>
              <Text style={[styles.kind, themed.secondary]} accessibilityRole="header">
                {word}
              </Text>
              {draw(g.filter((r) => valueOf(r) === kind))}
            </View>
          );
        })}
      </View>
    );
  });
}

/** The fold's head: a name, a quieter word beside it, and the chevron, turned up while open; the tree button beside it. */
function HeadRow({
  id,
  name,
  sub,
  open,
  onPress,
  label,
  color,
  group,
  grouped,
  onGroup,
}: {
  id: string;
  name: string;
  sub: string;
  open: boolean;
  onPress: () => void;
  label: string;
  color?: string;
  /** The tree button's words, when it shows: the list is open and has to-dos. */
  group: Group | null;
  grouped: boolean;
  onGroup: () => void;
}) {
  const day = useDayLook();
  const t = useTheme();
  const themed = useThemedStyles(makeThemed);
  return (
    <View style={styles.headRow}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={label}
        accessibilityState={{ expanded: open }}
        onPress={onPress}
        style={styles.head}
        testID={`${id}-head`}
      >
        <View style={styles.name}>
          <Text style={[styles.weekday, themed.ink, color ? { color } : null]} accessibilityRole="header">
            {name}
          </Text>
          <Text style={[styles.date, themed.secondary]}>{sub}</Text>
        </View>
        <View style={open ? styles.flipped : null}>
          <ChevronDownGlyph color={t.ink.ink3} />
        </View>
      </Pressable>
      {group ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={group.label}
          accessibilityState={{ selected: grouped }}
          hitSlop={4}
          onPress={onGroup}
          style={[styles.treeButton, themed.surface, grouped ? { backgroundColor: day.grouped } : null]}
          testID={`${id}-group`}
        >
          <TreeGlyph color={grouped ? day.todayInk : t.ink.ink2} />
        </Pressable>
      ) : null}
    </View>
  );
}

function SetList({ node, set }: BlockProps & { set: SetSpec }) {
  const scope = useBound(node);
  const { config, today, run } = useTree();
  const lateInk = useShelfInk().lateInk;
  const themed = useThemedStyles(makeThemed);
  const [open, setOpen] = useState(true);
  const group = groupOf(node);
  const [grouped, setGrouped] = useStateValue(group?.state);
  // Rows ticked while the set shows: kept, struck through, once a read leaves them out.
  const [kept, keep] = useKept(set.key);
  const timeField = typeof node.timeField === "string" ? node.timeField : undefined;
  const read = set.lists.flatMap((list) => setRead(scope, list.rows).rows.map((row) => ({ row, list })));
  const ids = new Set(read.map((r) => r.row.id));
  const rows = byKey([...read, ...Object.values(kept).filter((r) => !ids.has(r.row.id))], (r) => whenKey(r, timeField));
  const left = setLeft(set, scope, config.doneField, kept);
  // A tick keeps the row as it now stands, so it shows at once even where the cached reads no longer hold it.
  const tick = (r: SetRow) => {
    const field = config.doneField;
    if (field) keep({ ...r, row: { ...r.row, data: { ...r.row.data, [field]: !isDone(r.row, field) } } });
    run(node.tick, scopeOf(r));
  };
  const more = set.lists.reduce((n, list) => {
    const { rows: sent, count } = setRead(scope, list.rows);
    return n + Math.max(0, count - sent.length);
  }, 0);
  const days: { day: string; rows: SetRow[] }[] = [];
  for (const r of rows) {
    const day = typeof r.row.data.date === "string" ? r.row.data.date.slice(0, 10) : "";
    const last = days[days.length - 1];
    if (last && last.day === day) last.rows.push(r);
    else days.push({ day, rows: [r] });
  }
  const dayName = (day: string) =>
    day === today
      ? String(node.today)
      : day === addDays(today, 1) && node.tomorrow
        ? String(node.tomorrow)
        : `${weekday(day)} ${dateWords(day)}`;
  const count =
    left === 0 ? String(node.allDone ?? "") : `${left} ${left === 1 ? String(node.one) : String(node.many)}`;
  // A row's actions find its table by the read that holds it: a kept row's read no longer sends it.
  const scopeOf = (r: SetRow): BindScope => {
    const name = readName(r.list.rows);
    const sent = setRead(scope, r.list.rows).rows;
    const has = sent.some((x) => x.id === r.row.id);
    return {
      ...scope,
      read: has
        ? scope.read
        : { ...(scope.read as object | undefined), [name]: { kind: "rows", rows: [...sent, r.row] } },
      item: r.row,
    };
  };
  const openRow = (r: SetRow) => run(node.tap, scopeOf(r));
  return (
    <View style={styles.day} testID={`${node.id}-set`}>
      <HeadRow
        id={`${node.id}-set`}
        name={set.label}
        sub={count}
        open={open}
        onPress={() => setOpen(!open)}
        label={`${set.label}, ${count}`}
        // Overdue's name in the late red, as "Overdue" is everywhere (`.dhead .dn b.over`: `--c-over-ink`, round 58);
        // Upcoming's in the page's ink.
        color={set.tone === "over" ? lateInk : undefined}
        group={open && rows.length ? group : null}
        grouped={!!grouped}
        onGroup={() => setGrouped(!grouped)}
      />
      {open ? (
        <View style={styles.body} testID={`${node.id}-set-list`}>
          {!days.length ? (
            <Nothing text={set.empty} />
          ) : grouped && group ? (
            <ListTree
              node={node}
              rows={rows}
              lists={set.lists}
              other={group.other}
              withDay={!set.oneDay}
              onOpen={openRow}
              onTick={tick}
            />
          ) : (
            days.map((d, k) => (
              <View key={d.day} style={styles.rows}>
                {/* A one-day set (Today, Tomorrow) doesn't repeat its day over its rows. */}
                {set.oneDay ? null : (
                  <Text style={[styles.section, themed.secondary, k > 0 ? styles.later : null]}>{dayName(d.day)}</Text>
                )}
                {d.rows.map((r) => (
                  <Row key={r.row.id} node={node} r={r} sub="" onOpen={() => openRow(r)} onTick={() => tick(r)} />
                ))}
              </View>
            ))
          )}
          {more > 0 && typeof node.more === "string" ? (
            <Text style={[styles.more, themed.secondary]}>{plainText(node.more, { ...scope, item: { more } })}</Text>
          ) : null}
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  // `.wk-day`: 12 under the tiles, with no line over it (v70).
  day: { marginTop: 12 },
  // `.dhrow`: the head, and the tree button 8 beside it.
  headRow: { flexDirection: "row", alignItems: "center", gap: 8 },
  head: {
    flex: 1,
    minWidth: 0,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 12,
    minHeight: 52,
  },
  name: { flexShrink: 1, flexDirection: "row", alignItems: "baseline", gap: 8 },
  weekday: { fontFamily: FONTS.medium, fontSize: 17, lineHeight: 22 },
  date: { fontFamily: FONTS.regular, fontSize: 14, lineHeight: 18 },
  flipped: { transform: [{ rotate: "180deg" }] },
  // `.tsort`: 36 round on the grey, the app's tint while grouped.
  treeButton: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: "center",
    justifyContent: "center",
  },
  // `.wk-day .dbody`: its rows 2 apart, 6 under the last.
  body: { gap: 2, paddingBottom: 6 },
  rows: { gap: 2 },
  // `.wk-day .dbody .tsec`: a day's name right under the head, the next one 8 below the rows above it.
  section: { paddingHorizontal: 2, fontFamily: FONTS.medium, fontSize: 14, lineHeight: 18 },
  later: { paddingTop: 8 },
  // `.tgrp`: "0/2 · Work", 16/22, 10 below the rows above it.
  group: { flexDirection: "row", alignItems: "baseline", gap: 6, paddingHorizontal: 2 },
  groupLater: { paddingTop: 10 },
  groupCount: { fontFamily: FONTS.regular, fontSize: 16, lineHeight: 22 },
  groupName: { fontFamily: FONTS.semibold, fontSize: 16, lineHeight: 22 },
  // `.tsub`: a type under Work, lined up with the titles beside the 28 pt circles (28 + 14).
  kind: {
    paddingTop: 6,
    paddingLeft: 42,
    fontFamily: FONTS.regular,
    fontSize: 13,
    lineHeight: 18,
  },
  more: { paddingVertical: 8, fontFamily: FONTS.regular, fontSize: 14, lineHeight: 18 },
});

// Colour only, one set per scheme (useThemedStyles): the page's ink and `--ink-3` words, and the tree button's grey.
const makeThemed = (t: ThemeLook) =>
  StyleSheet.create({
    ink: { color: t.ink.ink },
    secondary: { color: t.secondaryText },
    surface: { backgroundColor: t.ink.surface },
  });
