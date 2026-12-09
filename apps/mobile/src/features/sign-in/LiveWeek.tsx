// Sign in's picture, live (Templates board v127 round 96, `r96Hook`, `r96Frame`, `r96Vis`, `r96Still`, `r96Drop`): the
// week's bars in 3D (weekScene.ts, three.js on an expo-gl view) in the picture's middle slot, and one calm 9.6 s loop
// that the cards and the bell sticker follow. The still drawing stands until the 3D has drawn its first frame, then fades
// out (.45 s) as the frame fades in; the loop runs on from that same composed moment. Reduce Motion: that one composed
// frame, no loop. If the context fails, or its first frame read back shows nothing drawn, the still drawing stays for
// good and the cards stand composed, and so it does where the renderer draws on the CPU (the iOS simulator's, an
// emulator's): there the scene's set-up takes seconds, all of them on the JS thread, so Sign in's buttons would wait
// that long to show one still frame. expo-gl queues frames for its GL thread and never waits for them, so a frame that
// costs more than the display's beat would pile up behind the next ones and none would show (the simulator's software
// renderer takes over a second a frame). So what a frame costs is measured, once, before the still gives way: over
// SLOW_FRAME_MS the composed frame holds, as under Reduce Motion; else the loop draws no oftener than that cost allows
// (frames that later get slower than measured, a hot phone say, can still queue). The loop itself never waits on the GL
// thread: iOS stops expo-gl's GL work while the app is inactive (Sign in with Google's alert, Control Center) before JS
// hears of it, and a wait then would hold the JS thread until the app is back. Leaving the screen stops the loop, frees
// everything the scene made and destroys the context. three.js loads only when the GL view's context is created (a
// require on first use), so screens and tests that never get one never run it.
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

/**
 * A renderer that draws on the CPU, by the name the context gives (GL_RENDERER): Apple's on the iOS simulator ("Apple
 * Software Renderer"), Google's SwiftShader on an emulator without the host's GPU, Mesa's llvmpipe.
 */
const SOFTWARE_GL = /software|swiftshader|llvmpipe/i;

/** In a dev build, a set-up longer than this is logged: the JS thread, and Sign in's buttons, waited that long. */
const SLOW_SET_UP_MS = 100;

/** A frame that takes longer than two beats of a 60 Hz display cannot carry the loop: the composed frame holds instead. */
export const SLOW_FRAME_MS = 33;

/** The loop leaves this much more than a frame's measured cost between two frames, so they don't queue up. */
const PACE = 1.25;

/**
 * A tick may come this early, in ms, and still draw: the screen's beat jitters, and a frame skipped for a hair would
 * halve the rate unevenly. Never below the measured cost itself.
 */
const TICK_SLACK_MS = 2;

/** What one frame really costs here, in ms: draw it, then wait until the GL thread has finished it. */
function frameCost(gl: ExpoWebGLRenderingContext, draw: () => void): number {
  const from = performance.now();
  draw();
  gl.finish(); // queued after the frame: done once its pixels are
  gl.flushEXP(); // waits until the GL thread has run everything queued so far
  return performance.now() - from;
}

type Live = {
  gl: ExpoWebGLRenderingContext | null;
  scene: WeekScene | null;
  /** The pending frame, 0 when the loop is not running. */
  raf: number;
  /** When the loop's 0 was (performance.now()). */
  t0: number;
  /** When the app went to the background, to resume where it was. */
  hid: number;
  /** The composed frame holds, no loop (Reduce Motion, or frames too slow here). */
  held: boolean;
  /** The least time between two of the loop's frames, in ms (what one costs here, and some to spare). */
  pace: number;
  /** When the loop last drew (performance.now()). */
  drew: number;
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
    held: false,
    pace: 0,
    drew: 0,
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
      const now = performance.now();
      const t = Math.max(0, now - me.t0) % WEEK_LOOP;
      clock.set(t);
      // no oftener than a frame costs here, so frames don't queue up on the GL thread (and nothing here waits for it)
      if (now - me.drew < me.pace) return;
      me.drew = now;
      scene.resize(me.width, me.height);
      scene.draw(t, weekAt(t));
    },
    [me, clock],
  );

  const onContextCreate = useCallback(
    (gl: ExpoWebGLRenderingContext) => {
      me.gl = gl;
      const began = performance.now();
      try {
        // the scene sets up on the JS thread (shaders, the read-backs, a measured frame): on a renderer that draws on
        // the CPU that is seconds of Sign in not answering a tap, for one still frame, so the still drawing stays
        const renderer = String(gl.getParameter(gl.RENDERER));
        if (SOFTWARE_GL.test(renderer)) {
          if (__DEV__) console.info(`Sign in's 3D week: ${renderer} draws on the CPU here, so the still drawing stays`);
          throw new Error("a software renderer");
        }
        // three.js is bundled, but runs only from here (a require on first use, not at the screen's import; Jest has
        // no dynamic import() without --experimental-vm-modules)
        // eslint-disable-next-line @typescript-eslint/no-require-imports
        const { createWeekScene } = require("./weekScene") as typeof import("./weekScene");
        const pixelRatio = PixelRatio.get();
        const scene = createWeekScene(gl, {
          width: me.width || gl.drawingBufferWidth / pixelRatio,
          height: me.height || gl.drawingBufferHeight / pixelRatio,
          pixelRatio,
          blue: lookOf(EXPENSES_SLUG).poster.badge.fill,
        });
        me.scene = scene;
        const calm = weekAt(WEEK_CALM);
        // the still gives way only to a 3D that really draws: the composed moment, read back once
        if (!scene.drawsVisibly(WEEK_CALM, calm)) throw new Error("Sign in's 3D week drew nothing");
        // the first frame, at the composed moment the cards already show (its shaders compile now), finished before
        // the still gives way to it and before a frame is measured
        scene.draw(WEEK_CALM, calm);
        gl.finish();
        gl.flushEXP();
        // the loop only where a frame keeps up: measured once, again only if that one was near the line (a one-off),
        // so a slow renderer pays for one measured frame, not two
        let cost = 0;
        if (!reduced) {
          const draw = () => scene.draw(WEEK_CALM, calm);
          cost = frameCost(gl, draw);
          if (cost > SLOW_FRAME_MS && cost < 2 * SLOW_FRAME_MS) cost = Math.min(cost, frameCost(gl, draw));
        }
        const held = reduced || cost > SLOW_FRAME_MS;
        if (__DEV__ && cost > SLOW_FRAME_MS) {
          console.info(`Sign in's 3D week: a frame takes ${Math.round(cost)} ms here, so it holds still`);
        }
        const setUp = performance.now() - began;
        if (__DEV__ && setUp > SLOW_SET_UP_MS) {
          console.info(`Sign in's 3D week: set up in ${Math.round(setUp)} ms, Sign in's buttons waiting meanwhile`);
        }
        me.held = held;
        me.pace = Math.max(cost, cost * PACE - TICK_SLACK_MS);
        me.t0 = performance.now() - WEEK_CALM; // after the first draws, so the loop runs on from that same moment
        shown.set(withTiming(1, FADE));
        onDrawn();
        if (!held && AppState.currentState !== "background") me.raf = requestAnimationFrame(frame);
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
      if (!me.scene || me.held) return;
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
  }, [me, frame]);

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
    // held still (Reduce Motion, or slow frames): draw the composed frame again at the new size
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
