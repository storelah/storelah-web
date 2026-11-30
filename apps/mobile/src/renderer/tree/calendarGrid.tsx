// One calendar spec for both templates (`poc.html` v88, pass 3 "one calendar spec", rounds 62 to 66): "Mon" to "Sun"
// with no fill, then whole weeks of 48 pt cells, 4 apart both ways, round 8, the days of the months either side left
// empty. A date is 500 13/16 and tabular, its line 16 from the cell's top; a day still to come reads in the quiet grey.
// A fill (the Heatmap's step, To-do's shading) takes the cell, its number in the step's ink. The day in focus (the one
// picked, else today on the page that holds it) sits on a soft brand disc of 24 pt; while another day is picked, today
// sits on the grey. On a filled cell (board v92, round 68: so two blues never sit on each other) the day in focus is a
// disc of the page's own colour with its number in the brand's blue, SemiBold, and today aside has no disc, its number
// SemiBold in the step's own ink. Today's number is SemiBold in every state. No rings, borders or outlines. Activity's
// dots sit 3 under the date's disc. The key goes one line under the grid.
//
// On iOS the board's keyboard focus rings have no touch counterpart, so none are drawn.
import { useContext } from "react";
import { Pressable, StyleSheet, View } from "react-native";

import { Text } from "@/ui/Text";
import { COLORS, FONTS, SECONDARY_TEXT, useDateMark, type CalendarStep } from "@/ui/tokens";

import { OnCardContext } from "./card";

const WEEKDAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

/** The cell's layout: 48 high, its date's line 16 from the top, the disc of 24 centred on it, the dots at 39. */
export const CELL = { height: 48, gap: 4, radius: 8, dateTop: 16, disc: 24, dotsTop: 39, dot: 6 } as const;

/** "Mon" to "Sun", 500 12/16 in the quiet grey, 16 under the head, 8 over the grid (`.cal-wd`). */
export function WeekdayRow() {
  return (
    <View style={styles.weekdays} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      {WEEKDAYS.map((w) => (
        <Text key={w} style={styles.weekday}>
          {w}
        </Text>
      ))}
    </View>
  );
}

/** How a date is marked: in focus, set aside (today while another day is picked), or not at all. */
export type DateMarkKind = "focus" | "aside" | null;

/** The mark a date takes: the picked day is in focus; with none picked, today is; today aside while another is picked. */
export function markOf(date: string, picked: string | null, today: string, holdsToday: boolean): DateMarkKind {
  if (picked) return date === picked ? "focus" : date === today ? "aside" : null;
  return holdsToday && date === today ? "focus" : null;
}

export type CellSpec = {
  date: string;
  fill: CalendarStep | null;
  /** Still to come: its number in the quiet grey, unless a fill gives it an ink. */
  later: boolean;
  today: boolean;
  mark: DateMarkKind;
  dots?: readonly string[];
  /** A button when it has somewhere to go. */
  onPress?: () => void;
  label: string;
  selected: boolean;
  testID: string;
};

function DateCell({ cell }: { cell: CellSpec }) {
  const marks = useDateMark();
  const onCard = useContext(OnCardContext);
  const { fill, mark } = cell;
  // Off a card the grey of the board; on a card's grey, the page's own colour; on a fill, none (round 68).
  const aside = fill ? null : onCard ? marks.asideOnTint : marks.asideBg;
  const disc = mark === "focus" ? (fill ? marks.focusOnTint : marks.focusBg) : mark === "aside" ? aside : null;
  const ink =
    mark === "focus"
      ? marks.focusInk
      : mark === "aside" && !fill
        ? marks.asideInk
        : fill
          ? fill.ink
          : cell.later
            ? SECONDARY_TEXT
            : COLORS.ink;
  const font = cell.today || (mark === "focus" && fill) ? FONTS.semibold : FONTS.medium;
  const inner = (
    <>
      {disc ? (
        <View style={styles.discRow} pointerEvents="none">
          <View style={[styles.disc, { backgroundColor: disc }]} testID={`${cell.testID}-${mark}`} />
        </View>
      ) : null}
      <Text style={[styles.date, { color: ink, fontFamily: font }]} tabular>
        {Number(cell.date.slice(8, 10))}
      </Text>
      {cell.dots?.length ? (
        <View style={styles.dots} pointerEvents="none">
          {cell.dots.map((c, i) => (
            <View key={i} style={[styles.dot, { backgroundColor: c }]} />
          ))}
        </View>
      ) : null}
    </>
  );
  const box = [styles.cell, fill ? { backgroundColor: fill.fill } : null];
  if (!cell.onPress)
    return (
      <View style={box} accessible accessibilityLabel={cell.label} testID={cell.testID}>
        {inner}
      </View>
    );
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={cell.label}
      accessibilityState={{ selected: cell.selected }}
      onPress={cell.onPress}
      style={box}
      testID={cell.testID}
    >
      {inner}
    </Pressable>
  );
}

/** The grid: `cells` in whole weeks (monthCells), null for the days of the months either side. */
export function CalendarGrid({ cells, testID }: { cells: readonly (CellSpec | null)[]; testID: string }) {
  const weeks: (CellSpec | null)[][] = [];
  for (let i = 0; i < cells.length; i += 7) weeks.push(cells.slice(i, i + 7));
  return (
    <View style={styles.grid} testID={testID}>
      {weeks.map((week, w) => (
        <View key={w} style={styles.week}>
          {week.map((cell, i) =>
            cell ? <DateCell key={cell.date} cell={cell} /> : <View key={`out-${w}-${i}`} style={styles.cell} />,
          )}
        </View>
      ))}
    </View>
  );
}

/** One item of a key: a 10 pt swatch (round 3, a 1 pt ring inside) or a 6 pt dot, and its word. */
export type KeyItem = { label: string; swatch?: string; dot?: string };

/**
 * The key, one line 12 under the grid, 400 12/16 in the quiet grey: its lead ("Spent of daily plan:"), then each item.
 * VoiceOver reads it as one line, "Spent of daily plan: Under half, Half to full, Over plan".
 */
export function CalendarKey({
  lead,
  items,
  ring,
  testID,
}: {
  lead?: string;
  items: readonly KeyItem[];
  ring: string;
  testID: string;
}) {
  return (
    <View
      style={styles.key}
      accessible
      accessibilityLabel={`${lead ? `${lead} ` : ""}${items.map((k) => k.label).join(", ")}`}
      testID={testID}
    >
      {lead ? <Text style={styles.keyWord}>{lead}</Text> : null}
      {items.map((k) => (
        <View key={k.label} style={styles.keyItem}>
          {k.swatch ? (
            <View style={[styles.swatch, { backgroundColor: k.swatch }]}>
              <View style={[styles.swatchRing, { borderColor: ring }]} />
            </View>
          ) : k.dot ? (
            <View style={[styles.dot, { backgroundColor: k.dot }]} />
          ) : null}
          <Text style={styles.keyWord}>{k.label}</Text>
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  weekdays: { flexDirection: "row", columnGap: CELL.gap, marginTop: 16, marginBottom: 8 },
  weekday: {
    flex: 1,
    textAlign: "center",
    fontFamily: FONTS.medium,
    fontSize: 12,
    lineHeight: 16,
    color: SECONDARY_TEXT,
  },
  grid: { rowGap: CELL.gap },
  week: { flexDirection: "row", columnGap: CELL.gap },
  cell: { flex: 1, height: CELL.height, borderRadius: CELL.radius, borderCurve: "continuous" },
  discRow: {
    position: "absolute",
    left: 0,
    right: 0,
    top: CELL.dateTop + 8 - CELL.disc / 2,
    alignItems: "center",
  },
  disc: { width: CELL.disc, height: CELL.disc, borderRadius: CELL.disc / 2 },
  date: {
    position: "absolute",
    left: 0,
    right: 0,
    top: CELL.dateTop,
    textAlign: "center",
    fontSize: 13,
    lineHeight: 16,
  },
  dots: {
    position: "absolute",
    left: 0,
    right: 0,
    top: CELL.dotsTop,
    flexDirection: "row",
    justifyContent: "center",
    gap: 2,
  },
  dot: { width: CELL.dot, height: CELL.dot, borderRadius: CELL.dot / 2 },
  key: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", columnGap: 12, rowGap: 4, marginTop: 12 },
  keyItem: { flexDirection: "row", alignItems: "center", gap: 6 },
  keyWord: { fontFamily: FONTS.regular, fontSize: 12, lineHeight: 16, color: SECONDARY_TEXT },
  swatch: { width: 10, height: 10, borderRadius: 3, overflow: "hidden" },
  swatchRing: { position: "absolute", left: 0, right: 0, top: 0, bottom: 0, borderRadius: 3, borderWidth: 1 },
});
