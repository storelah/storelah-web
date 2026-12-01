// What To-do's blocks share (`poc.html` tdRow, tdOnDay): the lists a card names, each list's to-dos on a day from its
// `days` read, the day the week or the month has picked, and a to-do's row: its tick, its title with its list's
// `subField` under it, and its time as a soft badge. A tap on the row opens it; the tick marks it done or open again. A
// to-do is open unless it's done (isYes: never set is open).
//
// The week's rows are a checklist (`checklist`, `poc.html` v70 `.wk-day .dbody .trow`): no lines, a larger circle in a
// lighter ring, the title alone (struck through once done), its time as plain grey words, and a chevron to its
// preview; the row lights up softly while pressed. A day sheet's rows are v88's single line (`sheet`, `.tl-row`,
// tdLine): 52 high with a hairline between them, a 20 pt ring in a 44 pt target that fills To-do's orange with a white
// tick once done, the title (struck through, grey, once done) and its time in grey on the right.
//
// A row's badge (revision 9, round 51, `poc.html` `.pri-b`): "High" before its time for a High priority, Low and
// Normal nothing (the block's `badge`): a 20 pt pill on the soft grey, Medium 12/16 in the app's ink, faded once done.
import { useState } from "react";
import { Pressable, StyleSheet, View } from "react-native";

import { plainText, resolve, type BindScope } from "@storelah/shared/blocks/bind";
import { clockTime } from "@storelah/shared/format";
import type { BlockRow } from "@storelah/shared/records/component-data";
import { isYes } from "@storelah/shared/records/filters";
import { shownValue, type TableField } from "@storelah/shared/templates/data-view";
import { mixHex } from "@storelah/shared/theme/chart";

import { useAppBundle } from "@/lib/api/queries/apps";
import { Text } from "@/ui/Text";
import {
  COLORS,
  FONTS,
  TBADGE,
  TBADGE_WORDS,
  TICK_FILL,
  TODO_LOOK,
  TODO_POSTER,
  lookInk,
  useLookInk,
  useShelfInk,
  useTheme,
  useThemedStyles,
  type ThemeLook,
} from "@/ui/tokens";

import type { Collection } from "../views/view";
import { useTree, type TreeNode } from "./bind";
import { ChevronRightGlyph, TickGlyph } from "./icons";
import { useDayLook } from "./look";
import { stateOnPage } from "./store";

/** A list as a To-do block names it: its words, its days read, its tone, and the field under a to-do's title. */
export type ListSpec = { label: string; days: string; tone: string; subField?: string };
/** A list's to-dos on one day: the rows its read sends (24 at most) and how many it has. */
export type ListDay = { list: ListSpec; rows: BlockRow[]; count: number };

/**
 * A day sheet's tick (`.tl-row .w-tick`): a 20 pt ring in a 44 pt target, the target pulled `reach` into the sheet's
 * left gutter (the board's -12 px) so the ring sits at the row's edge. React Native drops a touch outside a view
 * that clips, and a scroll always does, so the day sheet's scroll reaches as far into the gutter (DaySheet, Drawer's
 * `reach`) and the whole 44 pt takes a tap.
 */
export const SHEET_TICK = { ring: 20, hit: 44, reach: 12 };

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

/** A to-do's time as a day, a set and a day sheet sort it (tdByWhen): its time, else "~", after every time. */
export const timeKey = (row: BlockRow, timeField: string | undefined): string =>
  timeField && typeof row.data[timeField] === "string" && row.data[timeField] ? (row.data[timeField] as string) : "~";

/** In order by `key`, keeping the lists' order where two are level (Array sort is stable). */
export function byKey<T>(rows: readonly T[], key: (r: T) => string): T[] {
  return [...rows].sort((a, b) => {
    const [ka, kb] = [key(a), key(b)];
    return ka < kb ? -1 : ka > kb ? 1 : 0;
  });
}

/**
 * The lists' to-dos on a day as one list in time order (`poc.html` v70 tdDayList, v88 tdLines): Work's and Personal's
 * together, timed ones soonest first, untimed after them in their lists' order.
 */
export const oneList = (days: readonly ListDay[], timeField: string | undefined): { row: BlockRow; list: ListSpec }[] =>
  byKey(
    days.flatMap((d) => d.rows.map((row) => ({ row, list: d.list }))),
    (r) => timeKey(r.row, timeField),
  );

/** How many to-dos the lists have on the day past the rows their reads send: a `more` line's count. */
export const moreOf = (days: readonly ListDay[]): number =>
  days.reduce((n, d) => n + Math.max(0, d.count - d.rows.length), 0);

/**
 * A row's badge, as its block's `badge` says it: its words when the row's field holds the value named ("High" for a
 * High priority), else none.
 */
export function badgeOf(node: TreeNode, row: BlockRow): string {
  const badge = node.badge as { field?: unknown; is?: unknown; text?: unknown } | undefined;
  if (!badge || typeof badge.field !== "string" || typeof badge.text !== "string") return "";
  return row.data[badge.field] === badge.is ? badge.text : "";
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

/**
 * Whether the tables these reads read hold any entry at all, done or undated: what Data counts (the bundle's
 * `recordCount`). True while it isn't known (the bundle loading, a table with no count), so nothing says "No to-dos
 * yet" before it knows.
 */
export function useAnyRows(refs: readonly string[]): boolean {
  const { config, slug } = useTree();
  const { data: bundle } = useAppBundle(slug);
  const reads = (config.reads ?? {}) as Record<string, { table?: string }>;
  const tables = new Set(refs.map((ref) => reads[readName(ref)]?.table ?? config.collection));
  const counts = (bundle?.collections ?? []).filter((c) => tables.has(c.key)).map((c) => c.recordCount);
  if (!counts.length || counts.some((n) => typeof n !== "number")) return true;
  return counts.some((n) => (n ?? 0) > 0);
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
  const themed = useThemedStyles(makeThemed);
  const timeField = typeof node.timeField === "string" ? node.timeField : undefined;
  return days
    .filter((d) => d.rows.length > 0)
    .map(({ list, rows, count }, k) => {
      const col = colOf(list.days);
      const left = count - rows.length;
      return (
        <View key={list.label} testID={`list-${list.label}`}>
          {named ? (
            <Text style={[styles.section, themed.secondary, k > 0 ? styles.later : null]}>{list.label}</Text>
          ) : null}
          {rows.map((row, i) => (
            <TodoRow
              key={row.id}
              title={fieldWords(col, String(node.titleField), row)}
              sub={fieldWords(col, list.subField, row)}
              time={
                timeField && typeof row.data[timeField] === "string" ? clockTime(row.data[timeField] as string) : ""
              }
              badge={badgeOf(node, row)}
              done={isDone(row, config.doneField)}
              line={i > 0}
              padded={padded}
              onOpen={() => run(node.tap, { ...scope, item: row })}
              onTick={() => run(node.tick, { ...scope, item: row })}
              testID={`todo-${row.id}`}
            />
          ))}
          {left > 0 && typeof node.more === "string" ? (
            <Text style={[styles.more, themed.secondary]}>
              {plainText(node.more, { ...scope, item: { more: left } })}
            </Text>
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
  badge = "",
  done,
  line,
  padded,
  checklist = false,
  sheet = false,
  onOpen,
  onTick,
  testID,
}: {
  title: string;
  sub: string;
  time: string;
  /** Its badge's words before its time ("High"), or none. */
  badge?: string;
  done: boolean;
  /** A hairline above it: it follows another row. */
  line: boolean;
  padded: boolean;
  /** The week's checklist row (v70): no lines, a 28 pt circle, its time in plain words, a chevron, a soft press. */
  checklist?: boolean;
  /** A day sheet's row (v88 `.tl-row`): a 20 pt ring in a 44 pt target, To-do's orange once done, its time in grey. */
  sheet?: boolean;
  onOpen: () => void;
  onTick: () => void;
  testID: string;
}) {
  const day = useDayLook();
  const { accentInk } = useLookInk();
  const t = useTheme();
  const themed = useThemedStyles(makeThemed);
  // The sheet's ring before and once done (`.tl-row .w-tick i`, `.on i`): `--shf-tick`, then To-do's `--c-spent` with
  // the page's colour for its tick; the week's tick once done is white on it, To-do's dark brown in dark (board pass 3:
  // white on the dark peach #ffc078 is 1.6:1).
  const ring = useShelfInk().tick;
  const sheetFill = t.dark ? lookInk(TODO_LOOK, "dark").accent : TICK_FILL;
  const tickInk = t.dark ? TODO_POSTER.ink : COLORS.accentInk;
  const [down, setDown] = useState(false);
  return (
    <View
      style={[
        styles.row,
        checklist ? styles.checkRow : line ? [styles.line, themed.line] : null,
        sheet ? styles.sheetRow : null,
        checklist && down ? themed.surface : null,
      ]}
      testID={testID}
    >
      <Pressable
        accessibilityRole="checkbox"
        accessibilityLabel={`${done ? "Mark not done" : "Mark done"}: ${title}`}
        accessibilityState={{ checked: done }}
        // The sheet's ring sits in a whole 44 pt target of its own rather than reaching past it; the target is pulled
        // SHEET_TICK.reach into the gutter, and the day sheet's scroll reaches as far, so all of it is inside the clip.
        hitSlop={sheet ? undefined : 10}
        onPress={onTick}
        style={
          sheet
            ? styles.ringHit
            : [
                styles.tick,
                themed.tick,
                checklist ? styles.bigTick : null,
                done ? { backgroundColor: day.today, borderColor: day.today } : null,
              ]
        }
        testID={`${testID}-tick`}
      >
        {sheet ? (
          <View
            style={[
              styles.ring,
              { borderColor: ring },
              done ? { backgroundColor: sheetFill, borderColor: sheetFill } : null,
            ]}
            testID={`${testID}-ring`}
          >
            {done ? <TickGlyph size={12} color={t.ink.bg} /> : null}
          </View>
        ) : done ? (
          <TickGlyph size={checklist ? 16 : 14} color={tickInk} />
        ) : null}
      </Pressable>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={[title, sub, badge, time].filter(Boolean).join(", ")}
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
          <Text
            style={[
              styles.title,
              themed.ink,
              sheet ? styles.sheetTitle : null,
              done ? [styles.done, themed.secondary] : null,
            ]}
            numberOfLines={1}
          >
            {title}
          </Text>
          {sub ? <Text style={[styles.sub, themed.secondary]}>{sub}</Text> : null}
        </View>
        {badge ? (
          <View style={[styles.flag, themed.surface, done ? styles.flagDone : null]} testID={`${testID}-badge`}>
            <Text style={[styles.flagWords, { color: accentInk }]}>{badge}</Text>
          </View>
        ) : null}
        {time && (checklist || sheet) ? (
          <Text style={[sheet ? styles.sheetTime : styles.plainTime, themed.secondary]} tabular>
            {time}
          </Text>
        ) : time ? (
          <View style={[styles.badge, themed.badge]} testID={`${testID}-time`}>
            <Text style={[styles.time, themed.ink2]} tabular>
              {time}
            </Text>
          </View>
        ) : null}
        {checklist ? (
          <View style={styles.chevron}>
            <ChevronRightGlyph size={18} color={t.ink.ink3} />
          </View>
        ) : null}
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  // `.tsec`: the first list's name sits right under the day, the next one 14 below the rows above it.
  section: { paddingBottom: 2, fontFamily: FONTS.medium, fontSize: 14, lineHeight: 18 },
  later: { paddingTop: 14 },
  row: { flexDirection: "row", alignItems: "center", gap: 12, minHeight: 52 },
  open: { flex: 1, minWidth: 0, flexDirection: "row", alignItems: "center", gap: 12, alignSelf: "stretch" },
  padded: { paddingVertical: 8 },
  line: { borderTopWidth: 1 },
  pressed: { opacity: 0.6 },
  tick: {
    width: 24,
    height: 24,
    borderRadius: 12,
    alignItems: "center",
    justifyContent: "center",
    borderWidth: 1.5,
  },
  // `.wk-day .dbody .trow`: at least 58 high, 10 in, its fill bleeding 10 past the list's edges, round 14.
  checkRow: { minHeight: 58, marginHorizontal: -10, paddingHorizontal: 10, gap: 14, borderRadius: 14 },
  checkOpen: { gap: 14, paddingVertical: 8 },
  bigTick: { width: 28, height: 28, borderRadius: 14 },
  // `.wk-day .dbody .tbadge`: plain, 15/20, quiet.
  plainTime: { fontFamily: FONTS.regular, fontSize: 15, lineHeight: 20 },
  // `.tl-row`: its first column 38, the 44 target reaching 12 past the row's edge, the title 38 in; the ring 20 with a
  // 1 pt edge; the title 400 16/22; the time 400 14/20, grey (`#display .tl-row .tt`, `#display .w-r`).
  sheetRow: { gap: 0 },
  ringHit: {
    width: SHEET_TICK.hit,
    height: SHEET_TICK.hit,
    marginLeft: -SHEET_TICK.reach,
    marginRight: 6,
    alignItems: "center",
    justifyContent: "center",
  },
  ring: {
    width: SHEET_TICK.ring,
    height: SHEET_TICK.ring,
    borderRadius: 10,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  sheetTitle: { fontSize: 16 },
  sheetTime: { fontFamily: FONTS.regular, fontSize: 14, lineHeight: 20 },
  // `.tchev`: 8 from the time (the row's 14 less 6), in the lighter grey.
  chevron: { marginLeft: -6 },
  words: { flex: 1, minWidth: 0 },
  title: { fontFamily: FONTS.regular, fontSize: 17, lineHeight: 22 },
  done: { textDecorationLine: "line-through" },
  // `.tags`: 3 under the title.
  sub: { marginTop: 3, fontFamily: FONTS.regular, fontSize: 14, lineHeight: 18 },
  // `.tbadge`: the time on a soft grey badge, as a preview's badges.
  badge: TBADGE,
  time: TBADGE_WORDS,
  more: { paddingVertical: 8, fontFamily: FONTS.regular, fontSize: 14, lineHeight: 18 },
  // `#display .pri-b`: a 20 pt pill, 8 in, on the soft grey, Medium 12/16 in the app's ink (To-do's #c2410c, 4.8:1 on
  // it); `.tl-row.done .pri-b` at .55. It sits 8 before the time (`.tl-end` gap) and 12 from the title.
  flag: {
    height: 20,
    paddingHorizontal: 8,
    borderRadius: 10,
    justifyContent: "center",
    marginRight: -4,
  },
  flagDone: { opacity: 0.55 },
  flagWords: { fontFamily: FONTS.medium, fontSize: 12, lineHeight: 16 },
});

// Colour only, one set per scheme (useThemedStyles): the page's inks, its hairline and grey, the tick's ring
// (`--tick-ring`), and the time's badge (`.tbadge`: the ink at 7% over the card's grey, its words in ink-2).
const makeThemed = (t: ThemeLook) =>
  StyleSheet.create({
    ink: { color: t.ink.ink },
    ink2: { color: t.ink.ink2 },
    secondary: { color: t.secondaryText },
    line: { borderTopColor: t.ink.line },
    surface: { backgroundColor: t.ink.surface },
    tick: { borderColor: t.tickRing },
    badge: { backgroundColor: mixHex(t.ink.ink, t.ink.surface, 0.07) },
  });
