// An app page's content while its data is on its way (board v120, round 93, `pgSk`: skExp, skTodo, skData): the page's
// own shape in skeleton bars, under its real title, buttons and Overview | Data switch, so nothing jumps when the content
// takes its place. Expenses' Overview: the pay month's sentence, Spending breakdown's ring and key, Calendar's head and
// month. To-do's: the summary, Schedule's head, the week and four rows. Data: the table's tabs and eight rows. The bars
// pulse as every skeleton does, held still under Reduce Motion (ui/Skeleton.tsx). VoiceOver hears one "Loading", busy.
import { StyleSheet, View } from "react-native";

import { Skeleton, useSkeletonFill } from "./Skeleton";
import { useThemedStyles, type ThemeLook } from "./tokens";

/** Which page's shape: an app of lists (To-do), the money engine's (Expenses), or Data's table. */
export type PageSkeletonKind = "todo" | "expenses" | "data";

/** The board's bar corner (`.pg-sk .sk`: 6). */
const BAR = 6;

const Bar = ({ w, h, r = BAR }: { w: number | `${number}%`; h: number; r?: number }) => (
  <Skeleton width={w} height={h} radius={r} />
);
const Dot = ({ size }: { size: number }) => <Skeleton width={size} height={size} radius={size / 2} />;
/** A 32 pt square button's place (‹ ›), 10 corners. */
const Square = () => <Skeleton width={32} height={32} radius={10} />;

function Line() {
  const themed = useThemedStyles(makeThemed);
  return <View style={[styles.hr, themed.hr]} />;
}

/** Spending breakdown's ring (`.pg-sk .ring`): 116 across, a 22 pt band. */
function Ring() {
  const fill = useSkeletonFill();
  return (
    <Skeleton
      width={116}
      height={116}
      radius={58}
      style={[styles.ring, { borderColor: fill }]}
      testID="skeleton-ring"
    />
  );
}

function Expenses() {
  return (
    <>
      <Bar w={262} h={22} />
      <View style={styles.mt10}>
        <Bar w={178} h={22} />
      </View>
      <View style={styles.mt10}>
        <Bar w={190} h={22} />
      </View>
      <Line />
      <Bar w={150} h={14} />
      <View style={[styles.row, styles.mt22]}>
        <Ring />
        <View style={styles.legend}>
          {[64, 84, 76, 40].map((w) => (
            <View key={w} style={styles.row}>
              <Dot size={10} />
              <Bar w={w} h={14} />
              <View style={styles.grow} />
              <Bar w={44} h={14} />
            </View>
          ))}
        </View>
      </View>
      <Line />
      <View style={styles.row}>
        <Bar w={70} h={14} />
        <View style={styles.grow} />
        <Square />
        <Square />
      </View>
      <View style={styles.mt14}>
        <Bar w="100%" h={32} r={10} />
      </View>
      <View style={[styles.grid, styles.mt14]}>
        {[0, 1, 2].map((week) => (
          <View key={week} style={styles.gridRow}>
            {Array.from({ length: 7 }, (_, i) => (
              <View key={i} style={styles.grow}>
                <Bar w="100%" h={46} r={8} />
              </View>
            ))}
          </View>
        ))}
      </View>
    </>
  );
}

function Todo() {
  const themed = useThemedStyles(makeThemed);
  return (
    <>
      <Bar w={320} h={22} />
      <Line />
      <Bar w={76} h={14} />
      <View style={[styles.row, styles.mt22]}>
        <Bar w={70} h={14} />
        <View style={styles.grow} />
        <Square />
        <Square />
      </View>
      <View style={[styles.week, styles.mt14]}>
        {Array.from({ length: 7 }, (_, i) => (
          <View key={i} style={styles.weekDay}>
            <Bar w={24} h={12} />
            <Dot size={30} />
          </View>
        ))}
      </View>
      <View style={styles.mt14}>
        {[190, 90, 120, 130].map((w) => (
          <View key={w} style={[styles.listRow, themed.line]}>
            <Dot size={20} />
            <Bar w={w} h={16} />
            <View style={styles.grow} />
            <Bar w={36} h={14} />
          </View>
        ))}
      </View>
    </>
  );
}

function Data() {
  const themed = useThemedStyles(makeThemed);
  return (
    <>
      <View style={styles.row}>
        {[0, 1, 2].map((i) => (
          <Bar key={i} w={84} h={30} r={999} />
        ))}
      </View>
      <View style={styles.mt12}>
        {[150, 110, 170, 90, 140, 120, 160, 100].map((w) => (
          <View key={w} style={[styles.listRow, styles.dataRow, themed.line]}>
            <Bar w={w} h={14} />
            <View style={styles.grow} />
            <Bar w={48} h={14} />
            <Bar w={64} h={14} />
          </View>
        ))}
      </View>
    </>
  );
}

const SHAPES = { expenses: Expenses, todo: Todo, data: Data } as const;

/** The page's shape in bars, in place of its content (`pgSk`). */
export function SkeletonPage({ kind, testID }: { kind: PageSkeletonKind; testID?: string }) {
  const Shape = SHAPES[kind];
  return (
    <View accessible accessibilityLabel="Loading" accessibilityState={{ busy: true }} testID={testID}>
      <Shape />
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: "row", alignItems: "center", gap: 12 },
  grow: { flex: 1 },
  mt10: { marginTop: 10 },
  mt12: { marginTop: 12 },
  mt14: { marginTop: 14 },
  mt22: { marginTop: 22 },
  // `.pg-sk .hr`: a hairline, 20 above and below.
  hr: { height: 1, marginVertical: 20 },
  ring: { backgroundColor: "transparent", borderWidth: 22 },
  legend: { flex: 1, gap: 16 },
  // `.pg-sk .grid7`: three weeks of seven days, 4 apart each way.
  grid: { gap: 4 },
  gridRow: { flexDirection: "row", gap: 4 },
  // `.pg-sk .wk`: seven days, each its name over its date, 8 apart.
  week: { flexDirection: "row", justifyContent: "space-between" },
  weekDay: { flex: 1, alignItems: "center", gap: 8 },
  // `.pg-sk .row`: 52 high, 16 apart, a hairline under it.
  listRow: { height: 52, flexDirection: "row", alignItems: "center", gap: 16, borderBottomWidth: 1 },
  dataRow: { gap: 24 },
});

const makeThemed = (t: ThemeLook) =>
  StyleSheet.create({
    hr: { backgroundColor: t.ink.line },
    line: { borderBottomColor: t.ink.line },
  });
