// `dayColumns`: a pay month's spending, a column a day, with the dotted recommended line and today marked (`poc.html`
// dayChart). A tap on a column shows its day and figure. A day picked from the calendar turns darker, and its heading
// takes the caption's place with a ✕.
import { useEffect, useRef, type ReactNode } from "react";
import { Pressable, StyleSheet, View, type GestureResponderEvent } from "react-native";
import Animated, {
  Easing,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withDelay,
  withSequence,
  withTiming,
} from "react-native-reanimated";
import Svg, { Line } from "react-native-svg";

import { formatValue, plainText, resolve, valueOf } from "@storelah/shared/blocks/bind";
import { dayMonth } from "@storelah/shared/money/ymd";

import { Text } from "@/ui/Text";
import { COLORS, FONTS, SECONDARY_TEXT } from "@/ui/tokens";

import { SCROLL_SETTLE_MS } from "./actions";
import { useGlance } from "../glance";
import { useBound, useStateValue, type BlockProps } from "./bind";
import { weekdayDate, type Day } from "./days";
import { CloseGlyph } from "./icons";
import { DOTTED } from "./look";
import { useTip } from "./Tip";

const CHART_HEIGHT = 100;
const EASE_POP = Easing.bezier(0.2, 0.8, 0.2, 1);

type Tips = { today?: string; empty?: string; later?: string; line?: string };

/** The top of the chart: its tallest column, the recommended line or RM 60, with a little room (`poc.html` dayChart). */
export const chartMax = (spent: readonly number[], line: number): number => Math.max(60, line * 1.6, ...spent) * 1.05;

/** What a tap on a day's column says. */
export function columnTip(day: Day, tips: Tips): string {
  const on = dayMonth(day.date);
  const amount = formatValue(day.spent, "rmShort");
  if (day.when === "later") return `${on}\n${tips.later ?? ""}`;
  if (day.when === "today") return `${on}, ${tips.today ?? "today"}\n${day.spent ? amount : (tips.empty ?? "")}`;
  return `${on}\n${amount}`;
}

/** A picked bar comes up from a little lower, as the chart arrives. */
function PickedBar({ height }: { height: `${number}%` }) {
  const reduced = useReducedMotion();
  const scale = useSharedValue(1);
  useEffect(() => {
    if (reduced) return;
    scale.set(
      withDelay(
        SCROLL_SETTLE_MS,
        withSequence(withTiming(0.55, { duration: 0 }), withTiming(1, { duration: 320, easing: EASE_POP })),
      ),
    );
  }, [reduced, scale]);
  const pop = useAnimatedStyle(() => ({ transform: [{ scaleY: scale.get() }] }));
  return <Animated.View style={[styles.bar, styles.picked, { height }, pop]} testID="day-picked-bar" />;
}

function Column({ day, max, picked }: { day: Day; max: number; picked: boolean }) {
  if (day.when === "later") {
    return (
      <View style={styles.column}>
        <View style={[styles.bar, styles.later]} />
      </View>
    );
  }
  const height: `${number}%` = `${(day.spent / max) * 100}%`;
  return (
    <View style={styles.column}>
      {picked ? (
        <PickedBar height={height} />
      ) : (
        <View style={[styles.bar, day.when === "today" ? styles.today : null, { height }]} />
      )}
    </View>
  );
}

export function DayColumnsBlock({ node }: BlockProps) {
  const scope = useBound(node);
  const [stored, setPick] = useStateValue(node.pick as string | undefined);
  // A pick belongs to the app page's chart: Home's keeps to its one month (`poc.html` dayChart's `paged`).
  const pick = useGlance() ? null : stored;
  const showTip = useTip();
  const chart = useRef<View>(null);
  const label = useRef<View>(null);
  const width = useRef(0);
  const days = (resolve(String(node.days), scope) as Day[] | undefined) ?? [];
  const lineValue = valueOf(node.line, scope);
  const line = typeof lineValue === "number" ? lineValue : 0;
  const max = chartMax(
    days.filter((d) => d.when !== "later").map((d) => d.spent),
    line,
  );
  const tips = (node.tips ?? {}) as Tips;
  const todayAt = days.findIndex((d) => d.when === "today");
  const current = todayAt >= 0;
  const picked = days.find((d) => d.date === pick);
  const first = days[0]?.date;
  const last = days[days.length - 1]?.date;

  const onColumns = (e: GestureResponderEvent) => {
    if (width.current === 0 || days.length === 0) return;
    const slot = width.current / days.length;
    const at = Math.max(0, Math.min(days.length - 1, Math.floor(e.nativeEvent.locationX / slot)));
    showTip(columnTip(days[at], tips), chart.current, { x: at * slot, width: slot });
  };

  let caption: ReactNode;
  if (picked) {
    caption = (
      <>
        <Text style={styles.pickedHead} tabular testID="day-picked">
          {`${weekdayDate(picked.date)} · ${formatValue(picked.spent, "rmShort")}`}
        </Text>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Clear the day"
          onPress={() => setPick(null)}
          hitSlop={10}
          style={styles.clear}
          testID="day-clear"
        >
          <CloseGlyph color={COLORS.ink3} />
        </Pressable>
      </>
    );
  } else {
    const text = current || !node.pastCaption ? node.caption : node.pastCaption;
    caption = <Text style={styles.caption}>{plainText(String(text), scope)}</Text>;
  }

  return (
    <View style={styles.box}>
      <View style={styles.head}>{caption}</View>
      <View
        ref={chart}
        collapsable={false}
        style={styles.chart}
        onLayout={(e) => {
          width.current = e.nativeEvent.layout.width;
        }}
        accessible
        accessibilityRole="image"
        accessibilityLabel={first && last ? `Spending each day, ${dayMonth(first)} to ${dayMonth(last)}` : undefined}
      >
        <Pressable style={styles.columns} onPress={onColumns} testID={`${node.id}-columns`}>
          {days.map((day) => (
            <Column key={day.date} day={day} max={max} picked={day.date === pick} />
          ))}
        </Pressable>
        {line > 0 ? (
          <View pointerEvents="box-none" style={[styles.line, { bottom: `${(line / max) * 100}%` }]}>
            <View pointerEvents="none" style={styles.dots}>
              <Svg width="100%" height={2}>
                <Line
                  x1="0"
                  y1="1"
                  x2="100%"
                  y2="1"
                  stroke={COLORS.ink2}
                  strokeWidth={1.5}
                  strokeDasharray="0.01 3"
                  strokeLinecap="round"
                />
              </Svg>
            </View>
            <Pressable
              ref={label}
              collapsable={false}
              accessibilityRole="button"
              onPress={() => tips.line && showTip(plainText(tips.line, scope), label.current)}
              style={styles.lineLabel}
              testID={`${node.id}-line`}
            >
              <Text style={[styles.lineWords, DOTTED]} tabular>
                {formatValue(line, "rm")}
              </Text>
            </Pressable>
          </View>
        ) : null}
      </View>
      <View style={styles.axis}>
        <Text style={styles.axisWords}>{first ? dayMonth(first) : ""}</Text>
        {current ? (
          <Text style={[styles.axisWords, styles.todayWord, { left: `${((todayAt + 0.5) / days.length) * 100}%` }]}>
            Today
          </Text>
        ) : null}
        <Text style={styles.axisWords}>{current ? "Payday" : last ? dayMonth(last) : ""}</Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  box: { marginTop: 16 },
  head: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", minHeight: 24, marginBottom: 6 },
  caption: { fontFamily: FONTS.regular, fontSize: 15, lineHeight: 20, color: SECONDARY_TEXT },
  pickedHead: { fontFamily: FONTS.medium, fontSize: 15, lineHeight: 20, color: COLORS.ink },
  clear: {
    width: 24,
    height: 24,
    borderRadius: 12,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: COLORS.bg,
  },
  chart: { height: CHART_HEIGHT },
  columns: { flex: 1, flexDirection: "row", alignItems: "flex-end", gap: 2 },
  column: { flex: 1, height: "100%", justifyContent: "flex-end", minWidth: 0 },
  bar: {
    minHeight: 2,
    borderTopLeftRadius: 3,
    borderTopRightRadius: 3,
    borderBottomLeftRadius: 1,
    borderBottomRightRadius: 1,
    backgroundColor: COLORS.b2,
  },
  today: { opacity: 0.7 },
  later: { height: 2, backgroundColor: COLORS.lineStrong },
  picked: { backgroundColor: COLORS.b1, transformOrigin: "50% 100%" },
  line: { position: "absolute", left: 0, right: 0, height: 0 },
  dots: { position: "absolute", left: 0, right: 0, top: -1, height: 2 },
  lineLabel: {
    position: "absolute",
    right: 0,
    bottom: 3,
    paddingHorizontal: 3,
    borderRadius: 4,
    backgroundColor: COLORS.surface,
  },
  lineWords: { fontFamily: FONTS.semibold, fontSize: 12, lineHeight: 14, color: COLORS.ink2 },
  axis: { flexDirection: "row", justifyContent: "space-between", marginTop: 6 },
  axisWords: { fontFamily: FONTS.regular, fontSize: 12, lineHeight: 14, color: SECONDARY_TEXT },
  todayWord: {
    position: "absolute",
    top: 0,
    fontFamily: FONTS.medium,
    color: COLORS.ink,
    transform: [{ translateX: "-50%" }],
  },
});
