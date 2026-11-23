// Notifications' day picker (`board-v59` SHEETS["n-date"], round 37): a month as the app's calendars draw it, Monday
// first, a dot under each day that has something on it, today in a blue circle, the day picked ringed. The month is the
// sheet's one heading, with earlier and later months beside it (from the first month with something on it to the last,
// today's included) and Close. A tap on a day picks it: the list goes to the view it falls in and to that day.
import { useMemo, useState } from "react";
import { StyleSheet, View } from "react-native";

import { dayKey } from "@storelah/shared/logs/days";
import { monthCells } from "@storelah/shared/render/calendar";

import { Icon } from "@/ui/Icon";
import { PressableScale } from "@/ui/Pressable";
import { Text } from "@/ui/Text";
import { COLORS, FONTS, SPACE, TEXT, useInk } from "@/ui/tokens";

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
export function dayCellLabel(day: string, has: boolean): string {
  const [y, m, d] = day.split("-").map(Number);
  const weekday = WEEKDAY_LONG[new Date(Date.UTC(y, m - 1, d)).getUTCDay()];
  return `${weekday} ${d} ${MONTH_LONG[m - 1]}${has ? ", has notifications" : ""}`;
}

export function DayPicker({
  days,
  today,
  picked,
  onPick,
  onClose,
}: {
  /** The days with something on them. */
  days: readonly string[];
  today: string;
  picked: string | null;
  onPick: (day: string) => void;
  onClose: () => void;
}) {
  const ink = useInk();
  const has = useMemo(() => new Set(days), [days]);
  const [lo, hi] = useMemo(() => {
    // Opened cold (nothing handed to it yet): this month, by the phone's clock.
    const ks = [...days, today || dayKey(new Date())].filter(Boolean).map(monthOf);
    return [Math.min(...ks), Math.max(...ks)];
  }, [days, today]);
  const [month, setMonth] = useState(() =>
    Math.max(lo, Math.min(hi, monthOf(picked ?? (today || dayKey(new Date()))))),
  );
  const [from, to] = monthSpan(month);
  const cells = useMemo(() => monthCells(from, to), [from, to]);
  const title = `${MONTH_LONG[month % 12]} ${Math.floor(month / 12)}`;

  const step = (by: number, label: string, icon: "back" | "chevronRight", off: boolean) => (
    <PressableScale
      onPress={() => setMonth((k) => k + by)}
      disabled={off}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled: off }}
      testID={by < 0 ? "pick-day-earlier" : "pick-day-later"}
      style={[styles.step, off ? styles.off : null]}
    >
      <Icon name={icon} size={20} tone="ink2" strokeWidth={2} />
    </PressableScale>
  );

  return (
    <View style={styles.sheet} testID="pick-day">
      <View style={styles.head}>
        <Text style={styles.month} accessibilityRole="header" accessibilityLiveRegion="polite" testID="pick-day-month">
          {title}
        </Text>
        <View style={styles.buttons}>
          {step(-1, "Earlier month", "back", month <= lo)}
          {step(1, "Later month", "chevronRight", month >= hi)}
          <PressableScale
            onPress={onClose}
            accessibilityRole="button"
            accessibilityLabel="Close"
            testID="pick-day-close"
            style={[styles.close, { backgroundColor: ink.surface2 }]}
          >
            <Icon name="close" size={16} tone="ink2" strokeWidth={2} />
          </PressableScale>
        </View>
      </View>
      <View style={styles.week} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
        {WEEKDAY_HEAD.map((w) => (
          <Text key={w} variant="caption" tone="ink3" style={styles.weekday}>
            {w}
          </Text>
        ))}
      </View>
      <View style={styles.grid}>
        {cells.map((day, i) => {
          if (!day) return <View key={`out-${i}`} style={styles.cell} />;
          const now = day === today;
          const on = day === picked;
          const dot = has.has(day);
          return (
            <PressableScale
              key={day}
              onPress={() => onPick(day)}
              feedback="opacity"
              accessibilityRole="button"
              accessibilityLabel={dayCellLabel(day, dot)}
              accessibilityState={{ selected: on }}
              testID={`pick-day-${day}`}
              style={styles.cell}
            >
              <View
                testID={now ? "pick-day-today" : undefined}
                style={[
                  styles.num,
                  now ? { backgroundColor: COLORS.brand } : null,
                  on && !now ? { borderWidth: 1.5, borderColor: ink.ink } : null,
                ]}
              >
                <Text tabular style={[styles.n, { color: now ? COLORS.accentInk : ink.ink }]}>
                  {String(Number(day.slice(8)))}
                </Text>
              </View>
              <View
                style={[styles.dot, dot ? { backgroundColor: ink.ink3 } : null]}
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
  sheet: { paddingHorizontal: SPACE.md, paddingTop: SPACE.md, paddingBottom: SPACE.lg },
  head: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", minHeight: 44, gap: 12 },
  // `.t-title`: 26/32 SemiBold.
  month: { fontFamily: FONTS.semibold, fontSize: 26, lineHeight: 32, letterSpacing: -0.48 },
  buttons: { flexDirection: "row", alignItems: "center", gap: SPACE.md },
  step: { width: 32, height: 44, alignItems: "center", justifyContent: "center" },
  off: { opacity: 0.3 },
  close: { width: 30, height: 30, borderRadius: 15, alignItems: "center", justifyContent: "center" },
  week: { flexDirection: "row", marginTop: SPACE.sm },
  weekday: { flex: 1, textAlign: "center", ...TEXT.caption },
  grid: { flexDirection: "row", flexWrap: "wrap", marginTop: SPACE.xs },
  cell: { width: `${100 / 7}%`, height: 48, alignItems: "center", justifyContent: "center", gap: 2 },
  num: { width: 34, height: 34, borderRadius: 17, alignItems: "center", justifyContent: "center" },
  n: { fontFamily: FONTS.regular, fontSize: 17, lineHeight: 22 },
  dot: { width: 5, height: 5, borderRadius: 2.5 },
});
