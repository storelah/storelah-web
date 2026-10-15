// Progress pieces shared by the number components (goal, leaderboard), as on the web (renderer/meters.tsx): a track
// and a ring toward a target, with a tone (a limit gone over turns red) and an optional pace marker (where the figure
// should be by today). Both grow in once, 900 ms ease-out (the web's `.track-grow` / `.ring-grow`); under Reduce
// Motion they are drawn at their value at once. The track grows by translating its fill (transform only).
import { useEffect, useState } from "react";
import { StyleSheet, View, type LayoutChangeEvent } from "react-native";
import Animated, {
  useAnimatedProps,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withTiming,
} from "react-native-reanimated";
import Svg, { Circle, Line } from "react-native-svg";

import { EASE_GROW, GROW_MS } from "@/ui/motion";
import { GROOVE_SHADOW, KNOB_SHADOW, useAppTheme, useInk, type Ink, type ThemeTokens } from "@/ui/tokens";

/** Fill colour by tone: data by default, the status colours when a goal is behind or over. */
export type MeterTone = "data" | "ok" | "warn" | "bad";

export const clamp01 = (n: number) => Math.min(Math.max(Number.isFinite(n) ? n : 0, 0), 1);

const toneFill = (tone: MeterTone, theme: ThemeTokens, ink: Ink) => (tone === "data" ? theme.data : ink[tone]);

/** 0 → `to` once on mount and to every new value after, unless motion is reduced. */
function useGrow(to: number) {
  const reduced = useReducedMotion();
  const progress = useSharedValue(reduced ? to : 0);
  useEffect(() => {
    progress.set(reduced ? to : withTiming(to, { duration: GROW_MS, easing: EASE_GROW }));
  }, [to, reduced, progress]);
  return progress;
}

const NOTCHES = [0.25, 0.5, 0.75];

/**
 * A track toward a target, with a knob where it has got to: a recessed groove, a fill that grows in from the left,
 * faint notches at each quarter still ahead, and a round knob. `marker` (0..1) draws a thin upright tick across the
 * groove: the pace a goal should be at by today.
 */
export function Track({
  ratio,
  tone = "data",
  size = "md",
  notches = true,
  marker,
}: {
  ratio: number;
  tone?: MeterTone;
  size?: "sm" | "md";
  notches?: boolean;
  marker?: number;
}) {
  const theme = useAppTheme();
  const ink = useInk();
  const r = clamp01(ratio);
  const [width, setWidth] = useState(0);
  const progress = useGrow(r);
  const groove = size === "md" ? 12 : 10;
  const knob = size === "md" ? 20 : 16;
  const color = toneFill(tone, theme, ink);

  const fillStyle = useAnimatedStyle(() => ({ transform: [{ translateX: (progress.get() - 1) * width }] }));
  const knobStyle = useAnimatedStyle(() => ({ transform: [{ translateX: progress.get() * width - knob / 2 }] }));
  const onLayout = (e: LayoutChangeEvent) => setWidth(e.nativeEvent.layout.width);

  return (
    // Padding on both sides gives the knob room at 0% and 100% without leaving the card.
    <View
      style={[styles.trackPad, { paddingHorizontal: knob / 2, height: knob }]}
      importantForAccessibility="no-hide-descendants"
    >
      <View onLayout={onLayout} style={[styles.groove, { height: groove, backgroundColor: ink.surface2 }]}>
        {notches
          ? NOTCHES.filter((n) => n > r + 0.03).map((n) => (
              <View key={n} style={[styles.notch, { left: `${n * 100}%`, backgroundColor: ink.ink3 }]} />
            ))
          : null}
        <Animated.View style={[StyleSheet.absoluteFill, { backgroundColor: color }, fillStyle]} />
      </View>
      {r > 0 && width > 0 ? (
        <Animated.View
          style={[
            styles.knob,
            { width: knob, height: knob, borderRadius: knob / 2, borderWidth: size === "md" ? 3 : 2.5 },
            { borderColor: color, backgroundColor: theme.dataInk, left: knob / 2, top: 0 },
            knobStyle,
          ]}
        />
      ) : null}
      {marker != null && width > 0 ? (
        <View style={[styles.marker, { left: knob / 2 + clamp01(marker) * width - 1, backgroundColor: ink.ink2 }]} />
      ) : null}
    </View>
  );
}

const AnimatedCircle = Animated.createAnimatedComponent(Circle);
const RADIUS = 25;
const CIRCUMFERENCE = 2 * Math.PI * RADIUS;

/** A ring toward a target. `marker` (0..1): a short tick across the ring at the pace for today. */
export function Ring({
  ratio,
  tone = "data",
  marker,
  size = 64,
}: {
  ratio: number;
  tone?: MeterTone;
  marker?: number;
  size?: number;
}) {
  const theme = useAppTheme();
  const ink = useInk();
  const progress = useGrow(clamp01(ratio));
  const props = useAnimatedProps(() => ({ strokeDashoffset: CIRCUMFERENCE * (1 - progress.get()) }));
  const m = marker != null ? clamp01(marker) * 2 * Math.PI : null;
  return (
    <View
      style={{ width: size, height: size, transform: [{ rotate: "-90deg" }] }}
      importantForAccessibility="no-hide-descendants"
    >
      <Svg width={size} height={size} viewBox="0 0 64 64">
        <Circle cx={32} cy={32} r={RADIUS} fill="none" strokeWidth={8} stroke={ink.surface2} />
        <AnimatedCircle
          cx={32}
          cy={32}
          r={RADIUS}
          fill="none"
          strokeWidth={8}
          strokeLinecap="round"
          stroke={toneFill(tone, theme, ink)}
          strokeDasharray={`${CIRCUMFERENCE} ${CIRCUMFERENCE}`}
          animatedProps={props}
        />
        {m != null ? (
          <Line
            x1={32 + 19 * Math.cos(m)}
            y1={32 + 19 * Math.sin(m)}
            x2={32 + 31 * Math.cos(m)}
            y2={32 + 31 * Math.sin(m)}
            strokeWidth={2}
            strokeLinecap="round"
            stroke={ink.ink2}
          />
        ) : null}
      </Svg>
    </View>
  );
}

const styles = StyleSheet.create({
  trackPad: { justifyContent: "center" },
  groove: { borderRadius: 999, overflow: "hidden", boxShadow: GROOVE_SHADOW },
  notch: {
    position: "absolute",
    top: "50%",
    width: 4,
    height: 4,
    marginTop: -2,
    marginLeft: -2,
    borderRadius: 2,
    opacity: 0.3,
  },
  knob: { position: "absolute", boxShadow: KNOB_SHADOW },
  marker: { position: "absolute", top: -2, bottom: -2, width: 2, borderRadius: 1 },
});
