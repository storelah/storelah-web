// `dayColumns`: a pay month's spending, a column a day, and today marked (`poc.html` dayChart), in the app's chart colour
// (AppLook `scale`). What was planned a day is a soft line over a light area behind the days up to today, ending square
// on the right edge of today's bar (`poc.html` v69, `.zone`'s width); days ahead have grey forecast bars at what
// they may take, today's behind what it spent (`forecast`), with Actual and Forecast under the chart (`legend`). A tap
// on a column shows its day and figures. Revision 1 drew a dotted recommended line (`line`), and a day picked from the
// calendar darker, its heading in the caption's place with a ✕ (`pick`).
import { useEffect, useRef, useState, type ReactNode } from "react";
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
import { COLORS, FONTS, SECONDARY_TEXT, useLook } from "@/ui/tokens";

import { SCROLL_SETTLE_MS } from "./actions";
import { useGlance } from "../glance";
import { useBound, useStateValue, type BlockProps } from "./bind";
import { weekdayDate, type Day } from "./days";
import { CloseGlyph } from "./icons";
import { DOTTED } from "./look";
import { useTip } from "./Tip";

const CHART_HEIGHT = 110;
/** Between two columns (`.cols`' gap). */
const COLUMN_GAP = 2;

/**
 * How far the planned zone reaches across `width`: to the right edge of today's column, `todayAt` of `count` columns
 * with their gaps between them; across the whole chart on a page with no today.
 */
export function zoneWidth(width: number, count: number, todayAt: number): number {
  if (todayAt < 0 || count === 0) return width;
  const column = (width - (count - 1) * COLUMN_GAP) / count;
  return column * (todayAt + 1) + COLUMN_GAP * todayAt;
}
const EASE_POP = Easing.bezier(0.2, 0.8, 0.2, 1);

type Tips = { today?: string; empty?: string; later?: string; line?: string; actual?: string; forecast?: string };

/**
 * The top of the chart: its tallest column, what was planned a day or what a day may take, or RM 60, with a little
 * room (`poc.html` dayChart).
 */
export const chartMax = (spent: readonly number[], planned: number, forecast = 0): number =>
  Math.max(60, planned * 1.6, forecast * 1.2, ...spent) * 1.05;

/** What a tap on a day's column says. With a forecast, today's and the days ahead say what they may take. */
export function columnTip(day: Day, tips: Tips, forecast: number | null = null, currency?: string | null): string {
  const on = dayMonth(day.date);
  const amount = formatValue(day.spent, "rmShort", currency);
  const ahead = forecast === null ? "" : `${tips.forecast ?? ""} ${formatValue(forecast, "rm", currency)}`;
  if (day.when === "later")
    return forecast === null ? `${on}\n${tips.later ?? ""}` : `${on}\n${ahead}\n${tips.later ?? ""}`;
  if (day.when === "today") {
    const today = `${on}, ${tips.today ?? "today"}`;
    if (forecast !== null) return `${today}\n${tips.actual ?? ""} ${amount}\n${ahead}`;
    return `${today}\n${day.spent ? amount : (tips.empty ?? "")}`;
  }
  return `${on}\n${amount}`;
}

/** A picked bar comes up from a little lower, as the chart arrives. */
function PickedBar({ height, color }: { height: `${number}%`; color: string }) {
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
  return (
    <Animated.View
      style={[styles.bar, styles.picked, { height, backgroundColor: color }, pop]}
      testID="day-picked-bar"
    />
  );
}

const share = (value: number, max: number): `${number}%` => `${(value / max) * 100}%`;

function Column({
  day,
  max,
  picked,
  forecast,
  scale,
}: {
  day: Day;
  max: number;
  picked: boolean;
  forecast: number | null;
  scale: readonly string[];
}) {
  if (day.when === "later") {
    return (
      <View style={styles.column}>
        {forecast === null ? (
          <View style={[styles.bar, styles.later]} />
        ) : (
          <View style={[styles.bar, styles.ahead, { height: share(forecast, max) }]} />
        )}
      </View>
    );
  }
  const height = share(day.spent, max);
  const today = day.when === "today";
  return (
    <View style={styles.column}>
      {today && forecast !== null ? (
        <View style={[styles.bar, styles.ahead, styles.behind, { height: share(forecast, max) }]} />
      ) : null}
      {picked ? (
        <PickedBar height={height} color={scale[0]} />
      ) : (
        <View
          style={[styles.bar, today && forecast === null ? styles.today : null, { height, backgroundColor: scale[1] }]}
        />
      )}
    </View>
  );
}

/** What was planned a day, behind the days up to today: a soft line over a light area, square at its end. */
function Zone({ height, width, color }: { height: `${number}%`; width: number; color: string }) {
  return (
    <View pointerEvents="none" style={[styles.zone, { height, width }]} testID="day-zone">
      <View style={[StyleSheet.absoluteFill, styles.zoneArea, { backgroundColor: color }]} />
      <View style={[styles.zoneLine, { backgroundColor: color }]} />
    </View>
  );
}

/** Actual and Forecast under a page that has a forecast; the same room, empty, under one that has passed. */
function Legend({
  legend,
  current,
  past,
  color,
}: {
  legend: { actual: string; forecast: string };
  current: boolean;
  past: boolean;
  color: string;
}) {
  return (
    <View style={styles.legend} testID="day-legend">
      {current ? (
        <View style={styles.legendItem}>
          <View style={[styles.swatch, { backgroundColor: color }]} />
          <Text style={styles.legendWords}>{legend.actual}</Text>
        </View>
      ) : null}
      {past ? null : (
        <View style={styles.legendItem}>
          <View style={[styles.swatch, styles.ahead]} />
          <Text style={styles.legendWords}>{legend.forecast}</Text>
        </View>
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
  const { scale } = useLook();
  const chart = useRef<View>(null);
  const label = useRef<View>(null);
  const width = useRef(0);
  const [chartWidth, setChartWidth] = useState(0);
  const days = (resolve(String(node.days), scope) as Day[] | undefined) ?? [];
  const amount = (ref: unknown): number | null => {
    const value = valueOf(ref, scope);
    return typeof value === "number" ? value : null;
  };
  const line = amount(node.line) ?? 0;
  const zone = amount(node.zone);
  const forecast = amount(node.forecast);
  const max = chartMax(
    days.filter((d) => d.when !== "later").map((d) => d.spent),
    zone ?? line,
    forecast ?? 0,
  );
  const tips = (node.tips ?? {}) as Tips;
  const todayAt = days.findIndex((d) => d.when === "today");
  const current = todayAt >= 0;
  const future = !current && days[0]?.when === "later";
  const past = !current && !future;
  const picked = days.find((d) => d.date === pick);
  const first = days[0]?.date;
  const last = days[days.length - 1]?.date;
  const legend = node.legend as { actual: string; forecast: string } | undefined;
  const planned = zone === null ? "" : `, planned ${formatValue(zone, "rm", scope.currency)} a day`;
  const now = current && forecast !== null ? `, now ${formatValue(forecast, "rm", scope.currency)} a day` : "";

  const onColumns = (e: GestureResponderEvent) => {
    if (width.current === 0 || days.length === 0) return;
    const slot = width.current / days.length;
    const at = Math.max(0, Math.min(days.length - 1, Math.floor(e.nativeEvent.locationX / slot)));
    showTip(columnTip(days[at], tips, forecast, scope.currency), chart.current, { x: at * slot, width: slot });
  };

  let caption: ReactNode;
  if (picked) {
    caption = (
      <>
        <Text style={styles.pickedHead} tabular testID="day-picked">
          {`${weekdayDate(picked.date)} · ${formatValue(picked.spent, "rmShort", scope.currency)}`}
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
    const text = (future && node.futureCaption) || (past && node.pastCaption) || node.caption;
    caption = <Text style={styles.caption}>{plainText(String(text), scope)}</Text>;
  }

  return (
    <View style={styles.box}>
      <View style={styles.head}>{caption}</View>
      <View
        ref={chart}
        collapsable={false}
        style={styles.chart}
        testID={`${node.id}-chart`}
        onLayout={(e) => {
          width.current = e.nativeEvent.layout.width;
          setChartWidth(e.nativeEvent.layout.width);
        }}
        accessible
        accessibilityRole="image"
        accessibilityLabel={
          first && last ? `Spending each day, ${dayMonth(first)} to ${dayMonth(last)}${planned}${now}` : undefined
        }
      >
        {zone !== null && !future && days.length && chartWidth > 0 ? (
          <Zone height={share(zone, max)} width={zoneWidth(chartWidth, days.length, todayAt)} color={scale[1]} />
        ) : null}
        <Pressable style={styles.columns} onPress={onColumns} testID={`${node.id}-columns`}>
          {days.map((day) => (
            <Column key={day.date} day={day} max={max} picked={day.date === pick} forecast={forecast} scale={scale} />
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
                {formatValue(line, "rm", scope.currency)}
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
      {legend ? <Legend legend={legend} current={current} past={past} color={scale[1]} /> : null}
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
  columns: { flex: 1, flexDirection: "row", alignItems: "flex-end", gap: COLUMN_GAP },
  column: { flex: 1, height: "100%", justifyContent: "flex-end", minWidth: 0 },
  bar: {
    minHeight: 2,
    borderTopLeftRadius: 3,
    borderTopRightRadius: 3,
    borderBottomLeftRadius: 1,
    borderBottomRightRadius: 1,
  },
  today: { opacity: 0.7 },
  later: { height: 2, backgroundColor: COLORS.lineStrong },
  ahead: { backgroundColor: COLORS.fc },
  behind: { position: "absolute", left: 0, right: 0, bottom: 0 },
  // `.zone`: the chart colour at 10 % under a line of it at 60 %, whatever the ground.
  zone: { position: "absolute", left: 0, bottom: 0 },
  zoneArea: { opacity: 0.1 },
  zoneLine: { height: 1.5, opacity: 0.6 },
  legend: { flexDirection: "row", gap: 14, minHeight: 16, marginTop: 8 },
  legendItem: { flexDirection: "row", alignItems: "center", gap: 6 },
  legendWords: { fontFamily: FONTS.regular, fontSize: 13, lineHeight: 16, color: SECONDARY_TEXT },
  swatch: { width: 9, height: 9, borderRadius: 2 },
  picked: { transformOrigin: "50% 100%" },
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
