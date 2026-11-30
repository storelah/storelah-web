// `monthGrid`: the page's month, Monday first, as Expenses' calendar draws it (`poc.html` tdMonthPage, `.tcal .cd`),
// under its own weekday bar ("Mon" to "Sun" in a soft rounded bar of the app's colour): each date with a badge per list
// of how many are still to do, today in a filled circle of the app's colour, no leading zeros. The days of the months
// either side aren't shown: their cells in the first and last weeks stay empty (`poc.html` v69 `.cd.out`, hidden; the
// shared monthCells). With `key`, a dot and the name of each list under the
// grid (`.tkey`). A tap picks a date and brings the foot of the card into view; a tap on the date picked unpicks it.
//
// With `shade` (revision 8, `poc.html` v88 tdMonthPage, calendarGrid.tsx): the one calendar spec, each date shaded by
// how many of its to-dos are left (1 to 5 or more, its number in the step's ink), no badges, the date marks, and the key
// "To-dos" with a swatch a step. A tap on any date picks it and opens its sheet (listCards `in: "sheet"`).
import { useContext } from "react";
import { Pressable, StyleSheet, View } from "react-native";

import { monthName } from "@storelah/shared/money/ymd";
import { monthCells, shadeStep } from "@storelah/shared/render/calendar";

import { CapTextScale, Text } from "@/ui/Text";
import { COLORS, FONTS, SECONDARY_TEXT, useCalendarInk } from "@/ui/tokens";

import { useBound, useStateValue, useTree, type BlockProps } from "./bind";
import { CalendarGrid, CalendarKey, markOf, WeekdayRow, type CellSpec } from "./calendarGrid";
import { useDaySheet } from "./daySheet";
import { listBadge, toneColor, useDayLook } from "./look";
import { PagerStepContext } from "./pager";
import { listsIn, listsOn, pickedDay, weekday } from "./todo";
import { tileCounts } from "./weekTiles";

const WEEKDAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
/** Long enough for the picked date's lists to have laid out, so the foot is measured with them. */
const AFTER_LAYOUT_MS = 60;

/**
 * "Mon" to "Sun" in a soft rounded bar of the app's colour (`poc.html` `.tcal .cal-wd`): over To-do's month and over
 * Expenses' calendar in its design (payCalendar, `weekdays: "bar"`), each with its own fill and ink.
 */
export function WeekdayBar({ fill, ink }: { fill: string; ink: string }) {
  return (
    <View
      style={[styles.weekdays, { backgroundColor: fill }]}
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
    >
      {WEEKDAYS.map((w) => (
        <Text key={w} style={[styles.weekday, { color: ink }]}>
          {w}
        </Text>
      ))}
    </View>
  );
}

/** A list's badge: how many are still to do (`poc.html` `.lb`). */
export function ListBadge({
  tone,
  n,
  ground,
  big = false,
}: {
  tone: string;
  n: number;
  ground?: string;
  big?: boolean;
}) {
  const look = listBadge(tone, ground);
  return (
    <View style={[styles.badge, big ? styles.big : null, { backgroundColor: look.backgroundColor }]}>
      <Text style={[styles.badgeN, big ? styles.bigN : null, { color: look.color }]} tabular>
        {n}
      </Text>
    </View>
  );
}

type Shade = { label: string; steps: string[] };

/** "Friday 13 November: 2 to-dos left", "…, today: all done", "…: nothing" (`poc.html` v88 tdDayLabel). */
export function shadeWords(date: string, isToday: boolean, left: number, any: boolean): string {
  const said = left ? `${left} to-do${left === 1 ? "" : "s"} left` : any ? "all done" : "nothing";
  return `${weekday(date)} ${Number(date.slice(8, 10))} ${monthName(date)}${isToday ? ", today" : ""}: ${said}`;
}

/** Revision 8's month: shaded by what's left, the date marks, a tap opens the day's sheet. */
function ShadedMonth({ node, shade }: BlockProps & { shade: Shade }) {
  const scope = useBound(node);
  const { config, today } = useTree();
  const ink = useCalendarInk();
  const [stored, setPick] = useStateValue(String(node.pick));
  const [, openSheet] = useDaySheet(String(node.pick));
  const { from, to } = (scope.page ?? {}) as { from?: string; to?: string };
  if (!from || !to) return null;
  const lists = listsIn(node);
  const picked = pickedDay(stored, String(node.pick), scope, config, null);
  const holdsToday = today >= from && today <= to;
  const cells = monthCells(from, to).map((date): CellSpec | null => {
    if (!date) return null;
    const days = listsOn(lists, scope, date);
    const { left } = tileCounts(days, config.doneField);
    const n = left.reduce((sum, l) => sum + l.n, 0);
    const step = shadeStep(n);
    return {
      date,
      fill: step ? ink.shade[step - 1] : null,
      later: date > today,
      today: date === today,
      mark: markOf(date, picked, today, holdsToday),
      onPress: () => {
        setPick(date);
        openSheet(date);
      },
      label: shadeWords(
        date,
        date === today,
        n,
        days.some((d) => d.count > 0),
      ),
      selected: picked === date,
      testID: `date-${date}`,
    };
  });
  return (
    <CapTextScale max={1.3}>
      <WeekdayRow />
      <CalendarGrid cells={cells} testID={node.id} />
      <CalendarKey
        lead={shade.label}
        items={shade.steps.map((label, i) => ({ label, swatch: ink.shade[i]?.fill }))}
        ring={ink.swatchRing}
        testID={`${node.id}-key`}
      />
    </CapTextScale>
  );
}

export function MonthGridBlock({ node }: BlockProps) {
  const shade = node.shade as Shade | undefined;
  if (shade && Array.isArray(shade.steps)) return <ShadedMonth node={node} shade={shade} />;
  return <BadgedMonth node={node} />;
}

/** Revision 7's and before: a badge per list under each date, the lists' key, the pick shown under the grid. */
function BadgedMonth({ node }: BlockProps) {
  const scope = useBound(node);
  const { config, today, showFoot } = useTree();
  const day = useDayLook();
  const pager = useContext(PagerStepContext);
  const [stored, setPick] = useStateValue(String(node.pick));
  const { from, to } = (scope.page ?? {}) as { from?: string; to?: string };
  if (!from || !to) return null;
  const lists = listsIn(node);
  const picked = pickedDay(stored, String(node.pick), scope, config, null);
  const onPick = (date: string) => {
    if (picked === date) {
      setPick(null);
      return;
    }
    setPick(date);
    setTimeout(() => showFoot(pager?.growth() ?? 0), AFTER_LAYOUT_MS);
  };
  // The days of the months either side: empty cells, so the grid is whole weeks.
  const out = (k: number) => <View key={`out-${k}`} style={[styles.cell, styles.out]} />;
  return (
    <CapTextScale max={1.3}>
      <WeekdayBar fill={day.weekdays} ink={day.todayInk} />
      <View style={styles.grid} testID={node.id}>
        {monthCells(from, to).map((date, k) => {
          if (!date) return out(k);
          const { left, rest } = tileCounts(listsOn(lists, scope, date), config.doneField);
          const now = date === today;
          const on = date === picked;
          const said = left.length
            ? `${left.map((l) => `${l.n} ${l.label}`).join(", ")} to do`
            : rest === "allDone"
              ? "all done"
              : "nothing";
          return (
            <Pressable
              key={date}
              accessibilityRole="button"
              accessibilityLabel={`${weekday(date)} ${Number(date.slice(8, 10))} ${monthName(date)}: ${said}`}
              accessibilityState={{ selected: on }}
              onPress={() => onPick(date)}
              style={[styles.cell, on ? styles.on : null]}
              testID={`date-${date}`}
            >
              <View style={[styles.number, now ? { backgroundColor: day.today } : null]}>
                <Text style={[styles.date, now ? styles.dateNow : null]} tabular>
                  {Number(date.slice(8, 10))}
                </Text>
              </View>
              <View style={styles.marks}>
                {left.map((l) => (
                  <ListBadge key={l.label} tone={l.tone} n={l.n} />
                ))}
              </View>
            </Pressable>
          );
        })}
      </View>
      {node.key ? (
        <View style={styles.key} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
          {lists.map((l) => (
            <View key={l.label} style={styles.keyItem}>
              <View style={[styles.keyDot, { backgroundColor: toneColor(l.tone) }]} />
              <Text style={styles.keyWord}>{l.label}</Text>
            </View>
          ))}
        </View>
      ) : null}
    </CapTextScale>
  );
}

const SEVENTH = `${100 / 7}%` as const;

const styles = StyleSheet.create({
  // `.tcal .cal-wd`: 30 high, round, 16 under the header; the dates 8 under it.
  weekdays: {
    flexDirection: "row",
    alignItems: "center",
    height: 30,
    marginTop: 16,
    borderRadius: 10,
    borderCurve: "continuous",
  },
  weekday: {
    width: SEVENTH,
    textAlign: "center",
    fontFamily: FONTS.medium,
    fontSize: 13,
    lineHeight: 18,
  },
  grid: { flexDirection: "row", flexWrap: "wrap", rowGap: 2, marginTop: 8 },
  cell: {
    width: SEVENTH,
    height: 64,
    justifyContent: "center",
    borderRadius: 14,
    borderCurve: "continuous",
    borderWidth: 0.5,
    borderColor: "transparent",
  },
  out: { borderWidth: 0 },
  on: { backgroundColor: COLORS.bg, borderColor: COLORS.line },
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
  marks: { flexDirection: "row", justifyContent: "center", gap: 3, height: 20, marginTop: 4 },
  badge: {
    minWidth: 20,
    height: 20,
    paddingHorizontal: 5,
    borderRadius: 10,
    alignItems: "center",
    justifyContent: "center",
  },
  big: { minWidth: 22, height: 22, borderRadius: 11 },
  badgeN: { fontFamily: FONTS.semibold, fontSize: 12, lineHeight: 14 },
  bigN: { fontSize: 13, lineHeight: 16 },
  // `.tkey`: 4 under the grid, a dot of 8 in each list's ink and its name.
  key: { flexDirection: "row", gap: 12, marginTop: 4 },
  keyItem: { flexDirection: "row", alignItems: "center", gap: 6 },
  keyDot: { width: 8, height: 8, borderRadius: 4 },
  keyWord: { fontFamily: FONTS.regular, fontSize: 13, lineHeight: 18, color: SECONDARY_TEXT },
});
