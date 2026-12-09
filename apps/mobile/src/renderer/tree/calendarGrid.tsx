// One calendar spec for both templates (`poc.html` v88, pass 3 "one calendar spec", rounds 62 to 66): "Mon" to "Sun"
// with no fill, then whole weeks of 48 pt cells, 4 apart both ways, round 8, the days of the months either side left
// empty. A date is 500 13/16 and tabular, its line 16 from the cell's top; a day still to come reads in the quiet grey.
// A fill (the Heatmap's step, To-do's shading) takes the cell, its number in the step's ink (600 on the Heatmap's,
// board round 83). A tap opens the day's sheet. Today is its number in 600 over a 2 pt underline 4 under its baseline,
// in the number's own colour (`#cal-card .cd.today .n`); the day picked (the last one tapped, its sheet's) sits on a
// 30 pt soft grey rounded square (radius 10, round 97) with its number in ink, on a fill too (board v120 round 93
// `.cd.sel`, the founder's 1 Dec marks: PICKED_DISC, PICKED_RADIUS). No rings, borders, outlines or blue. Activity's dots sit at 39. The key goes one line under the
// grid.
//
// On iOS the board's keyboard focus rings have no touch counterpart, so none are drawn.
import { Pressable, StyleSheet, View } from "react-native";

import { Text } from "@/ui/Text";
import {
  FONTS,
  PICKED_DISC,
  PICKED_RADIUS,
  useTheme,
  useThemedStyles,
  type CalendarStep,
  type ThemeLook,
} from "@/ui/tokens";
import { Underline } from "@/ui/Underline";

const WEEKDAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

/** The cell's layout: 48 high, its date's line 16 from the top, the dots at 39. */
export const CELL = { height: 48, gap: 4, radius: 8, dateTop: 16, dotsTop: 39, dot: 6 } as const;
/** The date's type, and today's underline under it (`.cd.today .n`: 2 thick, 4 under the baseline). */
const DATE_TYPE = { fontSize: 13, lineHeight: 16 } as const;
const TODAY_LINE = { thickness: 2, offset: 4 } as const;

/** "Mon" to "Sun", 500 12/16 in the quiet grey, 16 under the head, 8 over the grid (`.cal-wd`). */
export function WeekdayRow() {
  const themed = useThemedStyles(makeThemed);
  return (
    <View style={styles.weekdays} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      {WEEKDAYS.map((w) => (
        <Text key={w} style={[styles.weekday, themed.quiet]}>
          {w}
        </Text>
      ))}
    </View>
  );
}

export type CellSpec = {
  date: string;
  fill: CalendarStep | null;
  /** Still to come: its number in the quiet grey, unless a fill gives it an ink. */
  later: boolean;
  today: boolean;
  /** The day picked: on the soft grey disc, its number in ink. */
  picked?: boolean;
  /** Its number in 600, as today's is: a Heatmap step's (board round 83). */
  strong?: boolean;
  dots?: readonly string[];
  /** A button when it has somewhere to go. */
  onPress?: () => void;
  label: string;
  testID: string;
};

function DateCell({ cell }: { cell: CellSpec }) {
  const { fill } = cell;
  const t = useTheme();
  const ink = cell.picked ? t.ink.ink : fill ? fill.ink : cell.later ? t.secondaryText : t.ink.ink;
  const number = (
    <Text
      style={[styles.date, { color: ink, fontFamily: cell.today || cell.strong ? FONTS.semibold : FONTS.medium }]}
      tabular
    >
      {Number(cell.date.slice(8, 10))}
    </Text>
  );
  const inner = (
    <>
      {cell.picked ? (
        <View
          style={[styles.disc, { backgroundColor: t.ink.surface }]}
          pointerEvents="none"
          testID={`${cell.testID}-picked`}
        />
      ) : null}
      <View style={styles.dateRow} pointerEvents="none">
        {cell.today ? (
          <Underline {...DATE_TYPE} {...TODAY_LINE} color={ink} testID={`${cell.testID}-today`}>
            {number}
          </Underline>
        ) : (
          number
        )}
      </View>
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
      <View
        style={box}
        accessible
        accessibilityLabel={cell.label}
        accessibilityState={{ selected: !!cell.picked }}
        testID={cell.testID}
      >
        {inner}
      </View>
    );
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={cell.label}
      accessibilityState={{ selected: !!cell.picked }}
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
 * VoiceOver reads it as one line, "Spent of daily plan: Under half, Half to full, Over plan". `leadAbove` puts the lead
 * on its own line with the items under it, as the board's four-step heat key does (round 80), so a step never wraps
 * onto a line of its own.
 */
export function CalendarKey({
  lead,
  items,
  ring,
  testID,
  leadAbove = false,
}: {
  lead?: string;
  items: readonly KeyItem[];
  ring: string;
  testID: string;
  leadAbove?: boolean;
}) {
  const themed = useThemedStyles(makeThemed);
  return (
    <View
      style={styles.key}
      accessible
      accessibilityLabel={`${lead ? `${lead} ` : ""}${items.map((k) => k.label).join(", ")}`}
      testID={testID}
    >
      {lead ? <Text style={[styles.keyWord, leadAbove && styles.keyLeadAbove, themed.quiet]}>{lead}</Text> : null}
      {items.map((k) => (
        <View key={k.label} style={styles.keyItem}>
          {k.swatch ? (
            <View style={[styles.swatch, { backgroundColor: k.swatch }]}>
              <View style={[styles.swatchRing, { borderColor: ring }]} />
            </View>
          ) : k.dot ? (
            <View style={[styles.dot, { backgroundColor: k.dot }]} />
          ) : null}
          <Text style={[styles.keyWord, themed.quiet]}>{k.label}</Text>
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
  },
  grid: { rowGap: CELL.gap },
  week: { flexDirection: "row", columnGap: CELL.gap },
  cell: { flex: 1, height: CELL.height, borderRadius: CELL.radius, borderCurve: "continuous" },
  dateRow: { position: "absolute", left: 0, right: 0, top: CELL.dateTop, alignItems: "center" },
  // Centred on the date's line.
  disc: {
    position: "absolute",
    left: "50%",
    top: CELL.dateTop + DATE_TYPE.lineHeight / 2 - PICKED_DISC / 2,
    width: PICKED_DISC,
    height: PICKED_DISC,
    marginLeft: -PICKED_DISC / 2,
    // Round 97: a rounded square, not a disc (one fact, once: the picked day's mark everywhere).
    borderRadius: PICKED_RADIUS,
    borderCurve: "continuous",
  },
  date: { textAlign: "center", ...DATE_TYPE },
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
  keyWord: { fontFamily: FONTS.regular, fontSize: 12, lineHeight: 16 },
  keyLeadAbove: { flexBasis: "100%" },
  swatch: { width: 10, height: 10, borderRadius: 3, overflow: "hidden" },
  swatchRing: { position: "absolute", left: 0, right: 0, top: 0, bottom: 0, borderRadius: 3, borderWidth: 1 },
});

// Colour only, one set per scheme (useThemedStyles): the weekdays and the key in the quiet grey (`--ink-3`).
const makeThemed = (t: ThemeLook) => StyleSheet.create({ quiet: { color: t.secondaryText } });
