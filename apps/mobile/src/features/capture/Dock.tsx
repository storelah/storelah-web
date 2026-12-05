// The capture dock (web CaptureDock.tsx; `poc.html` v70 "The mic, as the app has it"): the mic in the middle of the
// floating tab bar, the capture cards stacked above it, the held mic's drawer and the text field. DockProvider owns the
// state machine (src/store/dock.ts) and runs its effects: the recording's timers and warm pings, the interruption rule,
// Android back, and query invalidation when a capture lands. Captures file into the open app (useDockTarget), else the
// decision model picks the app. Voice: the phone's capture recorder (voice.ts) unless a `recorder` is given (tests);
// where there is none (a build without the recorder's native module, as Expo Go on Android) the mic opens the text field.
//
// The mic records where it is touched, never moving first. The microphone opens as the finger lands; lifted, it was a
// tap: on Home's app pages the band turns into the listening card (Listening.tsx), anywhere else the page steps back
// behind the veil (Veil.tsx, rendered by the tab layout under the bar, whose tabs hold still until the recording ends)
// and the words, the waveform and "Tap to send" float above the mic (Waveform). Tap again to send; recording, the mic is
// a stop square, breathing. Held MIC_HOLD_MS (UIKit's long press), a drawer rises out of the mic over a dimmed page
// (ListenDrawer.tsx) and letting go sends. The press stays with the mic until the finger lifts, wherever it goes and
// whatever rises over it.
//
// Typing (TextCapture) no longer has an entry on the dock (the founder removed the "Aa"): it opens only where there is
// no recorder, from the mic itself. Where it lives on the phone is the founder's to decide; until then an E2E build
// (lib/e2e.ts) draws a plain "Type" button above the mic (`dock-type`), so Maestro's typed captures still run.
//
// At the week's Entries limit (round 88) the mic records nothing: a tap or a hold opens the upgrade sheet
// (UpgradeSheet.tsx), known from the phone's own count (quota.ts) with nothing asked before a recording.
//
// During the first-open tour (round 93, features/onboarding) the mic plays the tour's script in this same UI: its
// recorder takes the place of the phone's, so nothing records, nothing is warmed or sent, and no limit applies.
import { useQueryClient } from "@tanstack/react-query";
import { usePathname } from "expo-router";
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, type ReactNode } from "react";
import { AppState, BackHandler, StyleSheet, View, type AccessibilityActionEvent } from "react-native";
import { Gesture, GestureDetector } from "react-native-gesture-handler";
import Animated, {
  FadeIn,
  Keyframe,
  cancelAnimation,
  interpolate,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withRepeat,
  withTiming,
} from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { scheduleOnRN } from "react-native-worklets";
import { create } from "zustand";

import type { CaptureQueue } from "@storelah/shared/capture/queue-core";

import { tourRecorder } from "@/features/onboarding/recorder";
import { TourSpot } from "@/features/onboarding/spots";
import { useTour } from "@/features/onboarding/store";
import { DOCK_HEIGHT, dockBottom, ORB_SIZE } from "@/features/shell/FloatingTabBar";
import { qk } from "@/lib/api/queries/keys";
import { invalidateRecords } from "@/lib/api/queries/records";
import { useSession } from "@/lib/auth/session";
import { E2E_BUILD } from "@/lib/e2e";
import { haptic } from "@/ui/haptics";
import {
  EASE_IN_OUT,
  EASE_OUT,
  KEEP_UNDER_REDUCE_MOTION,
  PRESS_DIM,
  PRESS_IN,
  PRESS_OUT,
  PRESS_SCALE,
  QUICK_FADE_IN,
  QUICK_FADE_OUT,
} from "@/ui/motion";
import { ACTIVATE, PressableScale } from "@/ui/Pressable";
import { Text } from "@/ui/Text";
import { MIC, RADII, SPACE, useThemedStyles, type ThemeLook } from "@/ui/tokens";
import {
  MAX_RECORDING_MS,
  MIC_HOLD_MS,
  NOTE_MS,
  WARM_EVERY_MS,
  useDockListening,
  useDockStore,
  type DockEffect,
  type DockEvent,
  type DockPhase,
} from "@/store/dock";
import { useDockTargetAppId, useDockTargetStore } from "@/store/dock-target";
import { useHomeBand } from "@/store/home";
import { useLanding } from "@/store/landing";

import { useAimedPreviews, usePreviewOwnsVoice } from "./aimed-previews";
import { CaptureEndings } from "./CaptureEndings";
import { useHeldAutoOpen } from "./held/auto-open";
import { DropLayer } from "./DropChip";
import { JobCardStack } from "./JobCardStack";
import { DRAWER_GAP, ListenDrawer } from "./ListenDrawer";
import { useVoiceMeter, type VoiceMeter } from "./meter";
import { askingForMicrophone } from "./microphone";
import { onCaptureChanged, useCaptureCards, useCaptureQueue } from "./queue";
import { countAnswer, entriesQuota, onQuotaAnswer, quotaFull, type Usage } from "./quota";
import { MicDisc, MicGlyph, MicRest, StopFace } from "./StopFace";
import { TextCapture } from "./TextCapture";
import { warmCapture } from "./transport";
import { showUpgrade, UpgradeSheetHost } from "./UpgradeSheet";
import { VEIL_IN_MS } from "./Veil";
import { useDockRecorder } from "./voice";
import { Waveform } from "./Waveform";

/** The voice half of the dock (T40b): opens the microphone, and stops it to send (into the outbox) or throw away. */
export type DockRecorder = {
  /** Opens the microphone. Rejects when it cannot (no permission, busy): the dock shows the message. */
  start(): Promise<void>;
  /**
   * Closes the microphone; `send` hands the recording to the capture queue, filed into `appId`, or changing the entry
   * `recordId` (a preview's "Edit by voice").
   */
  finish(send: boolean, appId: string | null, recordId?: string | null): Promise<void>;
  /** The input level (0..1) every few tens of ms while recording, for the waveforms; returns the off. */
  onLevel?(cb: (level: number) => void): () => void;
};

type DockApi = {
  phase: DockPhase;
  /** A recorder is available: the orb records; otherwise it opens the text field. */
  voice: boolean;
  /** No one who can capture is signed in (or the account is read-only). */
  disabled: boolean;
  /** This week's Entries quota as the phone knows it (quota.ts), null when there is none. */
  quota: Usage | null;
  /** It is used up: the mic opens the upgrade sheet instead of recording (round 88). */
  full: boolean;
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

/** The dock, or null where none is above (a sheet opened outside the tabs): a preview's mic then doesn't show. */
export function useDockIfAny(): DockApi | null {
  return useContext(DockContext);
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
  const touring = useTour((s) => s.on);
  const recorder = touring ? tourRecorder : given === undefined ? platform : given;
  const meter = useVoiceMeter(recorder, phase === "recording", reduced);

  // Timers, AppState and BackHandler call the current recorder and app, not the ones of their first render; the mic's
  // press reads the quota as it is now.
  const latest = useRef({ recorder, appId, me });
  useEffect(() => {
    latest.current = { recorder, appId, me };
  });
  // A recording files into the app that was open when it started, wherever the page has gone by the time it ends; and
  // changes the entry a preview's mic aimed it at, when one did (read once, as it starts).
  const recordingFor = useRef<string | null>(null);
  const changing = useRef<string | null>(null);

  const perform = useCallback((effect: DockEffect) => {
    const { recorder: rec, appId: target } = latest.current;
    if (!effect || !rec) return;
    if (effect === "start") {
      recordingFor.current = target;
      changing.current = useDockTargetStore.getState().change;
      // One recording only: the next one files as usual unless a preview's mic aims it again.
      useDockTargetStore.setState({ change: null, changing: changing.current });
      haptic.light();
      if (rec !== tourRecorder) warmCapture();
      rec.start().catch((e: unknown) => {
        const message = e instanceof Error ? e.message : "it could not be opened";
        haptic.error();
        useDockStore.getState().dispatch({ type: "micFailed", message: `Microphone unavailable: ${message}` });
      });
      return;
    }
    if (effect === "send") haptic.light();
    const recordId = changing.current;
    changing.current = null;
    useDockTargetStore.setState({ changing: null });
    const send = effect === "send";
    const finished = recordId
      ? rec.finish(send, recordingFor.current, recordId)
      : rec.finish(send, recordingFor.current);
    void finished.catch((e: unknown) => {
      const message = e instanceof Error ? e.message : "the recording was lost";
      haptic.error();
      useDockStore.getState().dispatch({ type: "micFailed", message: `Couldn't save: ${message}` });
    });
  }, []);

  // At the week's limit a press that would record (or type) opens the upgrade sheet instead (round 88's quotaGate): the
  // phone's own count says so, with nothing asked first. Where a preview's "Edit by voice" aimed it, that preview steps
  // aside for the sheet. me is read again then, in case the limit changed since it was read. The finger's lift after such
  // a press is its own.
  const gated = useRef(false);
  const run = useCallback(
    (event: DockEvent) => {
      const starts = event.type === "down" || event.type === "tap";
      const free = latest.current.recorder === tourRecorder;
      if (starts && !free && useDockStore.getState().phase === "idle" && quotaFull(latest.current.me)) {
        gated.current = event.type === "down";
        showUpgrade(useDockTargetStore.getState().change);
        void queryClient.invalidateQueries({ queryKey: qk.me });
        return;
      }
      if (event.type === "up" && gated.current) {
        gated.current = false;
        return;
      }
      perform(useDockStore.getState().dispatch(event).effect);
    },
    [perform, queryClient],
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
    const warm = setInterval(() => latest.current.recorder !== tourRecorder && warmCapture(), WARM_EVERY_MS);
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

  // Each upload the server answers moves the week's count: one more accepted, or used up (quota.ts).
  useEffect(() => onQuotaAnswer((answer) => countAnswer(queryClient, answer)), [queryClient]);

  const quota = disabled ? null : entriesQuota(me);
  const full = !disabled && quotaFull(me) !== null;
  const value = useMemo<DockApi>(
    () => ({ phase, voice: recorder != null, disabled, quota, full, queue, meter, run, sendText }),
    [phase, recorder, disabled, quota, full, queue, meter, run, sendText],
  );
  return <DockContext.Provider value={value}>{children}</DockContext.Provider>;
}

/**
 * How many of the dock's mics are on the screen (the bar draws one, unless it is off, as on a fixed app's Data): a
 * preview's change layer, over the page in its own Modal, takes a tap on that spot for the mic (ChangeByVoiceLayer).
 */
export const useDockOrbShown = create<{ shown: number }>()(() => ({ shown: 0 }));

/** Held, the mic grows a little (`poc.html` .dock.hold .orb). */
export const HOLD_SCALE = 1.08;
/**
 * How far the finger may go and keep the press: farther than it can go. RNGH's long press fails a press that travels
 * past its maxDistance, and cancels one already held (Android and iOS both test it on every move), which would send the
 * recording while the person is still talking, or turn a hold into a tap; the board keeps the press with pointer
 * capture, so only the finger lifting, or the system taking the touch, ends it.
 */
export const HOLD_REACH = 100_000;
/** The mic's name at the week's limit (board v113 `.orb` aria-label). */
export const QUOTA_FULL_LABEL = "Record, this week's entries are used";
/** The mic breathing while it listens (`@keyframes micpulse`): a ring of ink widening 0 → 7 pt and back in 1.6 s. */
const BREATH_MS = 800;
const BREATH_RING = 7;

/**
 * The mic, the dock's round button beside the tabs' capsule (board v92 .orb and its pointer handlers): one touch, the
 * microphone opening as it lands, a tap or a hold by the time it lifts (store/dock.ts). VoiceOver's activate is a whole
 * tap. At rest its round glass with the microphone in the dock's ink (round 81); recording after a tap, the blue disc
 * with the stop square; held, the blue disc with the microphone in white (round 68).
 */
export function DockOrb() {
  const { phase, voice, disabled, full, run } = useDock();
  const how = useDockStore((s) => s.how);
  const reduced = useReducedMotion();
  const recording = phase === "recording";
  const held = recording && how === "hold";
  const pressed = useSharedValue(0);
  const grown = useSharedValue(0);
  const breath = useSharedValue(0);
  const breathing = useSharedValue(0);
  useEffect(() => {
    useDockOrbShown.setState((s) => ({ shown: s.shown + 1 }));
    return () => useDockOrbShown.setState((s) => ({ shown: s.shown - 1 }));
  }, []);

  // Held: it grows a little while the drawer is up. Recording after a tap: a ring breathes round it. Neither under
  // Reduce Motion (the stop square still says it is recording).
  useEffect(() => {
    grown.set(withTiming(held && !reduced ? 1 : 0, { duration: 200, easing: EASE_OUT }));
  }, [held, reduced, grown]);
  const listening = recording && how === "tap";
  useEffect(() => {
    if (!listening || reduced) {
      cancelAnimation(breath);
      breath.set(0);
      breathing.set(0);
      return;
    }
    breathing.set(1);
    breath.set(withRepeat(withTiming(1, { duration: BREATH_MS, easing: EASE_IN_OUT }), -1, true));
    return () => cancelAnimation(breath);
  }, [listening, reduced, breath, breathing]);

  const down = useCallback(() => run({ type: "down", now: Date.now(), voice }), [run, voice]);
  const up = useCallback(() => run({ type: "up", now: Date.now(), voice }), [run, voice]);
  const hold = useCallback(() => {
    if (useDockStore.getState().phase !== "recording" || useDockStore.getState().how !== "press") return;
    haptic.light();
    run({ type: "hold", now: Date.now() });
  }, [run]);

  // One long press: it begins as the finger lands (down), is recognised at MIC_HOLD_MS (hold), and ends however it
  // ends (up): lifted early it fails, which is a tap. The finger may go anywhere, before the hold and after it
  // (HOLD_REACH, and not cancelled outside the mic): the touch stays the mic's, so the drawer rising over it never ends
  // the hold, and only lifting it does.
  const gesture = useMemo(
    () =>
      Gesture.LongPress()
        .enabled(!disabled)
        .minDuration(MIC_HOLD_MS)
        .maxDistance(HOLD_REACH)
        .shouldCancelWhenOutside(false)
        .withTestId("tab-orb")
        .onBegin(() => {
          pressed.set(withTiming(1, PRESS_IN));
          scheduleOnRN(down);
        })
        .onStart(() => {
          scheduleOnRN(hold);
        })
        .onFinalize(() => {
          pressed.set(withTiming(0, PRESS_OUT));
          scheduleOnRN(up);
        }),
    [disabled, pressed, down, hold, up],
  );

  const face = useAnimatedStyle(() => {
    const p = pressed.get();
    if (reduced) return { opacity: 1 - (1 - PRESS_DIM) * p * (1 - grown.get()) };
    const press = 1 - (1 - PRESS_SCALE) * p;
    return { transform: [{ scale: interpolate(grown.get(), [0, 1], [press, HOLD_SCALE]) }] };
  });
  const ring = useAnimatedStyle(() => {
    const t = breath.get();
    return {
      opacity: breathing.get() * (0.1 - 0.04 * t),
      transform: [{ scale: (ORB_SIZE + 2 * BREATH_RING * t) / ORB_SIZE }],
    };
  });

  // At the week's limit it says so (round 88), and what a press opens.
  const label = recording
    ? how === "hold"
      ? "Release to send"
      : "Stop and send"
    : full
      ? QUOTA_FULL_LABEL
      : voice
        ? "Record"
        : "Capture";
  const hint = disabled
    ? "Capturing is off for this account"
    : recording
      ? "Sends what you said"
      : full
        ? "Shows the plans"
        : voice
          ? "Starts recording. Touch and hold to see it as you speak"
          : "Type an entry to save";
  const onAccessibilityAction = useCallback(
    (e: AccessibilityActionEvent) => {
      if (e.nativeEvent.actionName === "activate" && !disabled) run({ type: "tap", now: Date.now(), voice });
    },
    [disabled, run, voice],
  );

  // The first-open tour points at it (round 93, features/onboarding/spots.tsx).
  return (
    <TourSpot name="mic">
      <GestureDetector gesture={gesture}>
        <Animated.View
          accessible
          accessibilityRole="button"
          accessibilityLabel={label}
          accessibilityHint={hint}
          accessibilityState={{ selected: recording, disabled }}
          accessibilityActions={ACTIVATE}
          onAccessibilityAction={onAccessibilityAction}
          testID="tab-orb"
          style={styles.orbSlot}
        >
          <Animated.View pointerEvents="none" style={[styles.breath, ring]} testID="dock-mic-breath" />
          <Animated.View style={face}>
            {listening ? (
              <MicDisc size={ORB_SIZE}>
                <StopFace />
              </MicDisc>
            ) : held ? (
              <MicDisc size={ORB_SIZE}>
                <MicGlyph color={MIC.ink} />
              </MicDisc>
            ) : (
              <MicRest size={ORB_SIZE} />
            )}
          </Animated.View>
        </Animated.View>
      </GestureDetector>
    </TourSpot>
  );
}

/**
 * What floats over the tab screens: the capture cards above the mic, the words and the voice over the veil, the held
 * mic's drawer, the hint, and the text field (with, in an E2E build only, its "Type" button).
 */
export function DockOverlay() {
  const { phase, queue, quota, meter, run, sendText } = useDock();
  const all = useCaptureCards(queue);
  // A card set down in Home's list is its row now (TodayCard), not a floating card. A change's card whose preview is
  // open is drawn in that sheet (ChangeByVoiceLayer), never here too: its haptic, announcement and dismiss run once.
  const landed = useLanding((s) => s.rows);
  const aimed = useAimedPreviews((s) => s.open);
  const cards = useMemo(
    () => all.filter((c) => landed[c.key] !== "shown" && !(c.recordId && aimed[c.recordId])),
    [all, landed, aimed],
  );
  const note = useDockStore((s) => s.note);
  const listening = useDockListening();
  const insets = useSafeAreaInsets();
  const foot = DOCK_HEIGHT + dockBottom(insets.bottom);
  const above = foot + SPACE.md;
  // Home's app pages draw the listening state in their band; a preview's change draws it over the preview.
  const band = useHomeBand();
  const previewVoice = usePreviewOwnsVoice();
  // A capture spoken on Notifications stays there (round 75): its card fades with a toast, Home never comes forward.
  const onNotifications = usePathname().startsWith("/notifications");
  const themed = useThemedStyles(makeThemed);

  // Hints clear themselves.
  useEffect(() => {
    if (!note) return;
    const timer = setTimeout(() => run({ type: "clearNote" }), NOTE_MS);
    return () => clearTimeout(timer);
  }, [note, run]);

  const dismiss = useCallback((key: string) => queue?.dismiss(key), [queue]);
  const upgrade = useCallback(() => showUpgrade(), []);
  // A capture held because its app was unclear opens the held sheet once the dock is idle, and only for a session that
  // can settle it (useHeldAutoOpen reads the session).
  useHeldAutoOpen(all, phase === "idle");

  return (
    <View pointerEvents="box-none" style={StyleSheet.absoluteFill} testID="dock-overlay">
      <View pointerEvents="box-none" style={[styles.above, { bottom: above }]}>
        {/* Out of the way while recording or typing (the keyboard would cover them anyway). */}
        {phase === "idle" ? (
          <JobCardStack cards={cards} onDismiss={dismiss} stay={onNotifications} onUpgrade={upgrade} />
        ) : null}
        {listening === "listening" && !band && !previewVoice ? <VoiceFloat meter={meter} /> : null}
        {phase === "idle" && note ? (
          <Animated.View entering={QUICK_FADE_IN} exiting={QUICK_FADE_OUT} style={[styles.note, themed.note]}>
            <Text variant="caption" accessibilityLiveRegion="polite" accessibilityRole="alert">
              {note}
            </Text>
          </Animated.View>
        ) : null}
        {/* An E2E build's way to type, for Maestro's typed captures, until typing has its place on the phone. */}
        {E2E_BUILD && phase === "idle" ? (
          <PressableScale
            onPress={() => run({ type: "toggleTyping" })}
            accessibilityRole="button"
            accessibilityLabel="Type instead"
            testID="dock-type"
            style={[styles.note, themed.note]}
          >
            <Text variant="label">Type</Text>
          </PressableScale>
        ) : null}
      </View>
      {/* A saved capture's chip on its way into its poster (board v92), over the page and the cards. */}
      <DropLayer />
      {listening === "drawer" ? <ListenDrawer meter={meter} bottom={foot + DRAWER_GAP} /> : null}
      {/* Words that fit no app, a change made or one aimed at a locked number: what comes next (CaptureEndings). */}
      <CaptureEndings cards={all} onDismiss={dismiss} />
      {phase === "typing" ? <TextCapture onSend={sendText} onClose={() => run({ type: "toggleTyping" })} /> : null}
      <UpgradeSheetHost quota={quota} />
    </View>
  );
}

/**
 * The words, the waveform and "Tap to send" over the veil (`.mic-float`), above the mic: the dock's (DockOverlay), or a
 * preview's change (ChangeByVoiceLayer), never both.
 */
export function VoiceFloat({ meter }: { meter: Pick<VoiceMeter, "levels" | "shift"> }) {
  const reduced = useReducedMotion();
  return (
    <Animated.View entering={reduced ? WAVE_IN_REDUCED : WAVE_IN} exiting={WAVE_OUT} testID="dock-float">
      <Waveform meter={meter} />
    </Animated.View>
  );
}

// The words and the waveform follow the veil in, so they never sit on the unblurred page; they leave faster than they
// came.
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
  orbSlot: { width: ORB_SIZE, height: ORB_SIZE, alignItems: "center", justifyContent: "center" },
  // The breathing ring, under the disc: as large as the disc at rest, so only what it grows past it shows.
  breath: {
    position: "absolute",
    width: ORB_SIZE,
    height: ORB_SIZE,
    borderRadius: ORB_SIZE / 2,
    backgroundColor: MIC.breath,
    opacity: 0,
  },
  // `.mic-job`: 12 in from the screen's sides at least (the cards' stack keeps itself to 360 wide).
  above: {
    position: "absolute",
    left: 12,
    right: 12,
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
  },
});

// The hint's pill in the page's colours, one set per scheme (useThemedStyles).
const makeThemed = (t: ThemeLook) =>
  StyleSheet.create({
    note: { borderColor: t.ink.line, backgroundColor: t.ink.bg },
  });
