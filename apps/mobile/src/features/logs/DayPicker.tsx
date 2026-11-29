// Notifications' day picker (the board's v88 SHEETS["n-date"], rounds 37 and 62): a month as the app's calendars draw it,
// Monday first. The month and year are the sheet's one heading, with earlier and later months beside it (from the first
// month with a reminder to the last, today's included) and Close. The day in focus (the day picked, else today) sits on
// the soft brand disc; today, while another day is picked, on the grey; days before today are spent, in the faint grey,
// and take no tap. A 5 pt dot under a day says it has reminders. A tap picks the day: Notifications goes to Today for
// today, else to Coming up and that day.
import { useMemo, useState } from "react";
import { StyleSheet, View } from "react-native";

import { dayKey } from "@storelah/shared/logs/days";
import { monthCells } from "@storelah/shared/render/calendar";

import { Icon } from "@/ui/Icon";
import { PressableScale } from "@/ui/Pressable";
import { Text } from "@/ui/Text";
import { DAY_FAINT, FONTS, SPACE, TEXT, useDateMark, useInk, useSchemed, useShelfInk } from "@/ui/tokens";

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

/** A month as a number (year × 12 + month index), so months step by one. */
const monthOf = (day: string) => Number(day.slice(0, 4)) * 12 + Number(day.slice(5, 7)) - 1;
const pad2 = (n: number) => String(n).padStart(2, "0");
/** The first and last day of month `k`. */
function monthSpan(k: number): [string, string] {
  const y = Math.floor(k / 12);
  const m = (k % 12) + 1;
  const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return [`${y}-${pad2(m)}-01`, `${y}-${pad2(m)}-${pad2(last)}`];
}

/** A day's spoken name: "Tuesday 24 November", ", has notifications" when something is on it. */
/** A day's spoken name: "Tuesday 17 November, today, has notifications". */
export function dayCellLabel(day: string, has: boolean, today = false): string {
  const [y, m, d] = day.split("-").map(Number);
  const weekday = WEEKDAY_LONG[new Date(Date.UTC(y, m - 1, d)).getUTCDay()];
  return `${weekday} ${d} ${MONTH_LONG[m - 1]}${today ? ", today" : ""}${has ? ", has notifications" : ""}`;
}

/** The sheet's measures (`.n-cal`): 32 pt month buttons, radius 10; 48 pt cells, the number in a 28 pt circle 4 down. */
export const PICK_DAY = { step: 32, stepRadius: 10, cell: 48, circle: 28, dot: 5 };

export function DayPicker({
  days,
  today,
  picked,
  onPick,
  onClose,
}: {
  /** The days with reminders. */
  days: readonly string[];
  today: string;
  picked: string | null;
  onPick: (day: string) => void;
  onClose: () => void;
}) {
  const ink = useInk();
  const shelf = useShelfInk();
  const mark = useDateMark();
  const faint = useSchemed(DAY_FAINT);
  const has = useMemo(() => new Set(days), [days]);
  const now = today || dayKey(new Date());
  const [lo, hi] = useMemo(() => {
    // Opened cold (nothing handed to it yet): this month, by the phone's clock.
    const ks = [...days, now].filter(Boolean).map(monthOf);
    return [Math.min(...ks), Math.max(...ks)];
  }, [days, now]);
  const [month, setMonth] = useState(() => Math.max(lo, Math.min(hi, monthOf(picked ?? now))));
  const [from, to] = monthSpan(month);
  const cells = useMemo(() => monthCells(from, to), [from, to]);
  const title = `${MONTH_LONG[month % 12]} ${Math.floor(month / 12)}`;
  const focus = picked && picked >= now ? picked : now;

  const step = (by: number, label: string, icon: "back" | "chevronRight", off: boolean) => (
    <PressableScale
      onPress={() => setMonth((k) => k + by)}
      disabled={off}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled: off }}
      testID={by < 0 ? "pick-day-earlier" : "pick-day-later"}
      style={[styles.step, { backgroundColor: off ? "transparent" : shelf.surface }]}
    >
      <Icon name={icon} size={20} tone={off ? "ink3" : "ink"} strokeWidth={1.5} />
    </PressableScale>
  );

  return (
    <View style={styles.sheet} testID="pick-day">
      <View style={styles.head}>
        <Text
          variant="title2"
          style={{ color: ink.ink }}
          accessibilityRole="header"
          accessibilityLiveRegion="polite"
          testID="pick-day-month"
        >
          {title}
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
            testID="pick-day-close"
            style={[styles.step, { backgroundColor: shelf.surface }]}
          >
            <Icon name="close" size={16} tone="ink2" strokeWidth={1.5} />
          </PressableScale>
        </View>
      </View>
      <View style={styles.week} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
        {WEEKDAY_HEAD.map((w) => (
          <Text key={w} variant="caption" style={[styles.weekday, { color: shelf.ink3 }]}>
            {w}
          </Text>
        ))}
      </View>
      <View style={styles.grid}>
        {cells.map((day, i) => {
          if (!day) return <View key={`out-${i}`} style={styles.cell} />;
          const isToday = day === now;
          const on = day === focus;
          const aside = isToday && !on;
          const gone = day < now;
          const dot = has.has(day);
          return (
            <PressableScale
              key={day}
              onPress={() => {
                if (!gone) onPick(day);
              }}
              disabled={gone}
              feedback="opacity"
              accessibilityRole="button"
              accessibilityLabel={dayCellLabel(day, dot, isToday)}
              accessibilityState={{ selected: day === picked, disabled: gone }}
              testID={`pick-day-${day}`}
              style={styles.cell}
            >
              <View
                testID={on ? "pick-day-focus" : isToday ? "pick-day-today" : gone ? undefined : "pick-day-ahead"}
                style={[
                  styles.num,
                  on ? { backgroundColor: mark.focusBg } : aside ? { backgroundColor: mark.asideBg } : null,
                ]}
              >
                <Text
                  tabular
                  style={[
                    styles.n,
                    on
                      ? { color: mark.focusInk, fontFamily: mark.focusFont }
                      : aside
                        ? { color: mark.asideInk, fontFamily: FONTS.semibold }
                        : { color: gone ? faint : shelf.ink },
                  ]}
                >
                  {String(Number(day.slice(8)))}
                </Text>
              </View>
              <View
                style={[styles.dot, dot ? { backgroundColor: faint } : null]}
                testID={dot ? `pick-day-dot-${day}` : undefined}
              />
            </PressableScale>
          );
        })}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  // `.sheet-up.read.n-pick`: 16 in.
  sheet: { paddingHorizontal: 16, paddingTop: SPACE.md, paddingBottom: SPACE.lg },
  head: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", minHeight: 44, gap: 12 },
  buttons: { flexDirection: "row", alignItems: "center", gap: 16 },
  steps: { flexDirection: "row", alignItems: "center", gap: 8 },
  // `.wk-sw button`: 32 pt, radius 10, the soft grey; disabled, no fill.
  step: {
    width: PICK_DAY.step,
    height: PICK_DAY.step,
    borderRadius: PICK_DAY.stepRadius,
    borderCurve: "continuous",
    alignItems: "center",
    justifyContent: "center",
  },
  // The weekdays 12 under the head's 44 pt row, the cells 2 under them.
  week: { flexDirection: "row", marginTop: 12 },
  weekday: { flex: 1, textAlign: "center", ...TEXT.caption },
  grid: { flexDirection: "row", flexWrap: "wrap", marginTop: 2 },
  // `.n-cal .cd`: 48 high, the number 4 down, the dot's 8 pt row 2 under it.
  cell: { width: `${100 / 7}%`, height: PICK_DAY.cell, paddingTop: 4, alignItems: "center", gap: 2 },
  num: {
    width: PICK_DAY.circle,
    height: PICK_DAY.circle,
    borderRadius: PICK_DAY.circle / 2,
    alignItems: "center",
    justifyContent: "center",
  },
  n: { fontFamily: FONTS.regular, fontSize: 16, lineHeight: 20 },
  dot: { width: PICK_DAY.dot, height: PICK_DAY.dot, borderRadius: PICK_DAY.dot / 2, marginTop: 1.5 },
});
