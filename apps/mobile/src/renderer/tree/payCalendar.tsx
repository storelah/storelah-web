// `payCalendar`: one pay month's dates, Monday first, a small month name above its first date and the 1st, today in a
// circle, and marks for what's on each day (`poc.html` calPage). Tapping a date that has come, or one with something on
// it, marks it like a selected tab and brings the foot of the calendar into view. The rows under it follow the pick, and
// start with a rule (UNDER_GRID): with nothing under the grid, there's no rule either (`.cal-sum:empty`).
import { useContext } from "react";
import { Pressable, StyleSheet, View } from "react-native";

import { formatValue, resolve } from "@storelah/shared/blocks/bind";
import { dayMonth, monthShort } from "@storelah/shared/money/ymd";

import { CapTextScale, Text } from "@/ui/Text";
import { COLORS, FONTS, SECONDARY_TEXT } from "@/ui/tokens";

import { useBound, useStateValue, useTree, type BlockProps } from "./bind";
import type { Day, DayItem } from "./days";
import { Sign } from "./icons";
import { PagerStepContext } from "./pager";

const WEEKDAYS = ["M", "T", "W", "T", "F", "S", "S"];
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
}: {
  day: Day;
  first: boolean;
  on: boolean;
  onPick: () => void;
  showIncome: boolean;
}) {
  const now = day.when === "today";
  const named = first || Number(day.date.slice(8, 10)) === 1;
  const inner = (
    <>
      {named ? <Text style={styles.month}>{monthShort(day.date)}</Text> : null}
      <View style={[styles.number, now ? styles.now : null]}>
        <Text style={[styles.date, now ? styles.dateNow : null]} tabular>
          {Number(day.date.slice(8, 10))}
        </Text>
      </View>
      <View style={styles.marks}>
        {marksOf(day).map((m, i) => (
          <Sign key={i} tone={m.tone} plus={m.plus} />
        ))}
      </View>
    </>
  );
  const box = [styles.cell, on ? styles.on : null];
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
  const days = (resolve(String(node.days), scope) as Day[] | undefined) ?? [];
  const onPick = (date: string) => {
    if (pick === date) {
      setPick(null);
      return;
    }
    setPick(date);
    setTimeout(() => showFoot(pager?.growth() ?? 0), AFTER_LAYOUT_MS);
  };
  return (
    <CapTextScale max={1.3}>
      <View style={styles.weekdays} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
        {WEEKDAYS.map((w, i) => (
          <Text key={i} style={styles.weekday}>
            {w}
          </Text>
        ))}
      </View>
      <View style={styles.grid}>
        {days.length
          ? Array.from({ length: padsBefore(days[0].date) }, (_, i) => <View key={i} style={styles.pad} />)
          : null}
        {days.map((day, i) => (
          <Cell
            key={day.date}
            day={day}
            first={i === 0}
            on={pick === day.date}
            showIncome={!!showIncome}
            onPick={() => onPick(day.date)}
          />
        ))}
      </View>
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
  now: { backgroundColor: COLORS.b2 },
  date: { fontFamily: FONTS.regular, fontSize: 15, lineHeight: 28, color: COLORS.ink },
  dateNow: { fontFamily: FONTS.semibold, color: COLORS.accentInk },
  marks: { flexDirection: "row", justifyContent: "center", gap: 2, height: 14, marginTop: 1 },
});
