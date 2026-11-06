// `monthGrid`: the page's month, Monday first, as Expenses' calendar draws it (`poc.html` tdMonthPage, `.tcal .cd`):
// each date with a badge per list of how many are still to do, today in a filled blue circle. A tap picks a date and
// brings the foot of the card into view; a tap on the date picked unpicks it.
import { useContext } from "react";
import { Pressable, StyleSheet, View } from "react-native";

import { addDays, monthName } from "@storelah/shared/money/ymd";

import { CapTextScale, Text } from "@/ui/Text";
import { COLORS, FONTS, SECONDARY_TEXT } from "@/ui/tokens";

import { useBound, useStateValue, useTree, type BlockProps } from "./bind";
import { DAY_LOOK, listBadge } from "./look";
import { PagerStepContext } from "./pager";
import { padsBefore } from "./payCalendar";
import { listsIn, listsOn, pickedDay, weekday } from "./todo";
import { tileCounts } from "./weekTiles";

const WEEKDAYS = ["M", "T", "W", "T", "F", "S", "S"];
/** Long enough for the picked date's lists to have laid out, so the foot is measured with them. */
const AFTER_LAYOUT_MS = 60;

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

export function MonthGridBlock({ node }: BlockProps) {
  const scope = useBound(node);
  const { config, today, showFoot } = useTree();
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
  const dates: string[] = [];
  for (let d = from; d <= to; d = addDays(d, 1)) dates.push(d);
  return (
    <CapTextScale max={1.3}>
      <View style={styles.weekdays} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
        {WEEKDAYS.map((w, i) => (
          <Text key={i} style={styles.weekday}>
            {w}
          </Text>
        ))}
      </View>
      <View style={styles.grid} testID={node.id}>
        {Array.from({ length: padsBefore(from) }, (_, i) => (
          <View key={i} style={styles.pad} />
        ))}
        {dates.map((date) => {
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
              <View style={[styles.number, now ? styles.now : null]}>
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
    </CapTextScale>
  );
}

const SEVENTH = `${100 / 7}%` as const;

const styles = StyleSheet.create({
  weekdays: { flexDirection: "row", marginTop: 14 },
  weekday: {
    width: SEVENTH,
    textAlign: "center",
    fontFamily: FONTS.regular,
    fontSize: 12,
    lineHeight: 16,
    color: SECONDARY_TEXT,
  },
  grid: { flexDirection: "row", flexWrap: "wrap", rowGap: 2, marginTop: 2 },
  pad: { width: SEVENTH, height: 64 },
  cell: {
    width: SEVENTH,
    height: 64,
    borderRadius: 14,
    borderCurve: "continuous",
    borderWidth: 0.5,
    borderColor: "transparent",
  },
  on: { backgroundColor: COLORS.bg, borderColor: COLORS.line },
  number: {
    width: 28,
    height: 28,
    borderRadius: 14,
    alignSelf: "center",
    alignItems: "center",
    justifyContent: "center",
  },
  now: { backgroundColor: DAY_LOOK.today },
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
});
