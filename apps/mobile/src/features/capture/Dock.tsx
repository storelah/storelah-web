// The capture dock (web CaptureDock.tsx): the orb in the middle of the floating tab bar, the "Aa" badge on its
// shoulder, the capture cards stacked above it and the text field. DockProvider owns the state machine
// (src/store/dock.ts) and runs its effects: the recording's timers and warm pings, the interruption rule, Android back,
// and query invalidation when a capture lands. Captures file into the open app (useDockTarget), else the decision model
// picks the app. Voice: the phone's capture recorder (voice.ts) unless a `recorder` is given (tests); where there is
// none (a build without the recorder's native module, as Expo Go on Android) the orb opens the text field. While
// recording the orb's light quickens and its bars follow the voice (GlassOrb), a waveform with "Tap to send" floats
// above it (Waveform), and the page steps back behind the veil (Veil.tsx, rendered by the tab layout under the bar,
// whose tabs hold still until the recording ends).
import { useQueryClient } from "@tanstack/react-query";
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, type ReactNode } from "react";
import { AppState, BackHandler, StyleSheet, View } from "react-native";
import Animated, {
  FadeIn,
  Keyframe,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withSpring,
} from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import type { CaptureQueue } from "@storelah/shared/capture/queue-core";

import { dockBottom, ORB_SIZE, TAB_BAR_HEIGHT, useBarGround } from "@/features/shell/FloatingTabBar";
import { qk } from "@/lib/api/queries/keys";
import { invalidateRecords } from "@/lib/api/queries/records";
import { useSession } from "@/lib/auth/session";
import { haptic } from "@/ui/haptics";
import { Icon } from "@/ui/Icon";
import { EASE_OUT, KEEP_UNDER_REDUCE_MOTION, QUICK_FADE_IN, QUICK_FADE_OUT, SPRING_SETTLE } from "@/ui/motion";
import { PressableScale } from "@/ui/Pressable";
import { Text } from "@/ui/Text";
import { COLORS, DARK_INK, DarkInkProvider, InkProvider, RADII, SPACE } from "@/ui/tokens";
import {
  ARMED_SCALE,
  MAX_RECORDING_MS,
  NOTE_MS,
  WARM_EVERY_MS,
  useDockStore,
  type DockEffect,
  type DockEvent,
  type DockPhase,
} from "@/store/dock";
import { useDockTargetAppId } from "@/store/dock-target";
import { useHomeFocused, useHomeRows } from "@/store/home";

import { GlassOrb } from "./GlassOrb";
import { HomeOrbFace } from "./HomeOrbFace";
import { useOrbAwake } from "./orbAwake";
import { useHeldAutoOpen } from "./held/auto-open";
import { JobCardStack } from "./JobCardStack";
import { ORB_PULSE, useVoiceMeter, type VoiceMeter } from "./meter";
import { askingForMicrophone } from "./microphone";
import { onCaptureChanged, useCaptureCards, useCaptureQueue } from "./queue";
import { StopFace } from "./StopFace";
import { TextCapture } from "./TextCapture";
import { warmCapture } from "./transport";
import { VEIL_IN_MS } from "./Veil";
import { useDockRecorder } from "./voice";
import { Waveform } from "./Waveform";

/** The voice half of the dock (T40b): opens the microphone, and stops it to send (into the outbox) or throw away. */
export type DockRecorder = {
  /** Opens the microphone. Rejects when it cannot (no permission, busy): the dock shows the message. */
  start(): Promise<void>;
  /** Closes the microphone; `send` hands the recording to the capture queue, filed into `appId`. */
  finish(send: boolean, appId: string | null): Promise<void>;
  /** The input level (0..1) every few tens of ms while recording, for the orb and the waveform; returns the off. */
  onLevel?(cb: (level: number) => void): () => void;
};

type DockApi = {
  phase: DockPhase;
  /** A recorder is available: the orb records; otherwise it opens the text field. */
  voice: boolean;
  /** No one who can capture is signed in (or the account is read-only). */
  disabled: boolean;
  queue: CaptureQueue | null;
  /** The voice level while recording, on the UI thread (meter.ts). */
  meter: VoiceMeter;
  run: (event: DockEvent) => void;
  sendText: (text: string) => void;
};

const DockContext = createContext<DockApi | null>(null);

/** The dock's state and actions, for what draws it: the orb, the overlay, and Home (which draws its states inside). */
export function useDock(): DockApi {
  const dock = useContext(DockContext);
  if (!dock) throw new Error("The capture dock needs a DockProvider above it.");
  return dock;
}

/**
 * `recorder`: left out, the phone's own (voice.ts); null, no voice (the orb types); or a stand-in (tests).
 */
export function DockProvider({ recorder: given, children }: { recorder?: DockRecorder | null; children: ReactNode }) {
  const queryClient = useQueryClient();
  const { state, me } = useSession();
  const disabled = state !== "ready";
  const queue = useCaptureQueue(disabled ? undefined : me?.user.id);
  const phase = useDockStore((s) => s.phase);
  const appId = useDockTargetAppId();
  const reduced = useReducedMotion();

  // The recorder reports a call, Siri or leaving the app; the reducer decides to send or throw away.
  const interruptedRef = useRef<() => void>(() => {});
  const platform = useDockRecorder(queue, () => interruptedRef.current());
  const recorder = given === undefined ? platform : given;
  const meter = useVoiceMeter(recorder, phase === "recording", reduced);

  // Timers, AppState and BackHandler call the current recorder and app, not the ones of their first render.
  const latest = useRef({ recorder, appId });
  useEffect(() => {
    latest.current = { recorder, appId };
  });
  // A recording files into the app that was open when it started, wherever the page has gone by the time it ends.
  const recordingFor = useRef<string | null>(null);

  const perform = useCallback((effect: DockEffect) => {
    const { recorder: rec, appId: target } = latest.current;
    if (!effect || !rec) return;
    if (effect === "start") {
      recordingFor.current = target;
      haptic.light();
      warmCapture();
      rec.start().catch((e: unknown) => {
        const message = e instanceof Error ? e.message : "it could not be opened";
        haptic.error();
        useDockStore.getState().dispatch({ type: "micFailed", message: `Microphone unavailable: ${message}` });
      });
      return;
    }
    if (effect === "send") haptic.light();
    void rec.finish(effect === "send", recordingFor.current).catch((e: unknown) => {
      const message = e instanceof Error ? e.message : "the recording was lost";
      haptic.error();
      useDockStore.getState().dispatch({ type: "micFailed", message: `Couldn't save: ${message}` });
    });
  }, []);

  const run = useCallback(
    (event: DockEvent) => {
      perform(useDockStore.getState().dispatch(event).effect);
    },
    [perform],
  );
  useEffect(() => {
    interruptedRef.current = () => run({ type: "interrupted", now: Date.now() });
  }, [run]);

  const sendText = useCallback(
    (text: string) => {
      if (!queue) return;
      void queue.submit({ kind: "text", text, ...(latest.current.appId ? { appId: latest.current.appId } : {}) });
      run({ type: "textSent" });
    },
    [queue, run],
  );

  // While recording: sent on its own after MAX_RECORDING_MS, and the connections kept warm every WARM_EVERY_MS.
  const recording = phase === "recording";
  useEffect(() => {
    if (!recording) return;
    const cap = setTimeout(() => run({ type: "timeout" }), MAX_RECORDING_MS);
    const warm = setInterval(warmCapture, WARM_EVERY_MS);
    return () => {
      clearTimeout(cap);
      clearInterval(warm);
    };
  }, [recording, run]);

  // Going to the background mid-recording ends it: no background recording. Only "background": iOS turns "inactive"
  // for the microphone permission prompt and Control Center, and Android's permission dialog, which it reports as
  // "background", is part of the take (askingForMicrophone). An audio-session interruption (a call) is the recorder's
  // to report, through the same event.
  useEffect(() => {
    const sub = AppState.addEventListener("change", (s) => {
      if (s === "background" && !askingForMicrophone()) run({ type: "interrupted", now: Date.now() });
    });
    return () => sub.remove();
  }, [run]);

  // Android back cancels a recording or closes the text field before it goes back a screen.
  useEffect(() => {
    const sub = BackHandler.addEventListener("hardwareBackPress", () => {
      const result = useDockStore.getState().dispatch({ type: "back" });
      perform(result.effect);
      return result.handled;
    });
    return () => sub.remove();
  }, [perform]);

  // Gone mid-recording (signed out, the shell unmounted): thrown away, never sent.
  useEffect(
    () => () => {
      if (useDockStore.getState().phase === "recording") perform("discard");
      useDockStore.getState().reset();
    },
    [perform],
  );

  // An accepted capture shows in Notifications; one that reached its outcome changes app data, tables and summaries too.
  useEffect(
    () =>
      onCaptureChanged(({ final }) => {
        void queryClient.invalidateQueries({ queryKey: qk.captureLogs });
        if (final) void invalidateRecords(queryClient);
      }),
    [queryClient],
  );

  const value = useMemo<DockApi>(
    () => ({ phase, voice: recorder != null, disabled, queue, meter, run, sendText }),
    [phase, recorder, disabled, queue, meter, run, sendText],
  );
  return <DockContext.Provider value={value}>{children}</DockContext.Provider>;
}

/**
 * The orb in the tab bar's middle slot, and the "Aa" badge on its shoulder. Its light holds still while a sheet or
 * screen covers the tabs (./orbAwake.ts).
 */
export function DockOrb() {
  const { phase, voice, disabled, meter, run } = useDock();
  const awake = useOrbAwake();
  const reduced = useReducedMotion();
  const recording = phase === "recording";
  // On Home the recording orb is a stop button (its listening card shows the voice), and the badge stays, dimmed.
  const home = useHomeFocused();
  // The bar's ground (FloatingTabBar): Home's face and badge on the band, the glass orb and its badge elsewhere,
  // cross-faded with the bar as Home is pushed under a page or comes back. Outside the bar, Home's focus decides.
  const ground = useBarGround();
  const dark = ground?.dark ?? false;
  const onBand = useAnimatedStyle(() => ({ opacity: ground ? ground.band.get() : home ? 1 : 0 }));
  const offBand = useAnimatedStyle(() => ({ opacity: ground ? 1 - ground.band.get() : home ? 0 : 1 }));
  const scale = useSharedValue(1);
  const level = meter.level;

  // Recording: the orb swells at once and settles back when it ends (state, ×ARMED_SCALE), and breathes a little
  // with the voice (feedback, up to ×(1 + ORB_PULSE)). Neither under Reduce Motion: the bars still follow the voice.
  useEffect(() => {
    scale.set(withSpring(recording && !reduced ? ARMED_SCALE : 1, SPRING_SETTLE));
  }, [recording, reduced, scale]);
  const armed = useAnimatedStyle(() => ({
    transform: [{ scale: scale.get() * (reduced ? 1 : 1 + level.get() * ORB_PULSE) }],
  }));

  const label = recording ? "Stop and send" : voice ? "Record" : "Capture";
  const hint = disabled
    ? "Capturing is off for this account"
    : recording
      ? "Sends what you said"
      : voice
        ? "Starts recording"
        : "Type an entry to save";

  return (
    <View style={styles.orbSlot}>
      <Animated.View style={armed}>
        <PressableScale
          onPress={() => run({ type: "tap", now: Date.now(), voice })}
          // On touch-down, so the veil, the swell and the waveform are up before the finger lifts (web onPointerDown).
          commitOnPressIn={voice}
          disabled={disabled}
          accessibilityRole="button"
          accessibilityLabel={label}
          accessibilityHint={hint}
          accessibilityState={{ selected: recording }}
          testID="tab-orb"
        >
          {home && recording ? (
            <StopFace size={ORB_SIZE} />
          ) : (
            <View>
              <Animated.View style={offBand}>
                {/* Still under Home's face: its light bands rest until a page is in front. */}
                <GlassOrb size={ORB_SIZE} live={recording} level={level} awake={awake && !home} />
              </Animated.View>
              <Animated.View style={[styles.face, onBand]} pointerEvents="none">
                <HomeOrbFace size={ORB_SIZE} />
              </Animated.View>
            </View>
          )}
        </PressableScale>
      </Animated.View>
      {(!recording || home) && !disabled ? (
        <PressableScale
          onPress={() => run({ type: "toggleTyping" })}
          disabled={recording}
          accessibilityRole="button"
          accessibilityLabel={phase === "typing" ? "Back to voice" : "Type instead"}
          testID="dock-type"
          style={[styles.badge, recording && styles.dim]}
        >
          <Animated.View
            pointerEvents="none"
            style={[styles.badgeFill, dark ? styles.badgeOnDark : styles.badgeOnPage, offBand]}
          />
          <Animated.View pointerEvents="none" style={[styles.badgeFill, styles.badgeOnBand, onBand]} />
          <Animated.View style={offBand}>
            <InkProvider dark={dark}>
              <Icon name="text" size={16} tone="ink2" strokeWidth={1.8} />
            </InkProvider>
          </Animated.View>
          <Animated.View style={[styles.badgeGlyph, onBand]}>
            <DarkInkProvider>
              <Icon name="text" size={16} tone="ink" strokeWidth={1.8} />
            </DarkInkProvider>
          </Animated.View>
        </PressableScale>
      ) : null}
    </View>
  );
}

/** What floats over the tab screens: the capture cards and the hint above the orb, and the text field. */
export function DockOverlay() {
  const { phase, queue, meter, run, sendText } = useDock();
  const reduced = useReducedMotion();
  const cards = useCaptureCards(queue);
  const note = useDockStore((s) => s.note);
  const insets = useSafeAreaInsets();
  const above = TAB_BAR_HEIGHT + dockBottom(insets.bottom) + SPACE.sm;
  // Home draws the listening state in its band, and the capture rows in its Today card while that card is there.
  const home = useHomeFocused();
  const rows = useHomeRows();

  // Hints clear themselves.
  useEffect(() => {
    if (!note) return;
    const timer = setTimeout(() => run({ type: "clearNote" }), NOTE_MS);
    return () => clearTimeout(timer);
  }, [note, run]);

  const dismiss = useCallback((key: string) => queue?.dismiss(key), [queue]);
  // A capture held because its app was unclear opens the held sheet once the dock is idle, and only for a session that
  // can settle it (useHeldAutoOpen reads the session).
  useHeldAutoOpen(cards, phase === "idle");

  return (
    <View pointerEvents="box-none" style={StyleSheet.absoluteFill} testID="dock-overlay">
      <View pointerEvents="box-none" style={[styles.above, { bottom: above }]}>
        {/* Out of the way while recording or typing (the keyboard would cover them anyway). */}
        {phase === "idle" && !rows ? <JobCardStack cards={cards} onDismiss={dismiss} /> : null}
        {phase === "recording" && !home ? (
          <Animated.View entering={reduced ? WAVE_IN_REDUCED : WAVE_IN} exiting={WAVE_OUT}>
            <Waveform meter={meter} />
          </Animated.View>
        ) : null}
        {phase === "idle" && note ? (
          <Animated.View entering={QUICK_FADE_IN} exiting={QUICK_FADE_OUT} style={styles.note}>
            <Text variant="caption" accessibilityLiveRegion="polite" accessibilityRole="alert">
              {note}
            </Text>
          </Animated.View>
        ) : null}
      </View>
      {phase === "typing" ? <TextCapture onSend={sendText} onClose={() => run({ type: "toggleTyping" })} /> : null}
    </View>
  );
}

const BADGE = 32;

// The waveform follows the veil in, so its words never sit on the unblurred page; it leaves faster than it came.
const WAVE_IN = new Keyframe({
  0: { opacity: 0, transform: [{ translateY: 12 }] },
  100: { opacity: 1, transform: [{ translateY: 0 }], easing: EASE_OUT },
})
  .duration(180)
  .delay(VEIL_IN_MS);
// Under Reduce Motion the veil still fades in (opacity is kept), and a skipped WAVE_IN would drop its delay too and land
// on the page before the veil does: so the waveform keeps the delay and the fade, and only loses the rise.
const WAVE_IN_REDUCED = FadeIn.delay(VEIL_IN_MS).duration(180).easing(EASE_OUT).reduceMotion(KEEP_UNDER_REDUCE_MOTION);
const WAVE_OUT = new Keyframe({
  0: { opacity: 1, transform: [{ translateY: 0 }] },
  100: { opacity: 0, transform: [{ translateY: 8 }], easing: EASE_OUT },
}).duration(100);

const styles = StyleSheet.create({
  orbSlot: { alignItems: "center", justifyContent: "center" },
  badge: {
    position: "absolute",
    top: -SPACE.xs,
    right: -BADGE / 2 - SPACE.xs,
    width: BADGE,
    height: BADGE,
    borderRadius: RADII.pill,
    borderCurve: "continuous",
    alignItems: "center",
    justifyContent: "center",
  },
  badgeFill: {
    position: "absolute",
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    borderRadius: RADII.pill,
    borderCurve: "continuous",
    borderWidth: StyleSheet.hairlineWidth,
  },
  badgeOnPage: { backgroundColor: COLORS.bg, borderColor: COLORS.line },
  badgeOnDark: { backgroundColor: DARK_INK.bg, borderColor: DARK_INK.line },
  badgeOnBand: { backgroundColor: DARK_INK.surface2, borderColor: DARK_INK.line },
  badgeGlyph: { position: "absolute" },
  face: { position: "absolute", top: 0, left: 0 },
  dim: { opacity: 0.4 },
  above: {
    position: "absolute",
    left: SPACE.md,
    right: SPACE.md,
    gap: SPACE.sm,
    alignItems: "stretch",
  },
  note: {
    alignSelf: "center",
    paddingHorizontal: SPACE.md,
    paddingVertical: SPACE.sm,
    borderRadius: RADII.pill,
    borderCurve: "continuous",
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: COLORS.line,
    backgroundColor: COLORS.bg,
  },
});
