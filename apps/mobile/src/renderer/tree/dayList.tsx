// `dayList`: the day the week's tiles picked, under a hairline (`poc.html` tdDayList, `.wk-day`): "Today 15th Nov" or
// "Tuesday 10th Nov" with a chevron that folds its list, then each list's to-dos that day under its name, or "Nothing
// planned". Nothing picked is today, on the week that holds it; another week shows no day until a tile is tapped.
//
// While the summary shows a set (`set`, one of `sets`), the set takes the day's place, open (`poc.html` tdSetList):
// "Overdue" (in red) or "Upcoming", how many are left beside it ("1 to-do", "16 to-dos", "All done"), the chevron that
// folds it, then its to-dos by day, soonest first, each day under its name ("Friday 13th Nov", "Today", "Tomorrow"), each
// row's list beside its type ("Work · Task", "Personal"). One ticked while the set shows stays in it, struck through,
// though the set's read no longer sends it, until the set is closed.
import { useState } from "react";
import { Pressable, StyleSheet, View } from "react-native";

import type { BindScope } from "@storelah/shared/blocks/bind";
import { plainText } from "@storelah/shared/blocks/bind";
import { addDays, dayWord, monthShort } from "@storelah/shared/money/ymd";
import { clockTime } from "@storelah/shared/format";
import type { BlockReadResult, BlockRow } from "@storelah/shared/records/component-data";

import { Text } from "@/ui/Text";
import { COLORS, FONTS, SECONDARY_TEXT, useLook } from "@/ui/tokens";

import { useBound, useStateValue, useTree, type BlockProps, type TreeNode } from "./bind";
import { ChevronDownGlyph } from "./icons";
import { toneColor } from "./look";
import {
  fieldWords,
  isDone,
  listsIn,
  listsOn,
  pickedDay,
  readName,
  TodoRow,
  TodoRows,
  useReadCol,
  weekday,
} from "./todo";
import { useSetShown } from "./weekTiles";

/** "15th Nov". */
const dateWords = (day: string) => `${dayWord(Number(day.slice(8, 10)))} ${monthShort(day)}`;

export function DayListBlock({ node }: BlockProps) {
  const [set] = useSetShown(node.set);
  const shown = set ? setsIn(node).find((s) => s.key === set) : undefined;
  // Keyed by the set, so each one shown opens afresh, with nothing kept from the last.
  return shown ? <SetList key={shown.key} node={node} set={shown} /> : <DayList node={node} />;
}

function DayList({ node }: BlockProps) {
  const scope = useBound(node);
  const { config, today } = useTree();
  const [stored] = useStateValue(String(node.pick));
  const [open, setOpen] = useStateValue(String(node.show));
  const day = pickedDay(stored, String(node.pick), scope, config, today);
  if (!day) return null;
  const days = listsOn(listsIn(node), scope, day);
  const name = day === today ? String(node.today) : weekday(day);
  const date = dateWords(day);
  return (
    <View style={styles.day} testID={node.id}>
      <Head
        id={node.id}
        name={name}
        sub={date}
        open={!!open}
        onPress={() => setOpen(!open)}
        label={`${name} ${date}`}
      />
      {open ? (
        <View style={styles.body} testID={`${node.id}-list`}>
          {days.some((d) => d.rows.length > 0) ? (
            <TodoRows node={node} days={days} scope={scope} named padded />
          ) : (
            <Text style={styles.none}>{String(node.empty)}</Text>
          )}
        </View>
      ) : null}
    </View>
  );
}

/** The fold's head: a name, a quieter word beside it, and the chevron, turned up while open. */
function Head({
  id,
  name,
  sub,
  open,
  onPress,
  label,
  color,
}: {
  id: string;
  name: string;
  sub: string;
  open: boolean;
  onPress: () => void;
  label: string;
  color?: string;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ expanded: open }}
      onPress={onPress}
      style={styles.head}
      testID={`${id}-head`}
    >
      <View style={styles.name}>
        <Text style={[styles.weekday, color ? { color } : null]} accessibilityRole="header">
          {name}
        </Text>
        <Text style={styles.date}>{sub}</Text>
      </View>
      <View style={open ? styles.flipped : null}>
        <ChevronDownGlyph color={COLORS.ink3} />
      </View>
    </Pressable>
  );
}

/** A set as a block names it (catalogue `DaySet`). */
export type SetSpec = {
  key: string;
  label: string;
  word: string;
  tone: string;
  empty: string;
  lists: { label: string; rows: string; tone: string; subField?: string }[];
};

/** The sets a block names. */
export const setsIn = (node: TreeNode): SetSpec[] => (Array.isArray(node.sets) ? (node.sets as SetSpec[]) : []);

/** A list's rows read in a set: the 24 soonest it sends and how many match. */
export function setRead(scope: BindScope, ref: string): { rows: BlockRow[]; count: number } {
  const read = (scope.read as Record<string, BlockReadResult | undefined> | undefined)?.[readName(ref)];
  if (!read || read.kind !== "rows") return { rows: [], count: 0 };
  return { rows: read.rows, count: read.count ?? read.rows.length };
}

/**
 * How many of a set are still to do: what each list's read counted, less those ticked since it was read (the cached
 * rows show a tick at once; the next read leaves them out of its count).
 */
export function setLeft(set: SetSpec, scope: BindScope, doneField: string | undefined): number {
  return set.lists.reduce((n, list) => {
    const { rows, count } = setRead(scope, list.rows);
    return n + Math.max(0, count - rows.filter((r) => isDone(r, doneField)).length);
  }, 0);
}

/** A row of a set, with the list it is in. */
type SetRow = { row: BlockRow; list: SetSpec["lists"][number] };

/** A to-do's day and time, as the set sorts it: by day, then timed ones soonest first, untimed last (tdByWhen). */
const whenKey = (r: SetRow, timeField: string | undefined) => {
  const date = typeof r.row.data.date === "string" ? r.row.data.date.slice(0, 10) : "";
  const time = timeField && typeof r.row.data[timeField] === "string" ? (r.row.data[timeField] as string) : "~";
  return `${date} ${time}`;
};

function SetList({ node, set }: BlockProps & { set: SetSpec }) {
  const scope = useBound(node);
  const { config, today, run } = useTree();
  const look = useLook();
  const colOf = useReadCol();
  const [open, setOpen] = useState(true);
  // Rows ticked while the set shows: kept, struck through, once a read leaves them out.
  const [kept, setKept] = useState<ReadonlyMap<string, SetRow>>(new Map());
  const timeField = typeof node.timeField === "string" ? node.timeField : undefined;
  const read = set.lists.flatMap((list) => setRead(scope, list.rows).rows.map((row) => ({ row, list })));
  const ticked = read.filter((r) => isDone(r.row, config.doneField) && !kept.has(r.row.id));
  if (ticked.length) setKept((was) => new Map([...was, ...ticked.map((r) => [r.row.id, r] as const)]));
  const ids = new Set(read.map((r) => r.row.id));
  const rows = [...read, ...[...kept.values()].filter((r) => !ids.has(r.row.id))].sort((a, b) => {
    const ka = whenKey(a, timeField);
    const kb = whenKey(b, timeField);
    return ka < kb ? -1 : ka > kb ? 1 : 0;
  });
  const left = setLeft(set, scope, config.doneField);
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
  return (
    <View style={styles.day} testID={`${node.id}-set`}>
      <Head
        id={`${node.id}-set`}
        name={set.label}
        sub={count}
        open={open}
        onPress={() => setOpen(!open)}
        label={`${set.label}, ${count}`}
        // Overdue's name in its red; Upcoming's in the page's ink (`poc.html` `.dhead .dn b.over`).
        color={set.tone === "over" ? toneColor(set.tone, look) : undefined}
      />
      {open ? (
        <View style={styles.body} testID={`${node.id}-set-list`}>
          {days.length ? (
            days.map((d, k) => (
              <View key={d.day}>
                <Text style={[styles.section, k > 0 ? styles.later : null]}>{dayName(d.day)}</Text>
                {d.rows.map((r, i) => {
                  const col = colOf(r.list.rows);
                  const sub = fieldWords(col, r.list.subField, r.row);
                  return (
                    <TodoRow
                      key={r.row.id}
                      title={fieldWords(col, String(node.titleField), r.row)}
                      sub={sub ? `${r.list.label} · ${sub}` : r.list.label}
                      time={
                        timeField && typeof r.row.data[timeField] === "string"
                          ? clockTime(r.row.data[timeField] as string)
                          : ""
                      }
                      done={isDone(r.row, config.doneField)}
                      line={i > 0}
                      padded
                      onOpen={() => run(node.tap, scopeOf(r))}
                      onTick={() => run(node.tick, scopeOf(r))}
                      testID={`todo-${r.row.id}`}
                    />
                  );
                })}
              </View>
            ))
          ) : (
            <Text style={styles.none}>{set.empty}</Text>
          )}
          {more > 0 && typeof node.more === "string" ? (
            <Text style={styles.more}>{plainText(node.more, { ...scope, item: { more } })}</Text>
          ) : null}
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  day: { marginTop: 12, borderTopWidth: 1, borderTopColor: COLORS.line },
  head: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 12, minHeight: 52 },
  name: { flexShrink: 1, flexDirection: "row", alignItems: "baseline", gap: 8 },
  weekday: { fontFamily: FONTS.medium, fontSize: 17, lineHeight: 22, color: COLORS.ink },
  date: { fontFamily: FONTS.regular, fontSize: 14, lineHeight: 18, color: SECONDARY_TEXT },
  flipped: { transform: [{ rotate: "180deg" }] },
  body: { paddingBottom: 6 },
  // `.tsec`: a day's name right under the head, the next one 14 below the rows above it.
  section: { paddingBottom: 2, fontFamily: FONTS.medium, fontSize: 14, lineHeight: 18, color: SECONDARY_TEXT },
  later: { paddingTop: 14 },
  none: {
    paddingTop: 4,
    paddingBottom: 10,
    fontFamily: FONTS.regular,
    fontSize: 18,
    lineHeight: 24,
    color: SECONDARY_TEXT,
  },
  more: { paddingVertical: 8, fontFamily: FONTS.regular, fontSize: 14, lineHeight: 18, color: SECONDARY_TEXT },
});
