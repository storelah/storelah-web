// The capture dock (web CaptureDock.tsx): the orb in the middle of the floating tab bar, the "Aa" badge on its
// shoulder, the capture cards stacked above it and the text field. DockProvider owns the state machine
// (src/store/dock.ts) and runs its effects: the recording's timers and warm pings, the interruption rule, Android back,
// and query invalidation when a capture lands. Captures file into the open app (useDockTarget), else the decision model
// picks the app. Voice plugs in through `recorder` (T40b); without one the orb opens the text field.
import { useQueryClient } from "@tanstack/react-query";
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, type ReactNode } from "react";
import { AppState, BackHandler, StyleSheet, View } from "react-native";
import Animated, {
  FadeIn,
  FadeOut,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withSpring,
} from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import type { CaptureQueue } from "@storelah/shared/capture/queue-core";

import { dockBottom, ORB_SIZE, TAB_BAR_HEIGHT } from "@/features/shell/FloatingTabBar";
import { StaticOrb } from "@/features/shell/StaticOrb";
import { qk } from "@/lib/api/queries/keys";
import { useSession } from "@/lib/auth/session";
import { haptic } from "@/ui/haptics";
import { Icon } from "@/ui/Icon";
import { SPRING_SETTLE } from "@/ui/motion";
import { PressableScale } from "@/ui/Pressable";
import { Text } from "@/ui/Text";
import { COLORS, RADII, SPACE } from "@/ui/tokens";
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

import { JobCardStack } from "./JobCardStack";
import { onCaptureChanged, useCaptureCards, useCaptureQueue } from "./queue";
import { TextCapture } from "./TextCapture";
import { warmCapture } from "./transport";

/** The voice half of the dock (T40b): opens the microphone, and stops it to send (into the outbox) or throw away. */
export type DockRecorder = {
  /** Opens the microphone. Rejects when it cannot (no permission, busy): the dock shows the message. */
  start(): Promise<void>;
  /** Closes the microphone; `send` hands the recording to the capture queue, filed into `appId`. */
  finish(send: boolean, appId: string | null): Promise<void>;
};

type DockApi = {
  phase: DockPhase;
  /** A recorder is available: the orb records; otherwise it opens the text field. */
  voice: boolean;
  /** No one who can capture is signed in (or the account is read-only). */
  disabled: boolean;
  queue: CaptureQueue | null;
  run: (event: DockEvent) => void;
  sendText: (text: string) => void;
};

const DockContext = createContext<DockApi | null>(null);

function useDock(): DockApi {
  const dock = useContext(DockContext);
  if (!dock) throw new Error("The capture dock needs a DockProvider above it.");
  return dock;
}

export function DockProvider({ recorder = null, children }: { recorder?: DockRecorder | null; children: ReactNode }) {
  const queryClient = useQueryClient();
  const { state, me } = useSession();
  const disabled = state !== "ready";
  const queue = useCaptureQueue(disabled ? undefined : me?.user.id);
  const phase = useDockStore((s) => s.phase);
  const appId = useDockTargetAppId();

  // Timers, AppState and BackHandler call the current recorder and app, not the ones of their first render.
  const latest = useRef({ recorder, appId });
  useEffect(() => {
    latest.current = { recorder, appId };
  });

  const perform = useCallback((effect: DockEffect) => {
    const { recorder: rec, appId: target } = latest.current;
    if (!effect || !rec) return;
    if (effect === "start") {
      haptic.light();
      warmCapture();
      rec.start().catch((e: unknown) => {
        const message = e instanceof Error ? e.message : "it could not be opened";
        useDockStore.getState().dispatch({ type: "micFailed", message: `Microphone unavailable: ${message}` });
      });
      return;
    }
    if (effect === "send") haptic.light();
    void rec.finish(effect === "send", target).catch((e: unknown) => {
      const message = e instanceof Error ? e.message : "the recording was lost";
      useDockStore.getState().dispatch({ type: "micFailed", message: `Not saved: ${message}` });
    });
  }, []);

  const run = useCallback(
    (event: DockEvent) => {
      perform(useDockStore.getState().dispatch(event).effect);
    },
    [perform],
  );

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
  // for the microphone permission prompt and Control Center. An audio-session interruption (a call) is the
  // recorder's to report, through the same event.
  useEffect(() => {
    const sub = AppState.addEventListener("change", (s) => {
      if (s === "background") run({ type: "interrupted", now: Date.now() });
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

  // An accepted capture shows in Logs; one that reached its outcome changes app data, tables and summaries too.
  useEffect(
    () =>
      onCaptureChanged(({ final }) => {
        void queryClient.invalidateQueries({ queryKey: qk.captures().slice(0, 1) });
        if (!final) return;
        void queryClient.invalidateQueries({ queryKey: qk.apps });
        void queryClient.invalidateQueries({ queryKey: ["collections"] });
        void queryClient.invalidateQueries({ queryKey: ["components"] });
      }),
    [queryClient],
  );

  const value = useMemo<DockApi>(
    () => ({ phase, voice: recorder != null, disabled, queue, run, sendText }),
    [phase, recorder, disabled, queue, run, sendText],
  );
  return <DockContext.Provider value={value}>{children}</DockContext.Provider>;
}

/** The orb in the tab bar's middle slot, and the "Aa" badge on its shoulder. */
export function DockOrb() {
  const { phase, voice, disabled, run } = useDock();
  const reduced = useReducedMotion();
  const recording = phase === "recording";
  const scale = useSharedValue(1);

  // Recording: the orb swells at once and settles back when it ends (state, ×ARMED_SCALE; none under Reduce Motion).
  useEffect(() => {
    scale.set(withSpring(recording && !reduced ? ARMED_SCALE : 1, SPRING_SETTLE));
  }, [recording, reduced, scale]);
  const armed = useAnimatedStyle(() => ({ transform: [{ scale: scale.get() }] }));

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
          disabled={disabled}
          accessibilityRole="button"
          accessibilityLabel={label}
          accessibilityHint={hint}
          accessibilityState={{ selected: recording }}
          testID="tab-orb"
        >
          <StaticOrb size={ORB_SIZE} />
        </PressableScale>
      </Animated.View>
      {!recording && !disabled ? (
        <PressableScale
          onPress={() => run({ type: "toggleTyping" })}
          accessibilityRole="button"
          accessibilityLabel={phase === "typing" ? "Back to voice" : "Type instead"}
          testID="dock-type"
          style={styles.badge}
        >
          <Icon name="text" size={16} tone="ink2" strokeWidth={1.8} />
        </PressableScale>
      ) : null}
    </View>
  );
}

/** What floats over the tab screens: the capture cards and the hint above the orb, and the text field. */
export function DockOverlay() {
  const { phase, queue, run, sendText } = useDock();
  const cards = useCaptureCards(queue);
  const note = useDockStore((s) => s.note);
  const insets = useSafeAreaInsets();
  const above = TAB_BAR_HEIGHT + dockBottom(insets.bottom) + SPACE.sm;

  // Hints clear themselves.
  useEffect(() => {
    if (!note) return;
    const timer = setTimeout(() => run({ type: "clearNote" }), NOTE_MS);
    return () => clearTimeout(timer);
  }, [note, run]);

  const dismiss = useCallback((key: string) => queue?.dismiss(key), [queue]);

  return (
    <View pointerEvents="box-none" style={StyleSheet.absoluteFill} testID="dock-overlay">
      <View pointerEvents="box-none" style={[styles.above, { bottom: above }]}>
        {/* Out of the way while recording or typing (the keyboard would cover them anyway). */}
        {phase === "idle" ? <JobCardStack cards={cards} onDismiss={dismiss} /> : null}
        {phase === "idle" && note ? (
          <Animated.View entering={FadeIn.duration(150)} exiting={FadeOut.duration(120)} style={styles.note}>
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
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: COLORS.line,
    backgroundColor: COLORS.bg,
  },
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
