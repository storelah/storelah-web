// What To-do's blocks share (`poc.html` tdRow, tdOnDay): the lists a card names, each list's to-dos on a day from its
// `days` read, the day the week or the month has picked, and a to-do's row: its tick, its title with its list's
// `subField` under it, and its time as a soft badge. A tap on the row opens it; the tick marks it done or open again. A
// to-do is open unless it's done (isYes: never set is open).
//
// The week's rows are a checklist (`checklist`, `poc.html` v70 `.wk-day .dbody .trow`): no lines, a larger circle in a
// lighter ring, the title alone (struck through once done), its time as plain grey words, and a chevron to its
// preview; the row lights up softly while pressed.
import { useState } from "react";
import { Pressable, StyleSheet, View } from "react-native";

import { plainText, resolve, type BindScope } from "@storelah/shared/blocks/bind";
import { clockTime } from "@storelah/shared/format";
import type { BlockRow } from "@storelah/shared/records/component-data";
import { isYes } from "@storelah/shared/records/filters";
import { shownValue, type TableField } from "@storelah/shared/templates/data-view";

import { useAppBundle } from "@/lib/api/queries/apps";
import { Text } from "@/ui/Text";
import { COLORS, FONTS, SECONDARY_TEXT, TICK_RING } from "@/ui/tokens";

import type { Collection } from "../views/view";
import { useTree, type TreeNode } from "./bind";
import { ChevronRightGlyph, TickGlyph } from "./icons";
import { useDayLook } from "./look";
import { stateOnPage } from "./store";

/** A list as a To-do block names it: its words, its days read, its tone, and the field under a to-do's title. */
export type ListSpec = { label: string; days: string; tone: string; subField?: string };
/** A list's to-dos on one day: the rows its read sends (24 at most) and how many it has. */
export type ListDay = { list: ListSpec; rows: BlockRow[]; count: number };

const WEEKDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

/** "Sunday", for a YYYY-MM-DD day. */
export const weekday = (date: string): string => WEEKDAYS[new Date(`${date}T00:00:00Z`).getUTCDay()];

/** Each list's to-dos on `date`, in the lists' order. */
export function listsOn(lists: readonly ListSpec[], scope: BindScope, date: string): ListDay[] {
  return lists.map((list) => {
    const read = resolve(list.days, scope);
    const day = Array.isArray(read)
      ? (read as { day: string; count: number; rows: BlockRow[] }[]).find((d) => d.day === date)
      : undefined;
    return { list, rows: day?.rows ?? [], count: day?.count ?? 0 };
  });
}

/** Whether a to-do is done: only a yes is, so one never ticked is still to do. */
export const isDone = (row: BlockRow, field: string | undefined): boolean => !!field && isYes(row.data[field]);

/**
 * The day a block shows: the one picked on this page, else today when the page holds it (`fallback`, the week's), else
 * none. A pick on another page reads as none here (stateOnPage).
 */
export function pickedDay(
  stored: unknown,
  name: string,
  scope: BindScope,
  config: { state?: Record<string, unknown> },
  fallback: string | null,
): string | null {
  const page = scope.page as { from?: string; to?: string } | undefined;
  const picked = stateOnPage(stored, config, name, page);
  if (typeof picked === "string") return picked;
  if (!fallback || !page?.from || !page.to) return null;
  return fallback >= page.from && fallback <= page.to ? fallback : null;
}

/** The lists a block names. */
export const listsIn = (node: TreeNode): ListSpec[] => (Array.isArray(node.lists) ? (node.lists as ListSpec[]) : []);

/** The name of the read a reference names: `$read.work` is `work`. */
export const readName = (ref: string): string => ref.replace(/^\$read\./, "");

/**
 * The table a read is of (by its reference, `$read.work`), so a row's field reads in its own words (Work's "meeting" is
 * "Meeting"): the card's own, else the app's other table of that key. A template's preview has only the card's.
 */
export function useReadCol(): (ref: string) => Collection | undefined {
  const { config, col, slug } = useTree();
  const { data: bundle } = useAppBundle(slug);
  const reads = (config.reads ?? {}) as Record<string, { table?: string }>;
  return (ref) => {
    const table = reads[readName(ref)]?.table ?? config.collection;
    return table === col.key ? col : bundle?.collections.find((c) => c.key === table);
  };
}

/** A row's field in the words its table shows it in. */
export function fieldWords(col: Collection | undefined, key: string | undefined, row: BlockRow): string {
  if (!key) return "";
  const field = col?.fields.find((f) => f.key === key) as TableField | undefined;
  const value = row.data[key];
  return field ? shownValue(field, value) : value == null ? "" : String(value);
}

type RowsProps = {
  node: TreeNode;
  days: readonly ListDay[];
  scope: BindScope;
  /** Each list under its name (the week's day); else one list's rows alone (a month card opened). */
  named: boolean;
  /** The rows' own space above and below (`poc.html` `.dbody .trow`); none in a month card. */
  padded: boolean;
};

/** The to-dos of `days`, each list's in order, a list cut at its read's rows ending with its `more` line. */
export function TodoRows({ node, days, scope, named, padded }: RowsProps) {
  const { config, run } = useTree();
  const colOf = useReadCol();
  const timeField = typeof node.timeField === "string" ? node.timeField : undefined;
  return days
    .filter((d) => d.rows.length > 0)
    .map(({ list, rows, count }, k) => {
      const col = colOf(list.days);
      const left = count - rows.length;
      return (
        <View key={list.label} testID={`list-${list.label}`}>
          {named ? <Text style={[styles.section, k > 0 ? styles.later : null]}>{list.label}</Text> : null}
          {rows.map((row, i) => (
            <TodoRow
              key={row.id}
              title={fieldWords(col, String(node.titleField), row)}
              sub={fieldWords(col, list.subField, row)}
              time={
                timeField && typeof row.data[timeField] === "string" ? clockTime(row.data[timeField] as string) : ""
              }
              done={isDone(row, config.doneField)}
              line={i > 0}
              padded={padded}
              onOpen={() => run(node.tap, { ...scope, item: row })}
              onTick={() => run(node.tick, { ...scope, item: row })}
              testID={`todo-${row.id}`}
            />
          ))}
          {left > 0 && typeof node.more === "string" ? (
            <Text style={styles.more}>{plainText(node.more, { ...scope, item: { more: left } })}</Text>
          ) : null}
        </View>
      );
    });
}

/**
 * One to-do (`poc.html` `.trow`): its tick marks it done or open; its words and time, their own button beside it, open
 * it. Side by side, not one inside the other, so VoiceOver reaches both.
 */
export function TodoRow({
  title,
  sub,
  time,
  done,
  line,
  padded,
  checklist = false,
  onOpen,
  onTick,
  testID,
}: {
  title: string;
  sub: string;
  time: string;
  done: boolean;
  /** A hairline above it: it follows another row. */
  line: boolean;
  padded: boolean;
  /** The week's checklist row (v70): no lines, a 28 pt circle, its time in plain words, a chevron, a soft press. */
  checklist?: boolean;
  onOpen: () => void;
  onTick: () => void;
  testID: string;
}) {
  const day = useDayLook();
  const [down, setDown] = useState(false);
  return (
    <View
      style={[
        styles.row,
        checklist ? styles.checkRow : line ? styles.line : null,
        checklist && down ? styles.checkDown : null,
      ]}
      testID={testID}
    >
      <Pressable
        accessibilityRole="checkbox"
        accessibilityLabel={`${done ? "Mark not done" : "Mark done"}: ${title}`}
        accessibilityState={{ checked: done }}
        hitSlop={10}
        onPress={onTick}
        style={[
          styles.tick,
          checklist ? styles.bigTick : null,
          done ? { backgroundColor: day.today, borderColor: day.today } : null,
        ]}
        testID={`${testID}-tick`}
      >
        {done ? <TickGlyph size={checklist ? 16 : 14} color={COLORS.accentInk} /> : null}
      </Pressable>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={[title, sub, time].filter(Boolean).join(", ")}
        accessibilityHint="Opens it"
        onPress={onOpen}
        onPressIn={() => setDown(true)}
        onPressOut={() => setDown(false)}
        style={({ pressed }) => [
          styles.open,
          checklist ? styles.checkOpen : padded ? styles.padded : null,
          pressed && !checklist ? styles.pressed : null,
        ]}
        testID={`${testID}-open`}
      >
        <View style={styles.words}>
          <Text style={[styles.title, done ? styles.done : null]} numberOfLines={1}>
            {title}
          </Text>
          {sub ? <Text style={styles.sub}>{sub}</Text> : null}
        </View>
        {time && checklist ? (
          <Text style={styles.plainTime} tabular>
            {time}
          </Text>
        ) : time ? (
          <View style={[styles.badge, { backgroundColor: day.timeBadge }]}>
            <Text style={styles.time} tabular>
              {time}
            </Text>
          </View>
        ) : null}
        {checklist ? (
          <View style={styles.chevron}>
            <ChevronRightGlyph size={18} color={COLORS.ink3} />
          </View>
        ) : null}
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  // `.tsec`: the first list's name sits right under the day, the next one 14 below the rows above it.
  section: { paddingBottom: 2, fontFamily: FONTS.medium, fontSize: 14, lineHeight: 18, color: SECONDARY_TEXT },
  later: { paddingTop: 14 },
  row: { flexDirection: "row", alignItems: "center", gap: 12, minHeight: 52 },
  open: { flex: 1, minWidth: 0, flexDirection: "row", alignItems: "center", gap: 12, alignSelf: "stretch" },
  padded: { paddingVertical: 8 },
  line: { borderTopWidth: 1, borderTopColor: COLORS.line },
  pressed: { opacity: 0.6 },
  tick: {
    width: 24,
    height: 24,
    borderRadius: 12,
    alignItems: "center",
    justifyContent: "center",
    borderWidth: 1.5,
    borderColor: TICK_RING,
  },
  // `.wk-day .dbody .trow`: at least 58 high, 10 in, its fill bleeding 10 past the list's edges, round 14.
  checkRow: { minHeight: 58, marginHorizontal: -10, paddingHorizontal: 10, gap: 14, borderRadius: 14 },
  checkDown: { backgroundColor: COLORS.surface },
  checkOpen: { gap: 14, paddingVertical: 8 },
  bigTick: { width: 28, height: 28, borderRadius: 14 },
  // `.wk-day .dbody .tbadge`: plain, 15/20, quiet.
  plainTime: { fontFamily: FONTS.regular, fontSize: 15, lineHeight: 20, color: SECONDARY_TEXT },
  // `.tchev`: 8 from the time (the row's 14 less 6), in the lighter grey.
  chevron: { marginLeft: -6 },
  words: { flex: 1, minWidth: 0 },
  title: { fontFamily: FONTS.regular, fontSize: 17, lineHeight: 22, color: COLORS.ink },
  done: { color: SECONDARY_TEXT, textDecorationLine: "line-through" },
  // `.tags`: 3 under the title.
  sub: { marginTop: 3, fontFamily: FONTS.regular, fontSize: 14, lineHeight: 18, color: SECONDARY_TEXT },
  badge: { height: 24, paddingHorizontal: 8, borderRadius: 8 },
  time: { fontFamily: FONTS.medium, fontSize: 13, lineHeight: 24, color: COLORS.ink2 },
  more: { paddingVertical: 8, fontFamily: FONTS.regular, fontSize: 14, lineHeight: 18, color: SECONDARY_TEXT },
});
