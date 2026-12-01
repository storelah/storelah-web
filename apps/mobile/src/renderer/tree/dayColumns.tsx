// `dayColumns`: a pay month's spending, a column a day, and today marked (`poc.html` dayChart), in the app's chart colour
// (AppLook `scale`). A tap on a column shows its day and figures. Revision 1 drew a dotted recommended line with its
// figure (`line`), and a day picked from the calendar darker, its heading in the caption's place with a ✕ (`pick`).
//
// Revision 10 (board v103 `fcA2`, rounds 76 and 77): the days so far as solid bars, today's too; each day still to come
// as what the pay month before spent on its same day (`last`), a hatched bar, and nothing where it spent nothing (no
// stub); what was planned a day as a dotted line across the chart, over the bars, with no figure (`plan`); each
// commitment leaving as a 4 pt dot on a strip under the bars (`commits`), tipped with its name, amount and date; and
// the key under the axis (`key`): Spent where a day has come, Last month where a hatched bar shows, Plan a day,
// Commitment. A day before setup has no bar. The axis's first date hides when Today sits within 16% of it, Payday within
// 84%. Revision 9's planned zone, grey forecast bars and Actual / Forecast key are gone, and no sentence sits under it.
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
import Svg, { Line, Path } from "react-native-svg";

import { formatValue, plainText, resolve, valueOf } from "@storelah/shared/blocks/bind";
import { dayMonth } from "@storelah/shared/money/ymd";

import { Text } from "@/ui/Text";
import { DAY_FAINT, FONTS, useLookInk, useSchemed, useTheme, useThemedStyles, type ThemeLook } from "@/ui/tokens";

import { SCROLL_SETTLE_MS } from "./actions";
import { useGlance } from "../glance";
import { useBound, useStateValue, type BlockProps } from "./bind";
import { weekdayDate, type Day, type DayItem } from "./days";
import { CloseGlyph } from "./icons";
import { useCardText } from "./look";
import { useTip } from "./Tip";

const CHART_HEIGHT = 110;
/** Between two columns (`.cols`' gap). */
const COLUMN_GAP = 2;
/** Last month's hatch (`.cols .c.fh i`): 1 pt stripes 4 apart at 135°, the chart colour at 35%, with a 1 pt ring of it. */
const HATCH = { on: 1, every: 4, alpha: "59" } as const;
/**
 * The stripes as lines, `/` (x + y the same along each), HATCH.every apart across them, over a box bigger than any bar;
 * the bar clips them. Drawn, not an SVG pattern: react-native-svg's rotated pattern drew stray dots on the phone.
 */
const HATCH_PATH = (() => {
  const step = HATCH.every * Math.SQRT2;
  let d = "";
  for (let c = step / 2; c <= 640; c += step) d += `M${c.toFixed(2)} 0L0 ${c.toFixed(2)}`;
  return d;
})();
/** Where the axis's first date and Payday give way to Today (`fcAxis`), as shares of the width. */
const AXIS_ROOM = { start: 0.16, end: 0.84 } as const;
const EASE_POP = Easing.bezier(0.2, 0.8, 0.2, 1);

type Tips = { today?: string; empty?: string; later?: string; line?: string; last?: string };
type Key = { spent: string; last: string; plan: string; commit: string };

/** The top of the chart: its tallest column, what was planned a day, or RM 60, with a little room (`fcA2`). */
export const chartMax = (spent: readonly number[], planned: number): number =>
  Math.max(60, planned * 1.6, ...spent) * 1.05;

/** "#00b4d8" at an alpha of two hex digits. */
const withAlpha = (hex: string, alpha: string) => (/^#[0-9a-f]{6}$/i.test(hex) ? `${hex}${alpha}` : hex);

/** What a tap on a day's column says: its day and what it spent, or a day to come's last month's. */
export function columnTip(day: Day, tips: Tips, currency?: string | null): string {
  const on = dayMonth(day.date);
  if (day.when === "later") {
    if (day.last && day.lastDate)
      return `${on}\n${tips.last ?? ""} (${dayMonth(day.lastDate)}) ${formatValue(day.last, "rmShort", currency)}`;
    return `${on}\n${tips.later ?? ""}`;
  }
  const amount = formatValue(day.spent, "rmShort", currency);
  if (day.when === "today" && tips.today) return `${on}, ${tips.today}\n${day.spent ? amount : (tips.empty ?? amount)}`;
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

/** Last month's bar on a day to come: hatched in the chart colour, ringed in it (`.cols .c.fh i`). */
export function HatchedBar({ height, color, testID }: { height?: `${number}%`; color: string; testID?: string }) {
  const faint = withAlpha(color, HATCH.alpha);
  return (
    <View
      style={[styles.bar, styles.hatched, height ? { height } : styles.fill, { borderColor: faint }]}
      testID={testID}
    >
      <Svg width="100%" height="100%" style={StyleSheet.absoluteFill}>
        <Path d={HATCH_PATH} stroke={faint} strokeWidth={HATCH.on} fill="none" />
      </Svg>
    </View>
  );
}

function Column({
  day,
  max,
  picked,
  last,
  scale,
}: {
  day: Day;
  max: number;
  picked: boolean;
  last: boolean;
  scale: readonly string[];
}) {
  const themed = useThemedStyles(makeThemed);
  if (day.when === "later") {
    // A day to come: last month's same day where it spent something; else nothing at all, or revision 1's stub.
    if (last)
      return (
        <View style={styles.column}>
          {day.last ? <HatchedBar height={share(day.last, max)} color={scale[1]} testID="day-last-bar" /> : null}
        </View>
      );
    return (
      <View style={styles.column}>
        <View style={[styles.bar, styles.later, themed.later]} />
      </View>
    );
  }
  // A day before setup had nothing recorded: no bar at all (`.cols .c i.pre`).
  if (last && day.limit === null) return <View style={styles.column} testID="day-before-setup" />;
  const height = share(day.spent, max);
  return (
    <View style={styles.column}>
      {picked ? (
        <PickedBar height={height} color={scale[0]} />
      ) : (
        <View style={[styles.bar, { height, backgroundColor: scale[1] }]} />
      )}
    </View>
  );
}

/** The key's marks, drawn as the chart draws them (`FC_SW`). */
function KeyMark({ kind, color, faint }: { kind: keyof Key; color: string; faint: string }) {
  if (kind === "spent") return <View style={[styles.swatch, { backgroundColor: color }]} />;
  if (kind === "last")
    return (
      <View style={styles.swatch}>
        <HatchedBar color={color} />
      </View>
    );
  if (kind === "commit") return <View style={[styles.keyDot, { backgroundColor: faint }]} />;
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

/** Spent, Last month, Plan a day and Commitment under the chart, each only where the chart shows it. */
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

/** Each commitment leaving as a dot under its day's column, tapped for its name, amount and date (`.fc-cd`). */
function CommitDots({ days, currency }: { days: readonly Day[]; currency?: string | null }) {
  const showTip = useTip();
  const faint = useSchemed(DAY_FAINT);
  const strip = useRef<View>(null);
  const width = useRef(0);
  const dots = days.flatMap((day, at) =>
    (day.items ?? []).filter((i): i is DayItem => i.type === "out").map((item) => ({ at, day, item })),
  );
  return (
    <View
      ref={strip}
      collapsable={false}
      style={styles.commits}
      onLayout={(e) => {
        width.current = e.nativeEvent.layout.width;
      }}
      testID="day-commits"
    >
      {dots.map(({ at, day, item }, i) => {
        const left = `${((at + 0.5) / days.length) * 100}%` as const;
        const tip = `${item.what} · ${formatValue(item.amount, "rmShort", currency)} · ${dayMonth(day.date)}`;
        return (
          <Pressable
            key={`${day.date}-${i}`}
            accessibilityRole="button"
            accessibilityLabel={tip.split(" · ").join(", ")}
            hitSlop={{ top: 8, bottom: 8, left: 6, right: 6 }}
            onPress={() => {
              const slot = width.current / days.length;
              showTip(tip, strip.current, { x: at * slot, width: slot });
            }}
            style={[styles.commitDot, { left, backgroundColor: faint }]}
            testID="day-commit"
          />
        );
      })}
    </View>
  );
}

export function DayColumnsBlock({ node }: BlockProps) {
  const themed = useThemedStyles(makeThemed);
  const scope = useBound(node);
  const [stored, setPick] = useStateValue(node.pick as string | undefined);
  // A pick belongs to the app page's chart: Home's keeps to its one month (`poc.html` dayChart's `paged`).
  const pick = useGlance() ? null : stored;
  const showTip = useTip();
  // The chart's scale in the scheme: the bars in `--c-spent` (its second step), the day picked in `--b1`, which turns
  // light in dark so it still stands out from the rest.
  const { scale } = useLookInk();
  const t = useTheme();
  const cardText = useCardText();
  const faint = useSchemed(DAY_FAINT);
  const chart = useRef<View>(null);
  const label = useRef<View>(null);
  const width = useRef(0);
  const days = (resolve(String(node.days), scope) as Day[] | undefined) ?? [];
  const amount = (ref: unknown): number | null => {
    const value = valueOf(ref, scope);
    return typeof value === "number" ? value : null;
  };
  const line = amount(node.line) ?? 0;
  const plan = amount(node.plan);
  const last = node.last === true;
  const max = chartMax(
    [
      ...days.filter((d) => d.when !== "later").map((d) => d.spent),
      ...(last ? days.filter((d) => d.when === "later").map((d) => d.last ?? 0) : []),
    ],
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
  const planned = plan === null ? "" : `, planned ${formatValue(plan, "rm", scope.currency)} a day`;
  const todayShare = current ? (todayAt + 0.5) / days.length : -1;
  const shown: (keyof Key)[] = [];
  if (days.some((d) => d.when !== "later")) shown.push("spent");
  if (last && days.some((d) => d.when === "later" && d.last)) shown.push("last");
  if (plan !== null) shown.push("plan");
  if (node.commits === true) shown.push("commit");

  const onColumns = (e: GestureResponderEvent) => {
    if (width.current === 0 || days.length === 0) return;
    const slot = width.current / days.length;
    const at = Math.max(0, Math.min(days.length - 1, Math.floor(e.nativeEvent.locationX / slot)));
    showTip(columnTip(days[at], tips, scope.currency), chart.current, { x: at * slot, width: slot });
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
        onLayout={(e) => {
          width.current = e.nativeEvent.layout.width;
        }}
        accessible
        accessibilityRole="image"
        accessibilityLabel={
          first && final ? `Spending each day, ${dayMonth(first)} to ${dayMonth(final)}${planned}` : undefined
        }
      >
        <Pressable style={styles.columns} onPress={onColumns} testID={`${node.id}-columns`}>
          {days.map((day) => (
            <Column key={day.date} day={day} max={max} picked={day.date === pick} last={last} scale={scale} />
          ))}
        </Pressable>
        {plan !== null && plan > 0 ? (
          <View pointerEvents="none" style={[styles.plan, { bottom: share(plan, max) }]} testID={`${node.id}-plan`}>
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
          <View pointerEvents="box-none" style={[styles.line, { bottom: `${(line / max) * 100}%` }]}>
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
      {node.commits === true ? <CommitDots days={days} currency={scope.currency} /> : null}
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
  columns: { flex: 1, flexDirection: "row", alignItems: "flex-end", gap: COLUMN_GAP },
  column: { flex: 1, height: "100%", justifyContent: "flex-end", minWidth: 0 },
  bar: {
    minHeight: 2,
    borderTopLeftRadius: 3,
    borderTopRightRadius: 3,
    borderBottomLeftRadius: 1,
    borderBottomRightRadius: 1,
  },
  hatched: { overflow: "hidden", borderWidth: 1 },
  fill: { flex: 1 },
  later: { height: 2 },
  picked: { transformOrigin: "50% 100%" },
  // `.fc-pl`: across the chart, over the bars, 1.5 dotted in the ink grey.
  plan: { position: "absolute", left: 0, right: 0, height: 2, marginBottom: -1 },
  // `.fc-cd`: an 8 pt strip 4 under the bars, each dot 4 pt, 2 from its top, on its day's middle.
  commits: { height: 8, marginTop: 4 },
  commitDot: { position: "absolute", top: 2, width: 4, height: 4, marginLeft: -2, borderRadius: 2 },
  // `.dleg.fleg`: 8 under the axis, 14 across and 4 down between its items, 6 between a mark and its word.
  legend: { flexDirection: "row", flexWrap: "wrap", columnGap: 14, rowGap: 4, minHeight: 16, marginTop: 8 },
  legendItem: { flexDirection: "row", alignItems: "center", gap: 6 },
  legendWords: { fontFamily: FONTS.regular, fontSize: 13, lineHeight: 16 },
  swatch: { width: 9, height: 9, borderRadius: 2, overflow: "hidden" },
  keyDot: { width: 5, height: 5, borderRadius: 2.5 },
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
    later: { backgroundColor: t.ink.lineStrong },
    legendWords: { color: t.secondaryText },
    lineLabel: { backgroundColor: t.ink.surface },
    lineWords: { color: t.ink.ink2 },
    axisWords: { color: t.secondaryText },
    todayWord: { color: t.ink.ink },
  });
