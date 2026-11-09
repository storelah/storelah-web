// `monthGrid`: the page's month, Monday first, as Expenses' calendar draws it (`poc.html` tdMonthPage, `.tcal .cd`),
// under its own weekday bar ("Mon" to "Sun" in a soft rounded bar of the app's colour): each date with a badge per list
// of how many are still to do, today in a filled circle of the app's colour, no leading zeros. The months either side
// fill the first and last weeks, greyed, with no badges and no tap. With `key`, a dot and the name of each list under the
// grid (`.tkey`). A tap picks a date and brings the foot of the card into view; a tap on the date picked unpicks it.
import { useContext } from "react";
import { Pressable, StyleSheet, View } from "react-native";

import { addDays, monthName } from "@storelah/shared/money/ymd";

import { CapTextScale, Text } from "@/ui/Text";
import { COLORS, FONTS, SECONDARY_TEXT } from "@/ui/tokens";

import { useBound, useStateValue, useTree, type BlockProps } from "./bind";
import { listBadge, toneColor, useDayLook } from "./look";
import { PagerStepContext } from "./pager";
import { padsBefore } from "./payCalendar";
import { listsIn, listsOn, pickedDay, weekday } from "./todo";
import { tileCounts } from "./weekTiles";

const WEEKDAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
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
  const dates: string[] = [];
  for (let d = from; d <= to; d = addDays(d, 1)) dates.push(d);
  // The months either side, filling the first and last weeks.
  const before = Array.from({ length: padsBefore(from) }, (_, i) => addDays(from, i - padsBefore(from)));
  const after = Array.from({ length: (7 - ((before.length + dates.length) % 7)) % 7 }, (_, i) => addDays(to, i + 1));
  const out = (date: string) => (
    <View
      key={date}
      style={[styles.cell, styles.out]}
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
    >
      <View style={styles.number}>
        <Text style={[styles.date, styles.dateOut]} tabular>
          {Number(date.slice(8, 10))}
        </Text>
      </View>
      <View style={styles.marks} />
    </View>
  );
  return (
    <CapTextScale max={1.3}>
      <View
        style={[styles.weekdays, { backgroundColor: day.weekdays }]}
        accessibilityElementsHidden
        importantForAccessibility="no-hide-descendants"
      >
        {WEEKDAYS.map((w) => (
          <Text key={w} style={[styles.weekday, { color: day.todayInk }]}>
            {w}
          </Text>
        ))}
      </View>
      <View style={styles.grid} testID={node.id}>
        {before.map(out)}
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
        {after.map(out)}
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
  dateOut: { color: COLORS.ink3 },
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
