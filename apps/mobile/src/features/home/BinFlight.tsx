// The drawing of Home's save moment (bin.ts has the steps): a layer over the band (BinLayer) where the saved row's paper
// crumples into a ball and flies into its app's name, the hand-off a row makes once it is saved (useBinHandOff), and
// what the app's name in the header does when the ball lands (NameShine): blue with a light passing through it, then its own
// colour again. Transform, opacity and colour only, on the UI thread; React renders once per step, never per frame.
// The layer sits over the band and takes no touches; a recording starting (or Home going away) ends the run.
import { Canvas, Glyphs, LinearGradient } from "@shopify/react-native-skia";
import { useCallback, useEffect, useRef, type RefObject } from "react";
import { StyleSheet, View } from "react-native";
import Animated, {
  Easing,
  cancelAnimation,
  interpolate,
  interpolateColor,
  useAnimatedStyle,
  useSharedValue,
  withDelay,
  withSequence,
  withTiming,
} from "react-native-reanimated";
import { scheduleOnRN } from "react-native-worklets";
import { create } from "zustand";

import { useDisplayPrefs } from "@/ui/display-prefs";
import { haptic } from "@/ui/haptics";
import type { WindowRect } from "@/ui/Menu";
import { EASE_IN_OUT, EASE_OUT, KEEP_UNDER_REDUCE_MOTION } from "@/ui/motion";
import { TEXT_SCALE_CAP } from "@/ui/Text";
import { COLORS, HOME, HOME_TEXT, RADII, SPACE, TEXT } from "@/ui/tokens";

import {
  BALL_LAND_SCALE,
  BALL_SIZE,
  BIN_FADE_MS,
  BIN_FLY_MS,
  BIN_IDLE,
  CRUMPLE_MS,
  GLOW_MS,
  SHINE_MS,
  TOSS_MS,
  binPath,
  binReducer,
  litName,
  type BinEvent,
  type BinState,
} from "./bin";
import { SWEEP_STOPS, useSweep, useWordGlyphs } from "./shiny";

type BinStore = { state: BinState; send: (event: BinEvent) => void };

/** The run under way. Read by the layer and by the one name it lights; nothing else subscribes. */
export const useBin = create<BinStore>()((set, get) => ({
  state: BIN_IDLE,
  send: (event) => set({ state: binReducer(get().state, event) }),
}));

const send = (event: BinEvent) => useBin.getState().send(event);

/** The longest a measurement is waited for: past it the view counts as not on screen, so a row is never kept. */
const MEASURE_WAIT_MS = 120;

/** Measures a view in window coordinates; null when it is not laid out (or gone), or gives no answer in time. */
function measure(view: View | null): Promise<WindowRect | null> {
  return new Promise((resolve) => {
    if (!view) return resolve(null);
    const timer = setTimeout(() => resolve(null), MEASURE_WAIT_MS);
    view.measureInWindow((x, y, width, height) => {
      clearTimeout(timer);
      resolve(width > 0 && height > 0 ? { x, y, width, height } : null);
    });
  });
}

/** The layer the paper is drawn in, and each app name it can land in (by slug); the latest registration wins. */
let layer: View | null = null;
const names = new Map<string, View>();

const relative = (rect: WindowRect, to: WindowRect): WindowRect => ({ ...rect, x: rect.x - to.x, y: rect.y - to.y });

/**
 * A saved row's hand-off: `bin` starts the save moment from where the row sits now (its words on the paper, into
 * `slug`'s name), then resolves; the row may go as soon as it has. Nothing starts when the layer or the row is not on
 * screen, and the row just goes.
 */
export function useBinHandOff(): { ref: RefObject<View | null>; bin: (run: BinRun) => Promise<void> } {
  const ref = useRef<View>(null);
  const bin = useCallback(async ({ key, slug, title, reduced }: BinRun) => {
    const [row, host] = await Promise.all([measure(ref.current), measure(layer)]);
    if (!row || !host) return;
    send({ type: "start", run: { key, slug, title, reduced, from: relative(row, host) } });
  }, []);
  return { ref, bin };
}

type BinRun = { key: string; slug: string | null; title: string; reduced: boolean };

/** The paper's fill as a row (the band's raised grey, as it lifts off the blue) and as a ball (paper white), and its creases. */
const ROW_FILL = HOME.raised;
const BALL_FILL = COLORS.surface2;
const CREASE = COLORS.lineStrong;

/** Over the band: the paper of the run under way. `stopped` (a recording started) ends the run. */
export function BinLayer({ stopped }: { stopped: boolean }) {
  const host = useRef<View>(null);
  useEffect(() => {
    const mine = host.current;
    layer = mine;
    return () => {
      if (layer === mine) layer = null;
      send({ type: "cancel" });
    };
  }, []);
  useEffect(() => {
    if (stopped) send({ type: "cancel" });
  }, [stopped]);
  const state = useBin((s) => s.state);
  return (
    <View ref={host} collapsable={false} pointerEvents="none" style={StyleSheet.absoluteFill} testID="home-bin-layer">
      {hasPaper(state) ? <Paper key={state.key} state={state} /> : null}
    </View>
  );
}

type Run = Exclude<BinState, { phase: "idle" }>;

/** The steps the paper is on screen for (the name's light comes after it has gone). */
const hasPaper = (state: BinState): state is Run =>
  state.phase === "crumple" || state.phase === "fly" || state.phase === "toss" || state.phase === "fade";

/** Measures the name the ball is going into and aims it (the header's name, once the crumple is done). */
async function aim(key: string, slug: string | null) {
  const target = slug ? (names.get(slug) ?? null) : null;
  const [to, host] = await Promise.all([measure(target), measure(layer)]);
  send({
    type: "crumpled",
    key,
    to: to && host ? relative(to, host) : null,
    bounds: host ?? { width: 0, height: 0 },
  });
}

function landed(key: string) {
  haptic.light();
  send({ type: "done", key });
}

const finish = (key: string) => send({ type: "done", key });

/** The row's paper: it squashes into a ball (crumple), flies (fly), drops away (toss), or only fades (fade). */
function Paper({ state }: { state: Run }) {
  const { key, slug, from, phase, dx, dy } = state;
  /** 0..1 through the crumple; the flight; the fade (or the toss). */
  const crumple = useSharedValue(0);
  const flight = useSharedValue(0);
  const gone = useSharedValue(0);

  useEffect(() => {
    if (phase === "crumple") {
      crumple.set(
        withTiming(1, { duration: CRUMPLE_MS, easing: EASE_IN_OUT }, (finished) => {
          "worklet";
          if (finished) scheduleOnRN(aim, key, slug);
        }),
      );
    } else if (phase === "fly") {
      crumple.set(1);
      flight.set(
        withTiming(1, { duration: BIN_FLY_MS, easing: Easing.linear }, (finished) => {
          "worklet";
          if (finished) scheduleOnRN(landed, key);
        }),
      );
    } else if (phase === "toss" || phase === "fade") {
      const fade = phase === "fade";
      gone.set(
        withTiming(
          1,
          {
            duration: fade ? BIN_FADE_MS : TOSS_MS,
            easing: EASE_OUT,
            reduceMotion: fade ? KEEP_UNDER_REDUCE_MOTION : undefined,
          },
          (finished) => {
            "worklet";
            if (finished) scheduleOnRN(finish, key);
          },
        ),
      );
    }
  }, [phase, key, slug, crumple, flight, gone]);
  useEffect(
    () => () => {
      cancelAnimation(crumple);
      cancelAnimation(flight);
      cancelAnimation(gone);
    },
    [crumple, flight, gone],
  );

  const reducedFade = phase === "fade";
  // The row's paper: squashed toward the ball's size, turning a little, its words going first, then the whole sheet.
  const sheet = useAnimatedStyle(() => {
    const c = crumple.get();
    return {
      opacity: reducedFade ? 1 - gone.get() : interpolate(c, [0, 0.55, 0.9], [1, 1, 0], "clamp"),
      backgroundColor: interpolateColor(c, [0, 1], [ROW_FILL, BALL_FILL]),
      transform: [
        { scaleX: 1 - c * (1 - BALL_SIZE / from.width) },
        { scaleY: 1 - c * (1 - BALL_SIZE / from.height) },
        { rotate: `${-14 * c}deg` },
      ],
    };
  });
  const words = useAnimatedStyle(() => ({ opacity: interpolate(crumple.get(), [0, 0.35], [1, 0], "clamp") }));
  // The ball: comes out of the folding sheet, spins as it goes, smaller as it lands, gone in its last moment.
  const ball = useAnimatedStyle(() => {
    const c = crumple.get();
    const f = flight.get();
    const { x, y } = binPath(f, dx, dy);
    const drop = gone.get();
    return {
      opacity: interpolate(c, [0.45, 0.8], [0, 1], "clamp") * interpolate(f, [0.85, 1], [1, 0], "clamp") * (1 - drop),
      transform: [
        { translateX: x },
        { translateY: y + drop * 40 },
        { rotate: `${c * 160 + f * 420}deg` },
        { scale: interpolate(c, [0.45, 1], [1.5, 1], "clamp") * (1 - f * (1 - BALL_LAND_SCALE)) },
      ],
    };
  });

  return (
    <>
      <Animated.View
        style={[styles.sheet, { left: from.x, top: from.y, width: from.width, height: from.height }, sheet]}
        testID="home-bin-paper"
      >
        <Animated.Text numberOfLines={1} style={[styles.words, words]}>
          {state.title}
        </Animated.Text>
      </Animated.View>
      {reducedFade ? null : (
        <Animated.View
          style={[
            styles.ball,
            { left: from.x + from.width / 2 - BALL_SIZE / 2, top: from.y + from.height / 2 - BALL_SIZE / 2 },
            ball,
          ]}
          testID="home-bin-ball"
        >
          <View style={[styles.crease, styles.creaseA]} />
          <View style={[styles.crease, styles.creaseB]} />
          <View style={[styles.crease, styles.creaseC]} />
        </Animated.View>
      )}
    </>
  );
}

/** The blue the name takes as the ball lands, and how long it holds before settling back. */
const LIGHT_IN_MS = 160;
const LIGHT_OUT_MS = 420;

/**
 * Over the app's name in Home's header (TopSheet): registers the name as somewhere a ball can land, and when one lands
 * in it, lays the name in blue over itself with a light passing through it (Shiny Text), or under Reduce Motion a soft
 * blue glow with no light, then fades away to the name's own colour underneath.
 */
export function useBinName(slug: string, view: RefObject<View | null>) {
  useEffect(() => {
    const mine = view.current;
    if (!mine) return;
    names.set(slug, mine);
    return () => {
      if (names.get(slug) === mine) names.delete(slug);
    };
  }, [slug, view]);
}

export function NameShine({ slug, name }: { slug: string; name: string }) {
  const lit = useBin((s) => {
    const on = litName(s.state);
    return on && on.slug === slug && s.state.phase !== "idle" ? `${on.kind}:${s.state.key}` : null;
  });
  const kind = lit ? (lit.startsWith("shine") ? "shine" : "glow") : null;
  const key = lit ? lit.slice(lit.indexOf(":") + 1) : null;
  const blue = useSharedValue(0);
  const sweep = useSharedValue(0);
  useEffect(() => {
    if (!kind || !key) return;
    const total = kind === "shine" ? SHINE_MS : GLOW_MS;
    const timing = { easing: EASE_OUT, reduceMotion: KEEP_UNDER_REDUCE_MOTION };
    sweep.set(0);
    if (kind === "shine") sweep.set(withTiming(1, { duration: SHINE_MS, easing: EASE_IN_OUT }));
    blue.set(
      withSequence(
        withTiming(1, { ...timing, duration: LIGHT_IN_MS }),
        withDelay(
          total - LIGHT_IN_MS - LIGHT_OUT_MS,
          withTiming(0, { ...timing, duration: LIGHT_OUT_MS }, (finished) => {
            "worklet";
            if (finished) scheduleOnRN(finish, key);
          }),
        ),
      ),
    );
    return () => {
      cancelAnimation(blue);
      cancelAnimation(sweep);
      blue.set(0);
    };
  }, [kind, key, blue, sweep]);

  const shown = useAnimatedStyle(() => ({ opacity: blue.get() }));
  if (!kind) return null;
  return (
    <Animated.View pointerEvents="none" style={[StyleSheet.absoluteFill, shown]} testID={`home-app-lit-${slug}`}>
      <Animated.Text
        allowFontScaling
        maxFontSizeMultiplier={TEXT_SCALE_CAP}
        numberOfLines={1}
        style={[styles.name, kind === "glow" ? styles.glow : null]}
      >
        {name}
      </Animated.Text>
      {kind === "shine" ? <Sweep name={name} t={sweep} /> : null}
    </Animated.View>
  );
}

/** The light passing through the blue name, clipped to its glyphs (Skia); not drawn under Bold Text or before the face. */
function Sweep({ name, t }: { name: string; t: Parameters<typeof useSweep>[0] }) {
  const { boldText } = useDisplayPrefs();
  const word = useWordGlyphs(name);
  const { start, end } = useSweep(t, word?.width ?? 0, word?.height ?? 0);
  if (!word || boldText) return null;
  return (
    <Canvas style={[styles.sweep, { width: word.width, height: word.height }]} pointerEvents="none">
      <Glyphs glyphs={word.glyphs} font={word.font}>
        <LinearGradient
          start={start}
          end={end}
          colors={[CLEAR, CLEAR, HOME.shinyLight, CLEAR, CLEAR]}
          positions={SWEEP_STOPS}
        />
      </Glyphs>
    </Canvas>
  );
}

const CLEAR = "transparent";

const styles = StyleSheet.create({
  sheet: {
    position: "absolute",
    justifyContent: "center",
    paddingHorizontal: SPACE.md,
    borderRadius: RADII.md,
    borderCurve: "continuous",
  },
  words: { fontFamily: TEXT.label.fontFamily, fontSize: TEXT.label.fontSize, color: HOME.shinyLight },
  ball: {
    position: "absolute",
    width: BALL_SIZE,
    height: BALL_SIZE,
    borderRadius: BALL_SIZE / 2,
    backgroundColor: BALL_FILL,
    overflow: "hidden",
  },
  // A crumpled ball's folds: three short lines across it at odd angles.
  crease: { position: "absolute", height: 1.5, borderRadius: 1, backgroundColor: CREASE },
  creaseA: { left: 4, top: 9, width: 18, transform: [{ rotate: "28deg" }] },
  creaseB: { left: 8, top: 16, width: 16, transform: [{ rotate: "-36deg" }] },
  creaseC: { left: 3, top: 20, width: 12, transform: [{ rotate: "12deg" }] },
  // The app's name in Home's header (TopSheet) in the lit blue; under Reduce Motion with a soft glow round it.
  name: { ...HOME_TEXT.name, color: HOME.active },
  glow: { textShadowColor: HOME.active, textShadowRadius: 12, textShadowOffset: { width: 0, height: 0 } },
  sweep: { position: "absolute", left: 0, top: 0 },
});
