// A small moving picture for an empty space (`poc.html` v70 ART, the founder's of 16 Nov after an empty-state
// reference): a soft blob behind simple flat shapes, the shapes bobbing gently and sparkles twinkling. Three of them:
// `add` (two app cards and a dashed "+" card floating in: Home's Add card), `done` (a list ticking itself line by line:
// Up next's all clear) and `calendar` (an empty calendar page and a sun: a free day). Each drawn in one 120 × 90 view
// box at the width asked, every moving part a layer of its own so it turns about its own centre. Under Reduce Motion it
// stands still: no bob, twinkle or drift, the sparkles at full strength, the ticks drawn. Decoration: never read out.
// In dark mode the blob, card, lines and accent take ART_DARK (useArtInk); ART_FIXED stays: its white is only ever drawn
// on a fill (the accent's circles, the Expenses and To-do cards), as the board's `--on-brand` is white in both schemes,
// and the rest are the template palettes, the same in both.
import { useEffect, type ReactNode } from "react";
import { StyleSheet, View } from "react-native";
import Animated, {
  cancelAnimation,
  useAnimatedProps,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withDelay,
  withRepeat,
  withTiming,
  type SharedValue,
} from "react-native-reanimated";
import Svg, { Circle, G, Path, Rect } from "react-native-svg";

import { EASE_IN_OUT, EASE_OUT } from "./motion";
import { ART_FIXED, useArtInk, type ArtInk } from "./tokens";

export type ArtKind = "add" | "done" | "calendar";

const BOX = { w: 120, h: 90 };
/** The bob (2.8 s a round trip), a sparkle's twinkle (2.2 s) and the blob's drift (9 s), as `poc.html`'s keyframes. */
const BOB_MS = 1400;
const TWINKLE_MS = 1100;
const BLOB_MS = 4500;
/** A tick drawing itself (0.45 s), the three in turn. */
const DRAW_MS = 450;
const DRAW_DELAYS = [200, 550, 900];
/** The second and third sparkle start this much later. */
const SPARK_DELAYS = [0, 700, 1400];
/** A tick's path, and its length in the view box. */
const tickPath = (y: number) => `M39.3 ${y + 0.2}l1.9 1.9 3.6-3.8`;
const TICK_LENGTH = 8;

const BLOB_PATH = "M62 8c17 0 36 7 44 22s3 33-10 44-36 13-54 7S9 63 8 46 19 14 35 9c9-2 18-1 27-1z";
const sparkPath = (x: number, y: number, r: number) =>
  `M${x} ${y - r}Q${x + r * 0.2} ${y - r * 0.2} ${x + r} ${y}Q${x + r * 0.2} ${y + r * 0.2} ${x} ${y + r}` +
  `Q${x - r * 0.2} ${y + r * 0.2} ${x - r} ${y}Q${x - r * 0.2} ${y - r * 0.2} ${x} ${y - r}Z`;

type Spark = { x: number; y: number; r: number };
/** Each picture's sparkles, in the order they twinkle. */
const SPARKS: Record<ArtKind, Spark[]> = {
  add: [
    { x: 106, y: 16, r: 5 },
    { x: 13, y: 24, r: 4 },
    { x: 104, y: 80, r: 3 },
  ],
  done: [
    { x: 100, y: 14, r: 5 },
    { x: 17, y: 30, r: 4 },
    { x: 102, y: 72, r: 3 },
  ],
  calendar: [
    { x: 16, y: 26, r: 4 },
    { x: 102, y: 72, r: 3 },
  ],
};
/** The centre each picture's bobbing part turns about. */
const BOB_AT: Record<ArtKind, { x: number; y: number }> = {
  add: { x: 85, y: 52 },
  done: { x: 60, y: 45 },
  calendar: { x: 60, y: 42 },
};
const BLOB_AT = { x: 58, y: 46 };
const LIST_ROWS = [30, 45, 60];
const LIST_WIDTHS = [30, 24, 27];

/**
 * A layer's turning point, a spot in the view box, as `[x%, y%, 0]`. An array, never "x% y%": React Native reads that
 * string with whole numbers only, so "70.83…% 57.77…%" came out as three values, a red screen in a dev build and the
 * centre in a release one.
 */
const origin = (x: number, y: number): [string, string, number] => [
  `${(x / BOX.w) * 100}%`,
  `${(y / BOX.h) * 100}%`,
  0,
];

/** A loop from 0 to 1 and back, started after `delay`; still at `rest` under Reduce Motion. */
function useLoop(ms: number, still: boolean, rest: number, delay = 0): SharedValue<number> {
  const p = useSharedValue(rest);
  useEffect(() => {
    if (still) {
      p.set(rest);
      return;
    }
    p.set(0);
    p.set(withDelay(delay, withRepeat(withTiming(1, { duration: ms, easing: EASE_IN_OUT }), -1, true)));
    return () => cancelAnimation(p);
  }, [p, ms, still, rest, delay]);
  return p;
}

/** One part of the picture on a layer of its own, the picture's full size. */
function Layer({ style, children }: { style?: object; children: ReactNode }) {
  return (
    <Animated.View pointerEvents="none" style={[StyleSheet.absoluteFill, style]}>
      <Svg width="100%" height="100%" viewBox={`0 0 ${BOX.w} ${BOX.h}`}>
        {children}
      </Svg>
    </Animated.View>
  );
}

function Sparkle({ spark, delay, still, color }: { spark: Spark; delay: number; still: boolean; color: string }) {
  const p = useLoop(TWINKLE_MS, still, 1, delay);
  const style = useAnimatedStyle(() => ({
    opacity: 0.25 + 0.75 * p.get(),
    transform: [{ scale: 0.6 + 0.4 * p.get() }],
  }));
  return (
    <Layer style={[{ transformOrigin: origin(spark.x, spark.y) }, style]}>
      <Path d={sparkPath(spark.x, spark.y, spark.r)} fill={color} />
    </Layer>
  );
}

/** The calendar's sun, twinkling as the second sparkle does. */
function Sun({ still }: { still: boolean }) {
  const p = useLoop(TWINKLE_MS, still, 1, SPARK_DELAYS[1]);
  const style = useAnimatedStyle(() => ({
    opacity: 0.25 + 0.75 * p.get(),
    transform: [{ scale: 0.6 + 0.4 * p.get() }],
  }));
  return (
    <Layer style={[{ transformOrigin: origin(97, 22) }, style]}>
      <Circle cx={97} cy={22} r={7} fill={ART_FIXED.sun} />
    </Layer>
  );
}

const AnimatedPath = Animated.createAnimatedComponent(Path);

/** A tick drawing itself once, after `delay`; drawn at once under Reduce Motion. */
function DrawnTick({ y, delay, still }: { y: number; delay: number; still: boolean }) {
  const left = useSharedValue(still ? 0 : TICK_LENGTH);
  useEffect(() => {
    if (still) {
      left.set(0);
      return;
    }
    left.set(TICK_LENGTH);
    left.set(withDelay(delay, withTiming(0, { duration: DRAW_MS, easing: EASE_OUT })));
    return () => cancelAnimation(left);
  }, [left, delay, still]);
  const props = useAnimatedProps(() => ({ strokeDashoffset: left.get() }));
  return (
    <AnimatedPath
      d={tickPath(y)}
      fill="none"
      stroke={ART_FIXED.white}
      strokeWidth={1.8}
      strokeLinecap="round"
      strokeLinejoin="round"
      strokeDasharray={TICK_LENGTH}
      animatedProps={props}
    />
  );
}

/** What bobs: the dashed "+" card, the ticking list, or the calendar page. */
function BobbingPart({ kind, ink, still }: { kind: ArtKind; ink: ArtInk; still: boolean }) {
  if (kind === "add") {
    return (
      <G rotation={9} origin="85, 52">
        <Rect
          x={68}
          y={30}
          width={34}
          height={44}
          rx={8}
          fill={ink.card}
          stroke={ink.accent}
          strokeWidth={2}
          strokeDasharray="5 4"
        />
        <Path d="M85 45v14M78 52h14" stroke={ink.accent} strokeWidth={3} strokeLinecap="round" />
      </G>
    );
  }
  if (kind === "done") {
    return (
      <G>
        <Rect x={28} y={14} width={64} height={62} rx={11} fill={ink.card} stroke={ink.line} strokeWidth={1.5} />
        {LIST_ROWS.map((y, i) => (
          <G key={y}>
            <Circle cx={42} cy={y} r={5.5} fill={ink.accent} />
            <DrawnTick y={y} delay={DRAW_DELAYS[i]} still={still} />
            <Rect x={52} y={y - 2} width={LIST_WIDTHS[i]} height={4} rx={2} fill={ink.line} />
          </G>
        ))}
      </G>
    );
  }
  return (
    <G>
      <Rect x={32} y={18} width={56} height={54} rx={9} fill={ink.card} stroke={ink.line} strokeWidth={1.5} />
      <Path d="M32 27a9 9 0 0 1 9-9h38a9 9 0 0 1 9 9v5H32z" fill={ART_FIXED.calendarTop} />
      <Rect x={45} y={12} width={4} height={10} rx={2} fill={ink.line} />
      <Rect x={71} y={12} width={4} height={10} rx={2} fill={ink.line} />
      {[0, 1, 2].map((r) =>
        [0, 1, 2, 3].map((c) => <Circle key={`${r}-${c}`} cx={44 + c * 11} cy={44 + r * 9} r={2.2} fill={ink.line} />),
      )}
    </G>
  );
}

/** The two app cards behind the "+" card (the add picture's still part). */
function TwoApps() {
  return (
    <>
      <G rotation={-12} origin="37, 52">
        <Rect x={20} y={30} width={34} height={44} rx={8} fill={ART_FIXED.expenses} />
        <Circle cx={46} cy={38} r={4} fill={ART_FIXED.expensesDot} />
        <Rect x={26} y={58} width={16} height={4} rx={2} fill={ART_FIXED.white} opacity={0.7} />
      </G>
      <G rotation={-2} origin="57, 44">
        <Rect x={40} y={22} width={34} height={44} rx={8} fill={ART_FIXED.todo} />
        <Circle cx={50} cy={35} r={4} fill="none" stroke={ART_FIXED.white} strokeWidth={1.8} />
        <Rect x={46} y={47} width={20} height={4} rx={2} fill={ART_FIXED.white} opacity={0.75} />
        <Rect x={46} y={55} width={13} height={4} rx={2} fill={ART_FIXED.white} opacity={0.5} />
      </G>
    </>
  );
}

export function EmptyArt({ kind, width, testID }: { kind: ArtKind; width: number; testID?: string }) {
  const ink = useArtInk();
  const still = useReducedMotion();
  const blob = useLoop(BLOB_MS, still, 0);
  const bob = useLoop(BOB_MS, still, 0);
  const blobStyle = useAnimatedStyle(() => ({
    transform: [{ rotate: `${6 * blob.get()}deg` }, { scale: 1 + 0.04 * blob.get() }],
  }));
  const bobStyle = useAnimatedStyle(() => ({
    transform: [{ translateY: (-5 * bob.get() * width) / BOX.w }, { rotate: `${2 * bob.get()}deg` }],
  }));
  const at = BOB_AT[kind];
  return (
    <View
      pointerEvents="none"
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={{ width, height: (width * BOX.h) / BOX.w }}
      testID={testID ?? `empty-art-${kind}`}
    >
      <Layer style={[{ transformOrigin: origin(BLOB_AT.x, BLOB_AT.y) }, blobStyle]}>
        <Path d={BLOB_PATH} fill={ink.blob} />
      </Layer>
      {kind === "add" ? (
        <Layer>
          <TwoApps />
        </Layer>
      ) : null}
      <Layer style={[{ transformOrigin: origin(at.x, at.y) }, bobStyle]}>
        <BobbingPart kind={kind} ink={ink} still={still} />
      </Layer>
      {kind === "calendar" ? <Sun still={still} /> : null}
      {SPARKS[kind].map((s, i) => (
        <Sparkle
          key={`${s.x}-${s.y}`}
          spark={s}
          delay={SPARK_DELAYS[kind === "calendar" ? i * 2 : i]}
          still={still}
          color={ink.accent}
        />
      ))}
    </View>
  );
}
