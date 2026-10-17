// The capture orb's face, live (04-DESIGN-SYSTEM.md "Signature: GlassOrb"; web src/components/GlassOrb.tsx): the same
// luminous blue glass in Skia, layer for layer, drawn in the web's 100-unit box and scaled to `size`.
//
//  - a bright blue body, lighter toward the bottom left;
//  - two bands of cyan light sweeping through the glass on a 24° diagonal, each on its own clock (MOTION.orbDrift:
//    7 s and 11 s at rest, 2.2 s and 3.4 s while recording). The pace eases between the two instead of jumping, and
//    the bands stand still under Reduce Motion. At rest they step at 30 fps (`cadence`), and they stop while nobody
//    can see them: a sheet or screen over the tabs (`awake` false) or the app not active. Recording keeps every frame;
//  - the glass: light gathering at the rim, a refracted crescent inside the bottom-left rim, a soft top highlight, a
//    bright cyan rim and a faint inner one;
//  - four glowing white voice bars that stretch with `level` (0..1, the recorder's metering).
//
// Everything moves on the UI thread: the drift is a frame callback, the bars a derived path; nothing re-renders.
// Decorative: the button around it carries the label.
import {
  BlurMask,
  Canvas,
  Circle,
  Group,
  LinearGradient,
  Oval,
  Path,
  RadialGradient,
  Rect,
  Skia,
  vec,
} from "@shopify/react-native-skia";
import { useEffect, useMemo, useSyncExternalStore } from "react";
import { AppState, StyleSheet, View } from "react-native";
import {
  useDerivedValue,
  useFrameCallback,
  useReducedMotion,
  useSharedValue,
  withTiming,
  type SharedValue,
} from "react-native-reanimated";

import { EASE_IN_OUT } from "@/ui/motion";
import { MOTION, ORB } from "@/ui/tokens";

import { ORB_BARS, ORB_BAR_W, orbBar } from "./meter";

/** One sweep of a band: 100 units, the wave's period (web `glass-orb-drift`). */
const SWEEP = 100;
/** Sweep times in ms per band, at rest and while recording: the shared MOTION.orbDrift (web `.glass-orb-drift-*`). */
export const DRIFT_MS = {
  a: { idle: MOTION.orbDrift.idle.aMs, live: MOTION.orbDrift.live.aMs },
  b: { idle: MOTION.orbDrift.idle.bMs, live: MOTION.orbDrift.live.bMs },
} as const;
/** How long the bands take to speed up or slow down when recording starts or ends. */
const PACE_MS = 400;
const TILT = (24 * Math.PI) / 180;

/** A smooth periodic wave (period 100) from x = -100 to 300, filled down past the orb's bottom (web `wave`). */
export function wavePath(base: number, amp: number): string {
  let d = `M-100 ${base} C-83.3 ${base - amp} -66.7 ${base - amp} -50 ${base}`;
  for (let x = -50; x < 300; x += 50)
    d += ` S${x + 33.3} ${base + (((x + 50) / 50) % 2 ? -amp : amp)} ${x + 50} ${base}`;
  return `${d} V140 H-100 Z`;
}

const CRESCENT = "M12.1 65.7 A41 41 0 0 0 34.3 87.9";

/** At rest the bands step at 30 fps: half the redraws at 60 Hz, a quarter on ProMotion; recording keeps every frame. */
export const IDLE_FRAME_MS = 1000 / 30;
/** Frames land a little early or late: a step this close to IDLE_FRAME_MS is due. */
const FRAME_SLACK_MS = 4;

/**
 * How far the bands move this frame: `[stepMs, bankedMs]`. While the pace is above rest, all the time since the last
 * step; at rest, the banked time once a 30 fps step is due (`[0, banked + dt]` until then), so the sweep keeps its
 * period whatever the frame rate.
 */
export function cadence(banked: number, dt: number, pace: number): [number, number] {
  "worklet";
  const total = banked + dt;
  if (pace > 0 || total >= IDLE_FRAME_MS - FRAME_SLACK_MS) return [total, 0];
  return [0, total];
}

function subscribeAppState(onChange: () => void): () => void {
  const sub = AppState.addEventListener("change", onChange);
  return () => sub.remove();
}

/** Whether the app is in the foreground and taking touches (not backgrounded, not under Control Center or a prompt). */
function useAppActive(): boolean {
  return useSyncExternalStore(subscribeAppState, () => AppState.currentState === "active");
}

/** Advances a band (0..1 of a sweep) by `dt` ms at `pace` (0 rest … 1 live). */
export function advance(phase: number, dt: number, pace: number, idleMs: number, liveMs: number): number {
  "worklet";
  const rate = (1 - pace) / idleMs + pace / liveMs;
  return (phase + dt * rate) % 1;
}

export function GlassOrb({
  size,
  live,
  level,
  awake = true,
}: {
  size: number;
  live: boolean;
  level: SharedValue<number>;
  /** False while something covers the orb (a sheet or screen over the tabs): the bands stop until it is back. */
  awake?: boolean;
}) {
  const reduced = useReducedMotion();
  const active = useAppActive();
  // Drifting only when someone can see it. A take keeps its light even through a prompt over the app (the microphone
  // permission turns the app inactive): it is the recording's feedback.
  const running = !reduced && (live || (awake && active));
  const statics = useMemo(
    () => ({
      clip: Skia.RRectXY(Skia.XYWHRect(1, 1, 98, 98), 49, 49),
      waveA: Skia.Path.MakeFromSVGString(wavePath(60, 7)),
      waveB: Skia.Path.MakeFromSVGString(wavePath(70, 6)),
      crescent: Skia.Path.MakeFromSVGString(CRESCENT),
    }),
    [],
  );

  // The bands' pace: 0 at rest, 1 recording, eased so the light never lurches.
  const pace = useSharedValue(live ? 1 : 0);
  useEffect(() => {
    pace.set(withTiming(live ? 1 : 0, { duration: PACE_MS, easing: EASE_IN_OUT }));
  }, [live, pace]);

  const driftA = useSharedValue(0);
  const driftB = useSharedValue(0);
  const banked = useSharedValue(0);
  const drift = useFrameCallback((frame) => {
    const p = pace.get();
    const [dt, rest] = cadence(banked.get(), frame.timeSincePreviousFrame ?? 0, p);
    banked.set(rest);
    if (dt === 0) return;
    driftA.set(advance(driftA.get(), dt, p, DRIFT_MS.a.idle, DRIFT_MS.a.live));
    driftB.set(advance(driftB.get(), dt, p, DRIFT_MS.b.idle, DRIFT_MS.b.live));
  }, running);
  // `autostart` is read only once; Reduce Motion, the app's state and what covers the tabs change while it shows.
  useEffect(() => {
    drift.setActive(running);
  }, [drift, running]);

  // Band A sweeps left; band B runs the same keyframes in reverse (web `animation-direction: reverse`).
  const shiftA = useDerivedValue(() => [{ translateX: -SWEEP * driftA.get() }]);
  const shiftB = useDerivedValue(() => [{ translateX: -SWEEP * (1 - driftB.get()) }]);

  const bars = useDerivedValue(() => {
    const builder = Skia.PathBuilder.Make();
    const voice = level.get();
    for (let i = 0; i < ORB_BARS.length; i++) {
      const r = orbBar(i, voice);
      builder.addRRect(Skia.RRectXY(Skia.XYWHRect(r.x, r.y, r.width, r.height), ORB_BAR_W / 2, ORB_BAR_W / 2));
    }
    return builder.detach();
  });

  const r = size / 2;
  return (
    <View
      style={[styles.halo, { width: size, height: size, borderRadius: r }]}
      pointerEvents="none"
      accessible={false}
      importantForAccessibility="no-hide-descendants"
      testID="glass-orb"
    >
      <Canvas style={{ width: size, height: size }} pointerEvents="none">
        <Group transform={[{ scale: size / 100 }]}>
          <Group clip={statics.clip}>
            <Rect x={0} y={0} width={100} height={100}>
              <LinearGradient start={vec(80, 0)} end={vec(20, 100)} colors={[ORB.bodyTop, ORB.bodyBottom]} />
            </Rect>
            <Group transform={[{ rotate: TILT }]} origin={vec(50, 50)}>
              {statics.waveB ? (
                <Group transform={shiftB}>
                  <Path path={statics.waveB} opacity={0.75}>
                    <LinearGradient start={vec(300, 64)} end={vec(-100, 140)} colors={[...ORB.liquidB]} />
                  </Path>
                </Group>
              ) : null}
              {statics.waveA ? (
                <Group transform={shiftA}>
                  <Path path={statics.waveA} opacity={0.7}>
                    <LinearGradient start={vec(-100, 53)} end={vec(300, 140)} colors={[...ORB.liquidA]} />
                  </Path>
                </Group>
              ) : null}
            </Group>
            <Rect x={0} y={0} width={100} height={100}>
              <RadialGradient c={vec(50, 50)} r={50} colors={[ORB.edge, ORB.edgeGlow]} positions={[0.74, 1]} />
            </Rect>
            {statics.crescent ? (
              <Path path={statics.crescent} style="stroke" strokeWidth={2.6} strokeCap="round" color={ORB.crescent}>
                <BlurMask blur={0.7} style="normal" />
              </Path>
            ) : null}
            <Oval x={16} y={4} width={68} height={32}>
              <RadialGradient c={vec(50, 18)} r={40} colors={[ORB.shine, ORB.shineClear]} />
            </Oval>
          </Group>
          <Circle cx={50} cy={50} r={48.2} style="stroke" strokeWidth={1.8}>
            <LinearGradient
              start={vec(16.3, 1.8)}
              end={vec(83.7, 98.2)}
              colors={[...ORB.rimLight]}
              positions={[0, 0.5, 1]}
            />
          </Circle>
          <Circle cx={50} cy={50} r={46.2} style="stroke" strokeWidth={1} color={ORB.innerRim} />
          {/* The bars glow: a soft copy under the sharp one, as light through the glass. */}
          <Path path={bars} color={ORB.bar}>
            <BlurMask blur={2.2} style="normal" />
          </Path>
          <Path path={bars} color={ORB.bar} />
        </Group>
      </Canvas>
    </View>
  );
}

const styles = StyleSheet.create({
  halo: { boxShadow: ORB.halo },
});
