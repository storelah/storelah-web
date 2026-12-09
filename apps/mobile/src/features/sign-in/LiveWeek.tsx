// Sign in's picture, live (Templates board v127 round 96, `r96Hook`, `r96Frame`, `r96Vis`, `r96Still`, `r96Drop`): the
// week's bars in 3D (weekScene.ts, three.js on an expo-gl view) in the picture's middle slot, and one calm 9.6 s loop
// that the cards and the bell sticker follow. The still drawing stands until the 3D has drawn its first frame, then fades
// out (.45 s) as the frame fades in; the loop runs on from that same composed moment. Reduce Motion: that one composed
// frame, no loop. If the context fails, the still drawing stays for good and the cards stand composed. Leaving the
// screen stops the loop, frees everything the scene made and destroys the context. three.js loads only when the GL
// view's context is created (a require on first use), so screens and tests that never get one never run it.
import { Image } from "expo-image";
import { GLView, type ExpoWebGLRenderingContext } from "expo-gl";
import { useCallback, useEffect, useState } from "react";
import { AppState, PixelRatio, StyleSheet, View, type LayoutChangeEvent } from "react-native";
import Animated, {
  Easing,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withTiming,
  type SharedValue,
} from "react-native-reanimated";

import { EXPENSES_SLUG } from "@storelah/shared/templates/expenses";

import { lookOf } from "@/ui/tokens";

import { WEEK_CALM, WEEK_FADE_MS, WEEK_LOOP, weekAt } from "./weekLoop";
import type { WeekScene } from "./weekScene";
import { WeekStill, WelcomePicture } from "./WelcomePicture";

// The 3D bell sticker, drawn once from the board's `r96Sticker` (its glossy bell, 4 pt white rim and soft shadow) at 3×.
const BELL_STICKER = require("../../../assets/images/sign-in-bell-sticker.png");

/** CSS `ease`, the board's `.r96-gl` transition. */
const FADE = { duration: WEEK_FADE_MS, easing: Easing.bezier(0.25, 0.1, 0.25, 1) };

type Live = {
  gl: ExpoWebGLRenderingContext | null;
  scene: WeekScene | null;
  /** The pending frame, 0 when the loop is not running. */
  raf: number;
  /** When the loop's 0 was (performance.now()). */
  t0: number;
  /** When the app went to the background, to resume where it was. */
  hid: number;
  gone: boolean;
  width: number;
  height: number;
};

/**
 * The bars' slot, live: the still drawing under a GL view. `clock` is set to the loop's time every frame (the cards
 * read it); `onDrawn` is called once the first frame is up.
 */
export function LiveWeek({ clock, onDrawn }: { clock: SharedValue<number>; onDrawn: () => void }) {
  const reduced = useReducedMotion();
  const [failed, setFailed] = useState(false);
  const shown = useSharedValue(0);
  const [me] = useState<Live>(() => ({
    gl: null,
    scene: null,
    raf: 0,
    t0: 0,
    hid: 0,
    gone: false,
    width: 0,
    height: 0,
  }));

  // The loop: the clock, not the frame's stamp (it can lag).
  const frame = useCallback(
    function tick() {
      const scene = me.scene;
      if (!scene) return;
      me.raf = requestAnimationFrame(tick);
      const t = Math.max(0, performance.now() - me.t0) % WEEK_LOOP;
      clock.set(t);
      scene.resize(me.width, me.height);
      scene.draw(t, weekAt(t));
    },
    [me, clock],
  );

  const onContextCreate = useCallback(
    (gl: ExpoWebGLRenderingContext) => {
      me.gl = gl;
      try {
        // three.js is bundled, but runs only from here (a require on first use, not at the screen's import; Jest has
        // no dynamic import() without --experimental-vm-modules)
        // eslint-disable-next-line @typescript-eslint/no-require-imports
        const { createWeekScene } = require("./weekScene") as typeof import("./weekScene");
        const pixelRatio = PixelRatio.get();
        me.scene = createWeekScene(gl, {
          width: me.width || gl.drawingBufferWidth / pixelRatio,
          height: me.height || gl.drawingBufferHeight / pixelRatio,
          pixelRatio,
          blue: lookOf(EXPENSES_SLUG).poster.badge.fill,
        });
        // the first frame, at the composed moment the cards already show (its shaders compile now)
        me.scene.draw(WEEK_CALM, weekAt(WEEK_CALM));
        me.t0 = performance.now() - WEEK_CALM; // after the first draw, so the loop runs on from that same moment
        shown.set(withTiming(1, FADE));
        onDrawn();
        if (!reduced && AppState.currentState !== "background") me.raf = requestAnimationFrame(frame);
      } catch {
        // no 3D here: the still drawing stays, the cards stand composed
        me.scene?.dispose();
        me.scene = null;
        me.gl = null;
        void GLView.destroyContextAsync(gl).catch(() => {});
        if (!me.gone) setFailed(true);
      }
    },
    [me, shown, onDrawn, reduced, frame],
  );

  // In the background the loop rests, and picks up where it was (`r96Vis`).
  useEffect(() => {
    const sub = AppState.addEventListener("change", (state) => {
      if (!me.scene || reduced) return;
      if (state !== "active") {
        if (me.raf) {
          cancelAnimationFrame(me.raf);
          me.raf = 0;
          me.hid = performance.now();
        }
      } else if (!me.raf) {
        me.t0 += performance.now() - (me.hid || performance.now());
        me.raf = requestAnimationFrame(frame);
      }
    });
    return () => sub.remove();
  }, [me, reduced, frame]);

  // Leaving the screen: stop, free what the scene made, destroy the context (`r96Drop`).
  useEffect(
    () => () => {
      me.gone = true;
      cancelAnimationFrame(me.raf);
      me.raf = 0;
      me.scene?.dispose();
      me.scene = null;
      if (me.gl) void GLView.destroyContextAsync(me.gl).catch(() => {});
      me.gl = null;
    },
    [me],
  );

  const onLayout = (e: LayoutChangeEvent) => {
    const { width, height } = e.nativeEvent.layout;
    me.width = width;
    me.height = height;
    // held still (Reduce Motion): draw the composed frame again at the new size
    if (me.scene && !me.raf) {
      me.scene.resize(width, height);
      me.scene.draw(WEEK_CALM, weekAt(WEEK_CALM));
    }
  };

  const still = useAnimatedStyle(() => ({ opacity: 1 - shown.get() }));
  const live = useAnimatedStyle(() => ({ opacity: shown.get() }));

  return (
    <View style={StyleSheet.absoluteFill} onLayout={onLayout} pointerEvents="none">
      <Animated.View style={[StyleSheet.absoluteFill, still]}>
        <WeekStill />
      </Animated.View>
      {failed ? null : (
        <Animated.View style={[StyleSheet.absoluteFill, live]} testID="sign-in-week-gl">
          <GLView style={StyleSheet.absoluteFill} msaaSamples={4} onContextCreate={onContextCreate} />
        </Animated.View>
      )}
    </View>
  );
}

/** Sign in's picture with the live week in its slot: the cards follow the loop; the 3D bell takes over once it draws. */
export function LiveWelcomePicture() {
  const clock = useSharedValue(WEEK_CALM);
  const [drawn, setDrawn] = useState(false);
  const onDrawn = useCallback(() => setDrawn(true), []);
  return (
    <WelcomePicture
      clock={clock}
      week={<LiveWeek clock={clock} onDrawn={onDrawn} />}
      sticker={drawn ? <Image source={BELL_STICKER} style={styles.sticker} testID="sign-in-bell-3d" /> : undefined}
    />
  );
}

const styles = StyleSheet.create({
  // the 66 square the drawn bell fills (`.r96-stk > *`)
  sticker: { width: 66, height: 66 },
});
