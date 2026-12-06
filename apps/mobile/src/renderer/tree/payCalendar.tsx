// `payCalendar`: one pay month's dates, Monday first, a small month name above its first date and the 1st, today in a
// circle of the app's colour, and marks for what's on each day (`poc.html` calPage). Tapping a date that has come, or one
// with something on it, marks it like a selected tab and brings the foot of the calendar into view. The rows under it
// follow the pick, and start with a rule (UNDER_GRID): with nothing under the grid, there's no rule either
// (`.cal-sum:empty`).
//
// In To-do's calendar design (`poc.html` v69 `#cal-card.tcal`, `weekdays: "bar"`): "Mon" to "Sun" in a soft bar of the
// app's colour, taller dates, the dates outside the pay month's left empty to the grid's last week, and with `key` each
// mark's sign and word under the grid.
//
// Revision 8 (`weekdays: "plain"`, `poc.html` v88 calPage, calendarGrid.tsx): the one calendar spec, in the view the
// header's switch sets (`view`): the Heatmap by default, each day filled by what it spent over the pay month's daily plan
// (`heat`), its key "Spent of daily plan:" with a swatch a step; or Activity, a dot for each of money in (up, then down),
// commitments and spending, its key the same three as dots. A tap on a day that has come, or has something on it, picks
// it and opens its sheet (dayCards `in: "sheet"`).
// Round 80 (the founder, 1 Dec: "Maybe have 3 shades of blue before hitting red"): revision 10's percent key (`heat.
// percent`) is drawn in four steps, HEAT_CUTS ("< 33%", "33–66%", "66–100%", "> 100%"), three blues and then red; the
// spec's `steps` and `words` are what the builds before it draw. A spec with no percent key keeps its own steps, its
// last (over plan) still red. Empty days stay unshaded. Round 85's colours are the final ones (tokens.ts HEAT_LIGHT,
// HEAT_DARK); since round 83 a filled day's number is 600, and on the Heatmap a plain day's is in the ink, even one
// still to come.
import { useContext } from "react";
import { Pressable, StyleSheet, View } from "react-native";

import { formatValue, resolve } from "@storelah/shared/blocks/bind";
import { dayMonth, monthName, monthShort } from "@storelah/shared/money/ymd";
import { HEAT_CUTS, heatKeyWords, heatStep, heatWords, monthCells } from "@storelah/shared/render/calendar";

import { CurrencyContext } from "@/lib/currency";
import { CapTextScale, Text } from "@/ui/Text";
import {
  COLORS,
  FONTS,
  useCalendarInk,
  useTheme,
  useThemedStyles,
  type CalendarInk,
  type CalendarStep,
  type ThemeLook,
} from "@/ui/tokens";

import { useBound, useStateValue, useTree, type BlockProps } from "./bind";
import { CalendarGrid, CalendarKey, WeekdayRow, type CellSpec } from "./calendarGrid";
import { useDaySheet } from "./daySheet";
import type { Day, DayItem } from "./days";
import { Sign } from "./icons";
import { useDayLook } from "./look";
import { WeekdayBar } from "./monthGrid";
import { PagerStepContext } from "./pager";
import { weekday } from "./todo";

const WEEKDAYS = ["M", "T", "W", "T", "F", "S", "S"];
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

function itemWords(item: DayItem, showIncome: boolean, currency?: string | null): string {
  if (item.type === "in" && !showIncome) return `${item.what}, amount hidden`;
  return `${item.amount < 0 ? "minus" : item.type === "out" ? "minus" : "plus"} ${formatValue(Math.abs(item.amount), "rmShort", currency)} ${item.what}`;
}

function dayLabel(day: Day, showIncome: boolean, currency?: string | null): string {
  const items = (day.items ?? []).map((i) => itemWords(i, showIncome, currency));
  if (day.limit !== null && day.spent > 0) items.push(`spent ${formatValue(day.spent, "rmShort", currency)}`);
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
  const themed = useThemedStyles(makeThemed);
  const currency = useContext(CurrencyContext);
  const now = day.when === "today";
  const named = first || Number(day.date.slice(8, 10)) === 1;
  const inner = (
    <>
      {named ? <Text style={[styles.month, themed.month]}>{monthShort(day.date)}</Text> : null}
      <View style={[styles.number, now ? { backgroundColor: today } : null]}>
        <Text style={[styles.date, themed.date, now ? [styles.dateNow, themed.dateNow] : null]} tabular>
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
  const box = [styles.cell, bar ? styles.tall : null, on ? themed.on : null];
  if (!canPick(day)) return <View style={box}>{inner}</View>;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={dayLabel(day, showIncome, currency)}
      accessibilityState={{ selected: on }}
      onPress={onPick}
      style={box}
      testID={`date-${day.date}`}
    >
      {inner}
    </Pressable>
  );
}

type Heat = { per: string; steps: number[]; label: string; words: string[]; percent?: boolean };

/** The breaks a `heat` is drawn by: round 80's four for revision 10's percent key, else the spec's own. */
export const heatCuts = (heat: Heat): readonly number[] => (heat.percent ? HEAT_CUTS : heat.steps);

/**
 * Step `step` (1 to `cuts.length + 1`) of a heat's fills: the last is over plan, red, whatever the count; those under it
 * take the blues from the palest.
 */
export const heatFill = (ink: CalendarInk, step: number, cuts: readonly number[]): CalendarStep =>
  step > cuts.length ? ink.heat[ink.heat.length - 1] : ink.heat[step - 1];

/** "Sunday 15 November, today: plus RM 3,300 Salary, spent RM 22, 73% of the daily plan" (`poc.html` v88 calPage). */
export function dayWords(day: Day, showIncome: boolean, perDay: number, currency?: string | null): string {
  const items = (day.items ?? []).map((i) => itemWords(i, showIncome, currency));
  if (day.limit !== null && day.spent > 0)
    items.push(`spent ${formatValue(day.spent, "rmShort", currency)}, ${heatWords(day.spent, perDay)}`);
  const name = `${weekday(day.date)} ${Number(day.date.slice(8, 10))} ${monthName(day.date)}`;
  return `${name}${day.when === "today" ? ", today" : ""}${items.length ? `: ${items.join(", ")}` : ""}`;
}

/** Activity's dots for a day, in order: money in up, money in down, commitments, spending (`.cm`). */
export const dotsOf = (day: Day, ink: CalendarInk): string[] =>
  marksOf(day).map((m) => (m.tone === "in" ? ink.dots.in : m.tone === "commit" ? ink.dots.commit : ink.dots.spend));

/** Revision 8's calendar: the plain grid in the view the switch sets. */
function PlainCalendar({ node }: BlockProps) {
  const scope = useBound(node);

  const ink = useCalendarInk();
  const [pick, setPick] = useStateValue(node.pick as string);
  const [, openSheet] = useDaySheet(node.pick as string);
  const [showIncome] = useStateValue("showIncome");
  const [view] = useStateValue(typeof node.view === "string" ? node.view : undefined);
  const heat = node.heat as Heat | undefined;
  const days = (resolve(String(node.days), scope) as Day[] | undefined) ?? [];
  if (!days.length) return null;
  const perDay = heat ? Number(resolve(heat.per, scope) ?? 0) : 0;
  // The Heatmap unless Activity is picked (round 63), and only with a `heat` to draw it by.
  const heatOn = !!heat && view !== "act";
  const cuts = heat ? heatCuts(heat) : HEAT_CUTS;
  const byDate = new Map(days.map((d) => [d.date, d]));
  const cells = monthCells(days[0].date, days[days.length - 1].date).map((date): CellSpec | null => {
    const day = date ? byDate.get(date) : undefined;
    if (!date || !day) return null;
    const later = day.when === "later";
    const step = heatOn ? heatStep(day.limit === null ? 0 : day.spent, perDay, cuts, later) : 0;
    return {
      date,
      fill: step ? heatFill(ink, step, cuts) : null,
      strong: step > 0,
      later: later && !heatOn,
      today: day.when === "today",
      // The day tapped last (its sheet's), on the grey disc until the month changes (round 93).
      picked: date === pick,
      dots: heatOn ? undefined : dotsOf(day, ink),
      onPress: canPick(day)
        ? () => {
            setPick(date);
            openSheet(date);
          }
        : undefined,
      label: dayWords(day, !!showIncome, perDay, scope.currency),
      testID: `cal-day-${date}`,
    };
  });
  const key = Array.isArray(node.key) ? (node.key as KeyItem[]) : [];
  const dot = (tone: string) => (tone === "in" ? ink.dots.in : tone === "commit" ? ink.dots.commit : ink.dots.spend);
  return (
    <CapTextScale max={1.3}>
      <WeekdayRow />
      <CalendarGrid cells={cells} testID={node.id} />
      {heatOn && heat ? (
        <CalendarKey
          lead={heat.label}
          items={(heat.percent ? heatKeyWords(cuts) : heat.words).map((label, i) => ({
            label,
            swatch: heatFill(ink, i + 1, cuts).fill,
          }))}
          ring={ink.swatchRing}
          leadAbove={heat.percent === true}
          testID={`${node.id}-key-heat`}
        />
      ) : key.length ? (
        <CalendarKey
          items={key.map((k) => ({ label: k.label, dot: dot(k.tone) }))}
          ring={ink.swatchRing}
          testID={`${node.id}-key-activity`}
        />
      ) : null}
    </CapTextScale>
  );
}

export function PayCalendarBlock({ node }: BlockProps) {
  if (node.weekdays === "plain") return <PlainCalendar node={node} />;
  return <LegacyCalendar node={node} />;
}

/** Revision 7's and before: the letters or the tinted bar, the signs, the pick shown under the grid. */
function LegacyCalendar({ node }: BlockProps) {
  const themed = useThemedStyles(makeThemed);
  const t = useTheme();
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
        // Expenses' words in the page's ink: `--td-accent-ink` is To-do's alone.
        <WeekdayBar fill={look.weekdays} ink={t.ink.ink} />
      ) : (
        <View style={styles.weekdays} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
          {WEEKDAYS.map((w, i) => (
            <Text key={i} style={[styles.weekday, themed.weekday]}>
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
              <Text style={[styles.keyWord, themed.keyWord]}>{k.label}</Text>
            </View>
          ))}
        </View>
      ) : null}
    </CapTextScale>
  );
}

const SEVENTH = `${100 / 7}%` as const;

/**
 * What's drawn under the grid starts here: a rule, then the rows (`poc.html` `.cal-sum`). Layout only: each block that
 * spreads it gives the rule the scheme's hairline (`borderTopColor: t.ink.line`, useThemedStyles).
 */
export const UNDER_GRID = { marginTop: 8, paddingTop: 12, borderTopWidth: 1 } as const;

const styles = StyleSheet.create({
  weekdays: { flexDirection: "row", marginTop: 12 },
  weekday: {
    width: SEVENTH,
    textAlign: "center",
    fontFamily: FONTS.regular,
    fontSize: 12,
    lineHeight: 16,
  },
  grid: { flexDirection: "row", flexWrap: "wrap", rowGap: 2, marginTop: 2 },
  pad: { width: SEVENTH, height: 52 },
  // To-do's design: the dates 8 under the weekday bar (`.tcal .cal-wd`), 64 high.
  gridUnderBar: { marginTop: 8 },
  tall: { height: 64, paddingTop: 6 },
  // `.tcal .tkey`: 4 under the grid, wrapping, each sign 11 with its word.
  key: { flexDirection: "row", flexWrap: "wrap", columnGap: 12, rowGap: 4, marginTop: 4 },
  keyItem: { flexDirection: "row", alignItems: "center", gap: 6 },
  keyWord: { fontFamily: FONTS.regular, fontSize: 13, lineHeight: 18 },
  cell: {
    width: SEVENTH,
    height: 52,
    paddingTop: 7,
    borderRadius: 14,
    borderCurve: "continuous",
    borderWidth: 0.5,
    borderColor: "transparent",
  },
  month: {
    position: "absolute",
    left: 0,
    right: 0,
    top: 0,
    textAlign: "center",
    fontFamily: FONTS.regular,
    fontSize: 11,
    lineHeight: 12,
  },
  number: {
    width: 28,
    height: 28,
    borderRadius: 14,
    alignSelf: "center",
    alignItems: "center",
    justifyContent: "center",
  },
  date: { fontFamily: FONTS.regular, fontSize: 15, lineHeight: 28 },
  dateNow: { fontFamily: FONTS.semibold },
  marks: { flexDirection: "row", justifyContent: "center", gap: 2, height: 14, marginTop: 1 },
  // `.tcal .cm`: 4 under the date, 20 high, 3 between the signs.
  marksTall: { alignItems: "center", gap: 3, height: 20, marginTop: 4 },
});

// Colour only, one set per scheme (useThemedStyles).
const makeThemed = (t: ThemeLook) =>
  StyleSheet.create({
    weekday: { color: t.secondaryText },
    keyWord: { color: t.secondaryText },
    on: { backgroundColor: t.ink.bg, borderColor: t.ink.line },
    month: { color: t.secondaryText },
    date: { color: t.ink.ink },
    // Today's number on its disc of the app's colour: white in light, the dark page's own on the colour lifted for dark.
    dateNow: { color: t.dark ? t.ink.bg : COLORS.accentInk },
  });
