// `payCalendar`: one pay month's dates, Monday first, a small month name above its first date and the 1st, today in a
// circle of the app's colour, and marks for what's on each day (`poc.html` calPage). Tapping a date that has come, or one
// with something on it, marks it like a selected tab and brings the foot of the calendar into view. The rows under it
// follow the pick, and start with a rule (UNDER_GRID): with nothing under the grid, there's no rule either
// (`.cal-sum:empty`).
//
// In To-do's calendar design (`poc.html` v69 `#cal-card.tcal`, `weekdays: "bar"`): "Mon" to "Sun" in a soft bar of the
// app's colour, taller dates, the dates outside the pay month's left empty to the grid's last week, and with `key` each
// mark's sign and word under the grid.
import { useContext } from "react";
import { Pressable, StyleSheet, View } from "react-native";

import { formatValue, resolve } from "@storelah/shared/blocks/bind";
import { dayMonth, monthShort } from "@storelah/shared/money/ymd";
import { monthCells } from "@storelah/shared/render/calendar";

import { CapTextScale, Text } from "@/ui/Text";
import { COLORS, FONTS, SECONDARY_TEXT } from "@/ui/tokens";

import { useBound, useStateValue, useTree, type BlockProps } from "./bind";
import type { Day, DayItem } from "./days";
import { Sign } from "./icons";
import { useDayLook } from "./look";
import { PagerStepContext } from "./pager";

const WEEKDAYS = ["M", "T", "W", "T", "F", "S", "S"];
const WEEKDAY_NAMES = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
type KeyItem = { label: string; tone: string; sign: "plus" | "minus" };
/** Long enough for the pick's rows to have laid out, so the foot is measured with them. */
const AFTER_LAYOUT_MS = 60;

/** How many blanks come before a date, Monday first. */
export const padsBefore = (date: string): number => (new Date(`${date}T00:00:00Z`).getUTCDay() + 6) % 7;

/** The day's marks: Money in, up and down, then a commitment, then spending. */
export function marksOf(day: Day): { tone: string; plus: boolean }[] {
  const items = day.items ?? [];
  const marks: { tone: string; plus: boolean }[] = [];
  if (items.some((i) => i.type === "in" && i.amount >= 0)) marks.push({ tone: "in", plus: true });
  if (items.some((i) => i.type === "in" && i.amount < 0)) marks.push({ tone: "in", plus: false });
  if (items.some((i) => i.type === "out")) marks.push({ tone: "commit", plus: false });
  if (day.limit !== null && day.spent > 0) marks.push({ tone: "spend", plus: false });
  return marks;
}

/** Whether a date can be tapped: it has come, or has something on it. */
export const canPick = (day: Day): boolean => day.limit !== null || (day.items ?? []).length > 0;

function itemWords(item: DayItem, showIncome: boolean): string {
  if (item.type === "in" && !showIncome) return `${item.what}, amount hidden`;
  return `${item.amount < 0 ? "minus" : item.type === "out" ? "minus" : "plus"} ${formatValue(Math.abs(item.amount), "rmShort")} ${item.what}`;
}

function dayLabel(day: Day, showIncome: boolean): string {
  const items = (day.items ?? []).map((i) => itemWords(i, showIncome));
  if (day.limit !== null && day.spent > 0) items.push(`spent ${formatValue(day.spent, "rmShort")}`);
  return `${dayMonth(day.date)}${items.length ? `: ${items.join(", ")}` : ""}`;
}

function Cell({
  day,
  first,
  on,
  onPick,
  showIncome,
  bar,
  today,
}: {
  day: Day;
  first: boolean;
  on: boolean;
  onPick: () => void;
  showIncome: boolean;
  bar: boolean;
  today: string;
}) {
  const now = day.when === "today";
  const named = first || Number(day.date.slice(8, 10)) === 1;
  const inner = (
    <>
      {named ? <Text style={styles.month}>{monthShort(day.date)}</Text> : null}
      <View style={[styles.number, now ? { backgroundColor: today } : null]}>
        <Text style={[styles.date, now ? styles.dateNow : null]} tabular>
          {Number(day.date.slice(8, 10))}
        </Text>
      </View>
      <View style={[styles.marks, bar ? styles.marksTall : null]}>
        {marksOf(day).map((m, i) => (
          <Sign key={i} tone={m.tone} plus={m.plus} />
        ))}
      </View>
    </>
  );
  const box = [styles.cell, bar ? styles.tall : null, on ? styles.on : null];
  if (!canPick(day)) return <View style={box}>{inner}</View>;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={dayLabel(day, showIncome)}
      accessibilityState={{ selected: on }}
      onPress={onPick}
      style={box}
      testID={`date-${day.date}`}
    >
      {inner}
    </Pressable>
  );
}

export function PayCalendarBlock({ node }: BlockProps) {
  const scope = useBound(node);
  const { showFoot } = useTree();
  const pager = useContext(PagerStepContext);
  const [pick, setPick] = useStateValue(node.pick as string);
  const [showIncome] = useStateValue("showIncome");
  const look = useDayLook();
  const bar = node.weekdays === "bar";
  const key = Array.isArray(node.key) ? (node.key as KeyItem[]) : [];
  const days = (resolve(String(node.days), scope) as Day[] | undefined) ?? [];
  // To-do's design fills the grid's last week with empty cells, so the key always sits under a whole row.
  const after =
    bar && days.length
      ? monthCells(days[0].date, days[days.length - 1].date).length - padsBefore(days[0].date) - days.length
      : 0;
  const onPick = (date: string) => {
    if (pick === date) {
      setPick(null);
      return;
    }
    setPick(date);
    setTimeout(() => showFoot(pager?.growth() ?? 0), AFTER_LAYOUT_MS);
  };
  const pad = (k: string) => <View key={k} style={[styles.pad, bar ? styles.tall : null]} />;
  return (
    <CapTextScale max={1.3}>
      {bar ? (
        <View
          style={[styles.bar, { backgroundColor: look.weekdays }]}
          accessibilityElementsHidden
          importantForAccessibility="no-hide-descendants"
        >
          {WEEKDAY_NAMES.map((w) => (
            <Text key={w} style={styles.barDay}>
              {w}
            </Text>
          ))}
        </View>
      ) : (
        <View style={styles.weekdays} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
          {WEEKDAYS.map((w, i) => (
            <Text key={i} style={styles.weekday}>
              {w}
            </Text>
          ))}
        </View>
      )}
      <View style={[styles.grid, bar ? styles.gridUnderBar : null]} testID={node.id}>
        {days.length ? Array.from({ length: padsBefore(days[0].date) }, (_, i) => pad(`b${i}`)) : null}
        {days.map((day, i) => (
          <Cell
            key={day.date}
            day={day}
            first={i === 0}
            on={pick === day.date}
            showIncome={!!showIncome}
            onPick={() => onPick(day.date)}
            bar={bar}
            today={look.today}
          />
        ))}
        {Array.from({ length: after }, (_, i) => pad(`a${i}`))}
      </View>
      {key.length ? (
        <View style={styles.key} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
          {key.map((k) => (
            <View key={k.label} style={styles.keyItem}>
              <Sign tone={k.tone} plus={k.sign === "plus"} size={11} />
              <Text style={styles.keyWord}>{k.label}</Text>
            </View>
          ))}
        </View>
      ) : null}
    </CapTextScale>
  );
}

const SEVENTH = `${100 / 7}%` as const;

/** What's drawn under the grid starts here: a rule, then the rows (`poc.html` `.cal-sum`). */
export const UNDER_GRID = { marginTop: 8, paddingTop: 12, borderTopWidth: 1, borderTopColor: COLORS.line } as const;

const styles = StyleSheet.create({
  weekdays: { flexDirection: "row", marginTop: 12 },
  weekday: {
    width: SEVENTH,
    textAlign: "center",
    fontFamily: FONTS.regular,
    fontSize: 12,
    lineHeight: 16,
    color: SECONDARY_TEXT,
  },
  grid: { flexDirection: "row", flexWrap: "wrap", rowGap: 2, marginTop: 2 },
  pad: { width: SEVENTH, height: 52 },
  // `.tcal .cal-wd`: 30 high, round, 16 under the header, the names in medium; the dates 8 under it, 64 high.
  bar: {
    flexDirection: "row",
    alignItems: "center",
    height: 30,
    marginTop: 16,
    borderRadius: 10,
    borderCurve: "continuous",
  },
  barDay: {
    width: SEVENTH,
    textAlign: "center",
    fontFamily: FONTS.medium,
    fontSize: 13,
    lineHeight: 18,
    color: COLORS.ink,
  },
  gridUnderBar: { marginTop: 8 },
  tall: { height: 64, paddingTop: 6 },
  // `.tcal .tkey`: 4 under the grid, wrapping, each sign 11 with its word.
  key: { flexDirection: "row", flexWrap: "wrap", columnGap: 12, rowGap: 4, marginTop: 4 },
  keyItem: { flexDirection: "row", alignItems: "center", gap: 6 },
  keyWord: { fontFamily: FONTS.regular, fontSize: 13, lineHeight: 18, color: SECONDARY_TEXT },
  cell: {
    width: SEVENTH,
    height: 52,
    paddingTop: 7,
    borderRadius: 14,
    borderCurve: "continuous",
    borderWidth: 0.5,
    borderColor: "transparent",
  },
  on: { backgroundColor: COLORS.bg, borderColor: COLORS.line },
  month: {
    position: "absolute",
    left: 0,
    right: 0,
    top: 0,
    textAlign: "center",
    fontFamily: FONTS.regular,
    fontSize: 11,
    lineHeight: 12,
    color: SECONDARY_TEXT,
  },
  number: {
    width: 28,
    height: 28,
    borderRadius: 14,
    alignSelf: "center",
    alignItems: "center",
    justifyContent: "center",
  },
  date: { fontFamily: FONTS.regular, fontSize: 15, lineHeight: 28, color: COLORS.ink },
  dateNow: { fontFamily: FONTS.semibold, color: COLORS.accentInk },
  marks: { flexDirection: "row", justifyContent: "center", gap: 2, height: 14, marginTop: 1 },
  // `.tcal .cm`: 4 under the date, 20 high, 3 between the signs.
  marksTall: { alignItems: "center", gap: 3, height: 20, marginTop: 4 },
});
