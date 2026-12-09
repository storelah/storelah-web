// `dayColumns`: a pay month's spending a day, today marked (`poc.html` dayChart), in the app's chart colour (AppLook
// `scale`). A tap on a day shows its day and figure. Revision 1 drew a dotted recommended line with its figure (`line`),
// and a day picked from the calendar darker, its heading in the caption's place with a ✕ (`pick`).
//
// Board v127 (rounds 95 and 97, fcA2, cmChart): what was spent each day up to today as one line, 2 pt in `--c-spent`
// (the scale's second step), a light shade of it under the line (16%), today's dot (6 pt, ringed 2 pt in the card's
// grey) and a picked day's (8 pt in `--b1`, the scale's first, with a 1 pt guide down to the axis). The days stay as
// touching columns, invisible, that take the taps: a day tapped shows its dot while its tip is open. No forecast: a day
// still to come draws nothing, and a pay month still to come draws no line at all and says so (`futureCaption`). What
// was planned a day stays a dotted line across (`plan`). A day before setup has no point (`tips.before` says why).
// Under the chart, the commitments paid so far (`paid`, from the days' `out` items): its words and figure, then a small
// step line, 36 high, a step up on each commitment's day, in Salary breakdown's Commitments grey with its shade, up to
// today, each step tipped with its name, amount and date. Then the axis and the key: Spent where a day has come, and
// Plan a day. Revision 10's hatched last-month bars and commitment dots are no longer drawn.
import { useEffect, useRef, useState, type ReactNode } from "react";
import { Pressable, StyleSheet, View, type GestureResponderEvent, type ViewStyle } from "react-native";
import Animated, {
  Easing,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withDelay,
  withSequence,
  withTiming,
} from "react-native-reanimated";
import Svg, { Line, Path } from "react-native-svg";

import { formatValue, plainText, resolve, valueOf } from "@storelah/shared/blocks/bind";
import { dayMonth } from "@storelah/shared/money/ymd";

import { Text } from "@/ui/Text";
import {
  BREAKDOWN,
  DAY_FAINT,
  FONTS,
  useLookInk,
  useSchemed,
  useTheme,
  useThemedStyles,
  type ThemeLook,
} from "@/ui/tokens";

import { SCROLL_SETTLE_MS } from "./actions";
import { useGlance } from "../glance";
import { useBound, useStateValue, useTree, type BlockProps } from "./bind";
import { weekdayDate, type Day, type DayItem } from "./days";
import { CloseGlyph } from "./icons";
import { useCardText } from "./look";
import { treeStore } from "./store";
import { useTip } from "./Tip";

const CHART_HEIGHT = 110;
/** The commitments' chart (`.cm-ch`): a third of the spending's, so the spending stays the main one. */
const PAID_HEIGHT = 36;
/** The line's stroke and the shade under it (`.ln-svg path`, `.ln-area`; `.cm-line`, `.cm-area`). */
const LINE = { stroke: 2, shade: 0.16 } as const;
/** A day's dot and the picked day's (`.ld`, `.c.pick .ld`), each ringed in the card's grey. */
const DOT = { size: 6, picked: 8, ring: 2 } as const;
/** Where the axis's first date and Payday give way to Today (`fcAxis`), as shares of the width. */
const AXIS_ROOM = { start: 0.16, end: 0.84 } as const;
const EASE_POP = Easing.bezier(0.2, 0.8, 0.2, 1);

type Tips = { today?: string; empty?: string; later?: string; line?: string; before?: string };
type Key = { spent: string; plan: string };
type PaidWords = { caption: string; pastCaption: string; futureCaption: string };

/** The top of the chart: its tallest day, what was planned a day, or RM 60, with a little room (`fcA2`). */
export const chartMax = (spent: readonly number[], planned: number): number =>
  Math.max(60, planned * 1.6, ...spent) * 1.05;

/** A day that has come but came before setup: nothing was recorded, so it has no point on the line. */
const beforeSetup = (day: Day) => day.when !== "later" && day.limit === null;

/** What a tap on a day says: its day and what it spent; none for a day still to come unless `later` says so. */
export function columnTip(day: Day, tips: Tips, currency?: string | null): string | null {
  const on = dayMonth(day.date);
  if (day.when === "later") return tips.later ? `${on}\n${tips.later}` : null;
  if (beforeSetup(day) && tips.before) return `${on}\n${tips.before}`;
  const amount = formatValue(day.spent, "rmShort", currency);
  if (day.when === "today" && tips.today) return `${on}, ${tips.today}\n${day.spent ? amount : (tips.empty ?? amount)}`;
  return `${on}\n${amount}`;
}

/** One step of the commitments' line: the day (its place in the month) a commitment left, and what had left by then. */
export type PaidStep = { at: number; day: Day; item: DayItem; sum: number };

/**
 * The commitments of a pay month's days (`cmChart`): all of them (`total`), what has left up to today, today's
 * included (`paid`; a month passed, all; one to come, none), the last day that counts (`end`, -1 for a month to come)
 * and each one that has left as a step.
 */
export function commitmentsPaid(days: readonly Day[]): { paid: number; total: number; end: number; steps: PaidStep[] } {
  let end = -1;
  days.forEach((day, at) => {
    if (day.when !== "later") end = at;
  });
  let paid = 0;
  let total = 0;
  const steps: PaidStep[] = [];
  days.forEach((day, at) => {
    for (const item of day.items ?? []) {
      if (item.type !== "out") continue;
      total += item.amount;
      if (at > end) continue;
      paid += item.amount;
      steps.push({ at, day, item, sum: paid });
    }
  });
  return { paid, total, end, steps };
}

/** A line through `points` (x, y in points), and the shade under it down to `bottom`. */
function lineOf(points: readonly [number, number][], bottom: number): { line: string; area: string } {
  const f = (n: number) => n.toFixed(1);
  const line = points.map(([x, y], i) => `${i ? "L" : "M"}${f(x)} ${f(y)}`).join("");
  const first = points[0];
  const last = points[points.length - 1];
  return { line, area: `M${f(first[0])} ${bottom}${line.replace(/^M/, "L")}L${f(last[0])} ${bottom}Z` };
}

/** A day's dot (`.ld`): at its value's height in its column's middle, ringed in the card's grey. */
function Dot({
  share,
  color,
  ring,
  size,
  pop,
  testID,
}: {
  share: number;
  color: string;
  ring: string;
  size: number;
  pop?: ReturnType<typeof useAnimatedStyle<ViewStyle>>;
  testID: string;
}) {
  const outer = size + DOT.ring * 2;
  return (
    <Animated.View
      pointerEvents="none"
      style={[
        styles.dot,
        {
          bottom: `${share}%`,
          width: outer,
          height: outer,
          borderRadius: outer / 2,
          marginLeft: -outer / 2,
          marginBottom: -outer / 2,
          borderWidth: DOT.ring,
          borderColor: ring,
          backgroundColor: color,
        },
        pop,
      ]}
      testID={testID}
    />
  );
}

/** The picked day's dot comes up from a little smaller, as the chart arrives (board seeDay: scale .55 to 1, 320 ms). */
function PickedDot({ share, color, ring }: { share: number; color: string; ring: string }) {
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
  const pop = useAnimatedStyle(() => ({ transform: [{ scale: scale.get() }] }));
  return (
    <>
      <View
        pointerEvents="none"
        style={[styles.guide, { height: `${share}%`, backgroundColor: color }]}
        testID="day-picked-guide"
      />
      <Dot share={share} color={color} ring={ring} size={DOT.picked} pop={pop} testID="day-picked-dot" />
    </>
  );
}

/** The key's marks, drawn as the chart draws them (`FC_SW`): the line, and the plan's dots. */
function KeyMark({ kind, color, faint }: { kind: keyof Key; color: string; faint: string }) {
  if (kind === "spent")
    return (
      <Svg width={16} height={6}>
        <Line x1={2} y1={3} x2={14} y2={3} stroke={color} strokeWidth={LINE.stroke} strokeLinecap="round" />
      </Svg>
    );
  return (
    <Svg width={16} height={6}>
      <Line
        x1={1.5}
        y1={3}
        x2={15}
        y2={3}
        stroke={faint}
        strokeWidth={1.5}
        strokeDasharray="1 4"
        strokeLinecap="round"
      />
    </Svg>
  );
}

/** Spent and Plan a day under the chart, each only where the chart shows it. */
function ChartKey({ words, show, color, faint }: { words: Key; show: (keyof Key)[]; color: string; faint: string }) {
  const themed = useThemedStyles(makeThemed);
  return (
    <View style={styles.legend} testID="day-key">
      {show.map((kind) => (
        <View key={kind} style={styles.legendItem} testID={`day-key-${kind}`}>
          <KeyMark kind={kind} color={color} faint={faint} />
          <Text style={[styles.legendWords, themed.legendWords]}>{words[kind]}</Text>
        </View>
      ))}
    </View>
  );
}

/**
 * The commitments paid so far (`cmChart`): its words and figure, then a step line from payday up to today on the same
 * days as the chart above, in Salary breakdown's Commitments grey with its shade, today's dot on it, and each step a tap
 * that says the commitment's name, amount and date. Nothing when the month has no commitments.
 */
function PaidChart({
  days,
  words,
  width,
  currency,
}: {
  days: readonly Day[];
  words: PaidWords;
  width: number;
  currency?: string | null;
}) {
  const themed = useThemedStyles(makeThemed);
  const t = useTheme();
  const { commit } = useSchemed(BREAKDOWN);
  const showTip = useTip();
  const box = useRef<View>(null);
  const { paid, total, end, steps } = commitmentsPaid(days);
  if (total <= 0 || days.length === 0) return null;
  const money = (n: number) => formatValue(n, "rmShort", currency);
  const current = days.some((d) => d.when === "today");
  const future = !current && days[0].when === "later";
  const [label, figure] = current
    ? [words.caption, `${money(paid)} of ${money(total)}`]
    : future
      ? [words.futureCaption, money(total)]
      : [words.pastCaption, money(paid)];
  const slot = width / days.length;
  const x = (at: number) => ((at + 0.5) * slot).toFixed(1);
  const y = (v: number) => (PAID_HEIGHT - (v / total) * PAID_HEIGHT).toFixed(1);
  let path = `M${x(0)} ${PAID_HEIGHT}`;
  for (const step of steps) path += `H${x(step.at)}V${y(step.sum)}`;
  path += `H${x(end)}`;
  return (
    <>
      <View style={styles.paidHead} testID="day-paid">
        <Text style={[styles.paidWords, themed.paidWords]}>{label}</Text>
        <Text style={[styles.paidFigure, themed.paidFigure]} tabular numberOfLines={1}>
          {figure}
        </Text>
      </View>
      <View
        ref={box}
        collapsable={false}
        style={[styles.paidChart, { borderBottomColor: t.ink.line }]}
        accessible
        accessibilityRole="image"
        accessibilityLabel={`${label}, ${figure}`}
        testID="day-paid-chart"
      >
        {end >= 0 && width > 0 ? (
          <Svg width={width} height={PAID_HEIGHT} style={StyleSheet.absoluteFill} pointerEvents="none">
            <Path d={`${path}V${PAID_HEIGHT}Z`} fill={commit} fillOpacity={LINE.shade} testID="day-paid-area" />
            <Path
              d={path}
              fill="none"
              stroke={commit}
              strokeWidth={LINE.stroke}
              strokeLinejoin="round"
              strokeLinecap="round"
              testID="day-paid-line"
            />
          </Svg>
        ) : null}
        {current ? (
          <View pointerEvents="none" style={[styles.paidNow, { left: `${((end + 0.5) / days.length) * 100}%` }]}>
            <Dot
              share={(paid / total) * 100}
              color={commit}
              ring={t.ink.surface}
              size={DOT.size}
              testID="day-paid-now"
            />
          </View>
        ) : null}
        {steps.map(({ at, day, item }, i) => {
          const tip = `${item.what} · ${money(item.amount)} · ${dayMonth(day.date)}`;
          return (
            <Pressable
              key={`${day.date}-${i}`}
              accessibilityRole="button"
              accessibilityLabel={tip.split(" · ").join(", ")}
              onPress={() => showTip(tip, box.current, { x: at * slot, width: slot })}
              style={[styles.paidHit, { left: `${((at + 0.5) / days.length) * 100}%` }]}
              testID="day-paid-step"
            />
          );
        })}
      </View>
    </>
  );
}

export function DayColumnsBlock({ node }: BlockProps) {
  const themed = useThemedStyles(makeThemed);
  const scope = useBound(node);
  const { slug } = useTree();
  const [stored, setPick] = useStateValue(node.pick as string | undefined);
  // A pick belongs to the app page's chart: Home's keeps to its one month (`poc.html` dayChart's `paged`).
  const pick = useGlance() ? null : stored;
  const showTip = useTip();
  // The tip on show, so a day tapped keeps its dot only while its own tip is open.
  const tipText = treeStore(slug)((s) => s.tip?.text ?? null);
  const [tapped, setTapped] = useState<{ date: string; tip: string } | null>(null);
  // The chart's scale in the scheme: the line in `--c-spent` (its second step), the day picked in `--b1`, which turns
  // light in dark so it still stands out from the rest.
  const { scale } = useLookInk();
  const t = useTheme();
  const cardText = useCardText();
  const faint = useSchemed(DAY_FAINT);
  const chart = useRef<View>(null);
  const label = useRef<View>(null);
  const [width, setWidth] = useState(0);
  const days = (resolve(String(node.days), scope) as Day[] | undefined) ?? [];
  const amount = (ref: unknown): number | null => {
    const value = valueOf(ref, scope);
    return typeof value === "number" ? value : null;
  };
  const line = amount(node.line) ?? 0;
  const plan = amount(node.plan);
  const max = chartMax(
    days.filter((d) => d.when !== "later").map((d) => d.spent),
    plan ?? line,
  );
  const tips = (node.tips ?? {}) as Tips;
  const todayAt = days.findIndex((d) => d.when === "today");
  const current = todayAt >= 0;
  const future = !current && days[0]?.when === "later";
  const past = !current && !future;
  const picked = days.find((d) => d.date === pick);
  const first = days[0]?.date;
  const final = days[days.length - 1]?.date;
  const words = node.key as Key | undefined;
  const paidWords = node.paid as PaidWords | undefined;
  const planned = plan === null ? "" : `, planned ${formatValue(plan, "rm", scope.currency)} a day`;
  const todayShare = current ? (todayAt + 0.5) / days.length : -1;
  const shareOf = (value: number) => (value / max) * 100;
  // The line's points: each day that has come since setup, at its day's middle.
  const slot = days.length ? width / days.length : 0;
  const points: [number, number][] = [];
  days.forEach((day, at) => {
    if (day.when !== "later" && !beforeSetup(day))
      points.push([(at + 0.5) * slot, CHART_HEIGHT - (shareOf(day.spent) / 100) * CHART_HEIGHT]);
  });
  const drawn = width > 0 && points.length > 1 ? lineOf(points, CHART_HEIGHT) : null;
  const shown: (keyof Key)[] = [];
  if (days.some((d) => d.when !== "later")) shown.push("spent");
  if (plan !== null) shown.push("plan");

  const onColumns = (e: GestureResponderEvent) => {
    if (width === 0 || days.length === 0) return;
    const at = Math.max(0, Math.min(days.length - 1, Math.floor(e.nativeEvent.locationX / slot)));
    const tip = columnTip(days[at], tips, scope.currency);
    if (!tip) return;
    setTapped({ date: days[at].date, tip });
    showTip(tip, chart.current, { x: at * slot, width: slot });
  };

  let caption: ReactNode;
  if (picked) {
    caption = (
      <>
        <Text style={[styles.pickedHead, themed.pickedHead]} tabular testID="day-picked">
          {`${weekdayDate(picked.date)} · ${formatValue(picked.spent, "rmShort", scope.currency)}`}
        </Text>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Clear the day"
          onPress={() => setPick(null)}
          hitSlop={10}
          style={[styles.clear, themed.clear]}
          testID="day-clear"
        >
          <CloseGlyph color={t.ink.ink3} />
        </Pressable>
      </>
    );
  } else {
    const text = (future && node.futureCaption) || (past && node.pastCaption) || node.caption;
    caption = <Text style={[styles.caption, themed.caption]}>{plainText(String(text), scope)}</Text>;
  }

  return (
    <View style={styles.box}>
      <View style={styles.head}>{caption}</View>
      <View
        ref={chart}
        collapsable={false}
        style={styles.chart}
        testID={`${node.id}-chart`}
        onLayout={(e) => setWidth(e.nativeEvent.layout.width)}
        accessible
        accessibilityRole="image"
        accessibilityLabel={
          first && final ? `Spending each day, ${dayMonth(first)} to ${dayMonth(final)}${planned}` : undefined
        }
      >
        {drawn ? (
          <Svg width={width} height={CHART_HEIGHT} style={StyleSheet.absoluteFill} pointerEvents="none">
            <Path d={drawn.area} fill={scale[1]} fillOpacity={LINE.shade} testID={`${node.id}-area`} />
            <Path
              d={drawn.line}
              fill="none"
              stroke={scale[1]}
              strokeWidth={LINE.stroke}
              strokeLinejoin="round"
              strokeLinecap="round"
              testID={`${node.id}-spent`}
            />
          </Svg>
        ) : null}
        <Pressable style={styles.columns} onPress={onColumns} testID={`${node.id}-columns`}>
          {days.map((day) => {
            const has = day.when !== "later" && !beforeSetup(day);
            const share = shareOf(day.spent);
            return (
              <View key={day.date} style={styles.column}>
                {has && day.date === pick ? (
                  <PickedDot share={share} color={scale[0]} ring={t.ink.surface} />
                ) : has && (day.when === "today" || (day.date === tapped?.date && tipText === tapped.tip)) ? (
                  <Dot
                    share={share}
                    color={scale[1]}
                    ring={t.ink.surface}
                    size={DOT.size}
                    testID={day.when === "today" ? "day-today-dot" : "day-tapped-dot"}
                  />
                ) : null}
              </View>
            );
          })}
        </Pressable>
        {plan !== null && plan > 0 ? (
          <View pointerEvents="none" style={[styles.plan, { bottom: `${shareOf(plan)}%` }]} testID={`${node.id}-plan`}>
            <Svg width="100%" height={2}>
              <Line
                x1="0"
                y1="1"
                x2="100%"
                y2="1"
                stroke={faint}
                strokeWidth={1.5}
                strokeDasharray="0.01 3"
                strokeLinecap="round"
              />
            </Svg>
          </View>
        ) : null}
        {line > 0 ? (
          <View pointerEvents="box-none" style={[styles.line, { bottom: `${shareOf(line)}%` }]}>
            <View pointerEvents="none" style={styles.dots}>
              <Svg width="100%" height={2}>
                <Line
                  x1="0"
                  y1="1"
                  x2="100%"
                  y2="1"
                  stroke={t.ink.ink2}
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
              style={[styles.lineLabel, themed.lineLabel]}
              testID={`${node.id}-line`}
            >
              <Text style={[styles.lineWords, themed.lineWords, cardText.dotted]} tabular>
                {formatValue(line, "rm", scope.currency)}
              </Text>
            </Pressable>
          </View>
        ) : null}
      </View>
      {paidWords ? <PaidChart days={days} words={paidWords} width={width} currency={scope.currency} /> : null}
      <View style={styles.axis}>
        <Text style={[styles.axisWords, themed.axisWords]}>
          {first && !(current && todayShare < AXIS_ROOM.start) ? dayMonth(first) : ""}
        </Text>
        {current ? (
          <Text style={[styles.axisWords, styles.todayWord, themed.todayWord, { left: `${todayShare * 100}%` }]}>
            Today
          </Text>
        ) : null}
        <Text style={[styles.axisWords, themed.axisWords]}>
          {current ? (todayShare > AXIS_ROOM.end ? "" : "Payday") : final ? dayMonth(final) : ""}
        </Text>
      </View>
      {words ? <ChartKey words={words} show={shown} color={scale[1]} faint={faint} /> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  box: { marginTop: 16 },
  // `.dcap`: 14/20 (round 60), at least 24 high, 6 over the chart.
  head: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", minHeight: 24, marginBottom: 6 },
  caption: { fontFamily: FONTS.regular, fontSize: 14, lineHeight: 20 },
  pickedHead: { fontFamily: FONTS.medium, fontSize: 14, lineHeight: 20 },
  clear: {
    width: 24,
    height: 24,
    borderRadius: 12,
    alignItems: "center",
    justifyContent: "center",
  },
  chart: { height: CHART_HEIGHT },
  // `.cols.ln`: the days touch, so each one's middle is the line's x.
  columns: { flex: 1, flexDirection: "row" },
  column: { flex: 1, height: "100%", minWidth: 0 },
  dot: { position: "absolute", left: "50%" },
  // `.c.pick .lg`: 1 pt from the axis up to the picked day's dot.
  guide: { position: "absolute", left: "50%", bottom: 0, width: 1, marginLeft: -0.5 },
  // `.fc-pl`: across the chart, over the line, 1.5 dotted in the icons' grey.
  plan: { position: "absolute", left: 0, right: 0, height: 2, marginBottom: -1 },
  // `.cm-cap`: 14 under the chart, its words 13/18 in the quiet ink and the figure in ink-2, 500, tabular.
  paidHead: { flexDirection: "row", justifyContent: "space-between", alignItems: "baseline", gap: 12, marginTop: 14 },
  paidWords: { flexShrink: 1, fontFamily: FONTS.regular, fontSize: 13, lineHeight: 18 },
  paidFigure: { fontFamily: FONTS.medium, fontSize: 13, lineHeight: 18 },
  // `.cm-ch`: 36 high, 6 under its words, on a hairline.
  paidChart: { height: PAID_HEIGHT, marginTop: 6, borderBottomWidth: 1 },
  paidNow: { position: "absolute", top: 0, bottom: 0, width: 0 },
  // `.cm-hit i`: 16 wide on each step, 6 past the chart above and below.
  paidHit: { position: "absolute", top: -6, bottom: -6, width: 16, marginLeft: -8 },
  // `.dleg.fleg`: 8 under the axis, 14 across and 4 down between its items, 6 between a mark and its word.
  legend: { flexDirection: "row", flexWrap: "wrap", columnGap: 14, rowGap: 4, minHeight: 16, marginTop: 8 },
  legendItem: { flexDirection: "row", alignItems: "center", gap: 6 },
  legendWords: { fontFamily: FONTS.regular, fontSize: 13, lineHeight: 16 },
  line: { position: "absolute", left: 0, right: 0, height: 0 },
  dots: { position: "absolute", left: 0, right: 0, top: -1, height: 2 },
  lineLabel: {
    position: "absolute",
    right: 0,
    bottom: 3,
    paddingHorizontal: 3,
    borderRadius: 4,
  },
  lineWords: { fontFamily: FONTS.semibold, fontSize: 12, lineHeight: 14 },
  axis: { flexDirection: "row", justifyContent: "space-between", marginTop: 6 },
  axisWords: { fontFamily: FONTS.regular, fontSize: 12, lineHeight: 14 },
  todayWord: {
    position: "absolute",
    top: 0,
    fontFamily: FONTS.medium,
    transform: [{ translateX: "-50%" }],
  },
});

// Colour only, one set per scheme (useThemedStyles).
const makeThemed = (t: ThemeLook) =>
  StyleSheet.create({
    caption: { color: t.secondaryText },
    pickedHead: { color: t.ink.ink },
    clear: { backgroundColor: t.ink.bg },
    legendWords: { color: t.secondaryText },
    paidWords: { color: t.secondaryText },
    paidFigure: { color: t.ink.ink2 },
    lineLabel: { backgroundColor: t.ink.surface },
    lineWords: { color: t.ink.ink2 },
    axisWords: { color: t.secondaryText },
    todayWord: { color: t.ink.ink },
  });
