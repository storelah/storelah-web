// Pick a day (board v120 round 93, `.alert.n-pop` and `dpOpen`): the one control for picking a date, a month in a centred
// popup in the alert's frame (radius 28 on the page's white, the dark page's raised grey in dark, over the scrim). It
// opens on the day set (else today's month) and steps month by month with ‹ and › beside Close; the month is its title,
// 600 17/22. Days run Monday first in 44 pt rows, each number centred on a 38 pt rounded square (radius 10, round 97).
// A day with reminders has its square tinted by how many (round 97, "heatmap or activities. light blue to darker light
// blue": one, two, three, four or more, PICK_HEAT), its number in the heat's ink; there is no dot. Today is its number
// in 600 over a 2 pt line, 4 under its baseline; the day set sits on the soft grey square, its number in ink, in place
// of any tint: no blue on a date's mark (founder, 1 Dec). Days outside `min` and `max` are faint and take no
// tap. A tap on a day picks it and closes; a tap outside, Close or Android's back closes with nothing picked. Wheels stay
// for a time, and a day of the month stays a number (not a date).
//
// Motion: the alert's entrance, 220 ms from a little larger and clear (scale 1.06), the scrim fading in with it; a month
// flipped inside doesn't replay it. Reduce Motion: no movement, at once. Closing is at once, as an alert's is.
import { useEffect, useMemo, useState } from "react";
import { Keyboard, Modal, Pressable, StyleSheet, useWindowDimensions, View } from "react-native";
import Animated, { useAnimatedStyle, useReducedMotion, useSharedValue, withTiming } from "react-native-reanimated";

import { monthCells } from "@storelah/shared/render/calendar";

import { Icon } from "./Icon";
import { EASE_PAGER } from "./motion";
import { PressableScale } from "./Pressable";
import { CapTextScale, Text } from "./Text";
import { heatStep } from "@storelah/shared/notify/timeline";

import { DAY_FAINT, FONTS, PICK_HEAT, PICKED_RADIUS, TEXT, useSchemed, useTheme } from "./tokens";
import { Underline } from "./Underline";

const WEEKDAY_HEAD = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
const WEEKDAY_LONG = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const MONTH_LONG = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
];

/**
 * The popup's measures (`.alert.n-pop`, `.n-cal`): 345 wide (16 clear of a narrower screen's sides), radius 28, 14 over
 * and 16 round its content; the head 44 high, its 32 pt buttons radius 10, 8 apart, Close 16 further; the weekdays 12
 * under it; 44 pt rows, each day's 38 pt square (radius 10) centred in its cell (round 97). The entrance (`alertin`).
 */
export const DATE_POPUP = {
  width: 345,
  side: 16,
  radius: 28,
  padTop: 14,
  pad: 16,
  head: 44,
  button: 32,
  buttonRadius: 10,
  cell: 44,
  tile: 38,
  tileRadius: PICKED_RADIUS,
  enterMs: 220,
  enterScale: 1.06,
} as const;

/** Today's mark (`.cd.now .n`): 600, a 2 pt line 4 under the baseline of the number's 16/28. */
const NUMBER = { fontSize: 16, lineHeight: 28 } as const;
const TODAY_LINE = { thickness: 2, offset: 4 } as const;

/** A day as "YYYY-MM-DD". */
type Ymd = string;

/** A month as a number (year × 12 + month index), so months step by one. */
const monthKey = (day: Ymd) => Number(day.slice(0, 4)) * 12 + Number(day.slice(5, 7)) - 1;
const pad2 = (n: number) => String(n).padStart(2, "0");
/** The first and last day of month `k`. */
function monthSpan(k: number): [Ymd, Ymd] {
  const y = Math.floor(k / 12);
  const m = (k % 12) + 1;
  return [`${y}-${pad2(m)}-01`, `${y}-${pad2(m)}-${pad2(new Date(Date.UTC(y, m, 0)).getUTCDate())}`];
}

/** A day's spoken name, as the board's (`n-date`): "Tuesday 24 November, today, 2 reminders". */
export function dayCellLabel(day: Ymd, { today = false, count = 0 }: { today?: boolean; count?: number } = {}): string {
  const [y, m, d] = day.split("-").map(Number);
  const weekday = WEEKDAY_LONG[new Date(Date.UTC(y, m - 1, d)).getUTCDay()];
  const held = count > 0 ? `, ${count} reminder${count > 1 ? "s" : ""}` : "";
  return `${weekday} ${d} ${MONTH_LONG[m - 1]}${today ? ", today" : ""}${held}`;
}

export type DatePopupProps = {
  /** The day set, or null: it sits on the grey square. */
  value: Ymd | null;
  /** Today (the app's clock): its number underlined. */
  today: Ymd;
  /** A day tapped; the popup's holder closes it. */
  onPick: (day: Ymd) => void;
  /** Close, the dimmed page or Android's back, with nothing picked. */
  onClose: () => void;
  /** Days before this one are faint and take no tap. */
  min?: Ymd;
  /** Days after this one are faint and take no tap. */
  max?: Ymd;
  /** The earliest and latest months ‹ and › reach (by default the months of `min` and `max`, else any). */
  first?: Ymd;
  last?: Ymd;
  /** How many reminders each day holds (reminderCounts): its square tinted by the step, and the count in its name. */
  counts?: Readonly<Record<Ymd, number>>;
  testID?: string;
};

export function DatePopup({
  value,
  today,
  onPick,
  onClose,
  min,
  max,
  first = min,
  last = max,
  counts,
  testID = "date-popup",
}: DatePopupProps) {
  const theme = useTheme();
  const { ink } = theme;
  const faint = useSchemed(DAY_FAINT);
  const heat = useSchemed(PICK_HEAT);
  const reduced = useReducedMotion();
  const { width } = useWindowDimensions();
  // Dark: the popup is the raised grey (as an alert is), so its buttons and the day set take the next grey up.
  const ground = theme.dark ? ink.surface : ink.bg;
  const raised = theme.dark ? ink.surface2 : ink.surface;
  const lo = first ? monthKey(first) : -Infinity;
  const hi = last ? monthKey(last) : Infinity;
  const [month, setMonth] = useState(() => Math.max(lo, Math.min(hi, monthKey(value ?? today))));
  const [from, to] = monthSpan(month);
  // Whole weeks of 7 in rows of their own, as CalendarGrid lays them (round 93): cells of a seventh of the width in one
  // wrapping row added up past it, so every 7th day wrapped and each week drew 6 under the wrong weekdays.
  const weeks = useMemo(() => {
    const cells = monthCells(from, to);
    const rows: (Ymd | null)[][] = [];
    for (let i = 0; i < cells.length; i += 7) rows.push(cells.slice(i, i + 7));
    return rows;
  }, [from, to]);

  const shown = useSharedValue(reduced ? 1 : 0);
  useEffect(() => {
    // A field typed in under it gives up the keyboard, which would otherwise stand over the month.
    Keyboard.dismiss();
    if (!reduced) shown.set(withTiming(1, { duration: DATE_POPUP.enterMs, easing: EASE_PAGER }));
  }, [reduced, shown]);
  const dim = useAnimatedStyle(() => ({ opacity: shown.get() }));
  const enter = useAnimatedStyle(() => ({
    opacity: shown.get(),
    transform: [{ scale: DATE_POPUP.enterScale - (DATE_POPUP.enterScale - 1) * shown.get() }],
  }));

  const step = (by: number, label: string, icon: "back" | "chevronRight", off: boolean) => (
    <PressableScale
      onPress={() => setMonth((k) => k + by)}
      disabled={off}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled: off }}
      testID={`${testID}-${by < 0 ? "earlier" : "later"}`}
      style={[styles.button, { backgroundColor: off ? "transparent" : raised }, off ? styles.off : null]}
    >
      <Icon name={icon} size={20} tone={off ? "ink3" : "ink"} strokeWidth={1.5} />
    </PressableScale>
  );

  return (
    <Modal transparent visible animationType="none" onRequestClose={onClose} statusBarTranslucent>
      <View style={styles.root}>
        <Animated.View style={[StyleSheet.absoluteFill, dim]}>
          <Pressable
            style={[StyleSheet.absoluteFill, { backgroundColor: theme.scrim }]}
            onPress={onClose}
            accessibilityRole="button"
            accessibilityLabel="Close"
            testID={`${testID}-scrim`}
          />
        </Animated.View>
        <Animated.View
          accessibilityViewIsModal
          accessibilityLabel="Pick a day"
          style={[
            styles.card,
            { width: Math.min(DATE_POPUP.width, width - 2 * DATE_POPUP.side), backgroundColor: ground },
            enter,
          ]}
          testID={testID}
        >
          <CapTextScale max={1.3}>
            <View style={styles.head}>
              <Text
                style={[styles.title, { color: ink.ink }]}
                numberOfLines={1}
                accessibilityRole="header"
                accessibilityLiveRegion="polite"
                testID={`${testID}-month`}
              >
                {`${MONTH_LONG[month % 12]} ${Math.floor(month / 12)}`}
              </Text>
              <View style={styles.buttons}>
                <View style={styles.steps}>
                  {step(-1, "Earlier month", "back", month <= lo)}
                  {step(1, "Later month", "chevronRight", month >= hi)}
                </View>
                <PressableScale
                  onPress={onClose}
                  accessibilityRole="button"
                  accessibilityLabel="Close"
                  testID={`${testID}-close`}
                  style={[styles.button, { backgroundColor: raised }]}
                >
                  <Icon name="close" size={16} tone="ink2" strokeWidth={1.5} />
                </PressableScale>
              </View>
            </View>
            <View style={styles.weekdays} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
              {WEEKDAY_HEAD.map((w) => (
                <Text key={w} style={[styles.weekday, { color: theme.secondaryText }]}>
                  {w}
                </Text>
              ))}
            </View>
            <View>
              {weeks.map((week, w) => (
                <View key={w} style={styles.week} testID={`${testID}-week-${w}`}>
                  {week.map((day, i) => {
                    if (!day) return <View key={`out-${i}`} style={styles.cell} />;
                    const now = day === today;
                    const on = day === value;
                    const off = (!!min && day < min) || (!!max && day > max);
                    const count = counts?.[day] ?? 0;
                    // The day set's grey in place of any tint (`.nh1:not(.on)`); a tinted day's number in the heat's ink.
                    const step = on ? 0 : heatStep(count);
                    const color = step ? heat.ink : off ? faint : ink.ink;
                    const number = (
                      <Text tabular style={[styles.n, { color, fontFamily: now ? FONTS.semibold : FONTS.regular }]}>
                        {String(Number(day.slice(8)))}
                      </Text>
                    );
                    return (
                      <PressableScale
                        key={day}
                        onPress={() => {
                          if (!off) onPick(day);
                        }}
                        disabled={off}
                        feedback="opacity"
                        accessibilityRole="button"
                        accessibilityLabel={dayCellLabel(day, { today: now, count })}
                        accessibilityState={{ selected: on, disabled: off }}
                        testID={`${testID}-${day}`}
                        style={styles.cell}
                      >
                        <View
                          style={[
                            styles.tile,
                            on ? { backgroundColor: raised } : step ? { backgroundColor: heat.steps[step - 1] } : null,
                          ]}
                          testID={on ? `${testID}-picked` : step ? `${testID}-heat-${day}` : undefined}
                        >
                          {now ? (
                            <Underline {...NUMBER} {...TODAY_LINE} color={color} testID={`${testID}-today`}>
                              {number}
                            </Underline>
                          ) : (
                            number
                          )}
                        </View>
                      </PressableScale>
                    );
                  })}
                </View>
              ))}
            </View>
          </CapTextScale>
        </Animated.View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, alignItems: "center", justifyContent: "center" },
  card: {
    paddingTop: DATE_POPUP.padTop,
    paddingHorizontal: DATE_POPUP.pad,
    paddingBottom: DATE_POPUP.pad,
    borderRadius: DATE_POPUP.radius,
    borderCurve: "continuous",
  },
  head: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    minHeight: DATE_POPUP.head,
    gap: 12,
  },
  // The alert's title type, on one line beside the buttons.
  title: { flexShrink: 1, ...TEXT.headline },
  buttons: { flexDirection: "row", alignItems: "center", gap: 16 },
  steps: { flexDirection: "row", alignItems: "center", gap: 8 },
  button: {
    width: DATE_POPUP.button,
    height: DATE_POPUP.button,
    borderRadius: DATE_POPUP.buttonRadius,
    borderCurve: "continuous",
    alignItems: "center",
    justifyContent: "center",
  },
  // `.wk-sw button[disabled]`: no fill, at .45.
  off: { opacity: 0.45 },
  weekdays: { flexDirection: "row", marginTop: 12 },
  weekday: { flex: 1, textAlign: "center", ...TEXT.caption },
  // A week: seven equal cells under the seven weekdays.
  week: { flexDirection: "row" },
  // Round 97 (`.n-cal .cal-grid .cd`): a 44 pt row, the day's square centred in it.
  cell: { flex: 1, height: DATE_POPUP.cell, alignItems: "center", justifyContent: "center" },
  tile: {
    width: DATE_POPUP.tile,
    height: DATE_POPUP.tile,
    borderRadius: DATE_POPUP.tileRadius,
    borderCurve: "continuous",
    alignItems: "center",
    justifyContent: "center",
  },
  n: { ...NUMBER },
});
