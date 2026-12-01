// "Change by voice" on a row's preview (round 76; founder, 1 Dec): a mic in the preview's band, beside Edit, that runs
// the dock mic's own flow aimed at that entry. A tap starts the dock's recording (store/dock.ts, the recorder, the
// veil) with the entry as its one-shot target (store/dock-target.ts `aim`), and the mic turns brand blue with a white
// stop square; a second tap (or the dock's) sends. The capture then runs its normal stages to Saved, with no glide Home
// and no flight into a poster (JobCardStack `changesEntry`); CaptureEndings applies what comes back (the wash, "Changed"
// with Undo). Closing the preview while it records throws the recording away: nothing changes (ChangeByVoiceLayer).
//
// The preview is a sheet in its own Modal (features/setup/Drawer.tsx DrawerShell), drawn over the tab layout's veil and
// dock, so the recording's waveform and the change's capture card are drawn again inside the sheet (ChangeByVoiceLayer):
// the preview stays above the veil, and the voice and the card above the preview.
//
// Where no dock is above the sheet (a screen outside the tabs), or for a read-only session, there is no mic.
import { useCallback, useEffect, useMemo } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import Animated, {
  cancelAnimation,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withRepeat,
  withTiming,
} from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import Svg, { Path, Rect } from "react-native-svg";

import { DOCK_HEIGHT, dockBottom } from "@/features/shell/FloatingTabBar";
import { haptic } from "@/ui/haptics";
import { EASE_IN_OUT } from "@/ui/motion";
import { MIC, ON_BAND, SPACE } from "@/ui/tokens";
import { useDockStore } from "@/store/dock";
import { useDockTargetStore } from "@/store/dock-target";

import { useAimedPreview } from "./aimed-previews";
import { useDockIfAny } from "./Dock";
import { JobCardStack } from "./JobCardStack";
import { useCaptureCards } from "./queue";
import { Waveform } from "./Waveform";

/** The band's mic (`.sv-band .sv-vmic`): a 34 pt glass square, radius 10, Phosphor's Microphone at 20 in white. */
export const VOICE_MIC = { size: 34, radius: 10, glyph: 20, stroke: 1.5, stop: 12, stopRadius: 3, gap: 10 } as const;
/** Its breathing while it records (`@keyframes micpulse`, 1.6 s): 800 ms each way. */
const PULSE_MS = 800;
/** The breathing ring at `t` (0..1): ink, 0 → 7 pt wide, 0.1 → 0.06 (the dock's mic's, `micpulse`). */
const recordingRing = (t: number) => {
  "worklet";
  return `0 0 0 ${7 * t}px rgba(10, 10, 10, ${0.1 - 0.04 * t})`;
};

/** Whether the dock is recording a change of `recordId` right now (its one-shot target, as it started). */
export function useRecordingChange(recordId: string): boolean {
  const recording = useDockStore((s) => s.phase === "recording");
  const aimed = useDockTargetStore((s) => s.changing === recordId);
  return recording && aimed;
}

/**
 * The preview band's mic for `recordId`. Null where it can't record: no dock above (outside the tabs), a read-only
 * session, or a dock with no recorder.
 */
export function ChangeByVoice({ recordId, testID = "row-preview-voice" }: { recordId: string; testID?: string }) {
  const dock = useDockIfAny();
  const recording = useRecordingChange(recordId);
  const reduced = useReducedMotion();
  const pulse = useSharedValue(0);
  useEffect(() => {
    if (!recording || reduced) {
      cancelAnimation(pulse);
      pulse.set(0);
      return;
    }
    pulse.set(withRepeat(withTiming(1, { duration: PULSE_MS, easing: EASE_IN_OUT }), -1, true));
    return () => cancelAnimation(pulse);
  }, [recording, reduced, pulse]);
  // `@keyframes micpulse`, as the dock's mic breathes: a ring of ink widening 0 → 7 pt as it fades 0.1 → 0.06.
  const ring = useAnimatedStyle(() => ({ boxShadow: recordingRing(pulse.get()) }));

  const press = useCallback(() => {
    if (!dock) return;
    const { phase: now } = useDockStore.getState();
    if (now === "recording") {
      // Its own recording: a second tap sends it, as the dock's does.
      if (useDockTargetStore.getState().changing === recordId)
        dock.run({ type: "tap", now: Date.now(), voice: dock.voice });
      return;
    }
    if (now !== "idle") return;
    useDockTargetStore.getState().aim(recordId);
    dock.run({ type: "tap", now: Date.now(), voice: dock.voice });
    // It didn't start: nothing is aimed any more.
    if (useDockStore.getState().phase !== "recording") {
      useDockTargetStore.getState().aim(null);
      haptic.error();
    }
  }, [dock, recordId]);

  // The dock is off for a read-only session (or no one signed in): no mic then.
  if (!dock || !dock.voice || dock.disabled) return null;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={recording ? "Stop and send" : "Change by voice"}
      accessibilityState={{ selected: recording }}
      hitSlop={5}
      onPress={press}
      style={({ pressed }) => [styles.mic, recording ? styles.recording : null, pressed ? styles.down : null]}
      testID={testID}
    >
      <Animated.View style={[StyleSheet.absoluteFill, styles.ring, ring]} pointerEvents="none" />
      {recording ? (
        <View style={styles.stop} testID={`${testID}-stop`} />
      ) : (
        <Svg
          width={VOICE_MIC.glyph}
          height={VOICE_MIC.glyph}
          viewBox="0 0 24 24"
          fill="none"
          stroke={ON_BAND.white}
          strokeWidth={VOICE_MIC.stroke}
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          <Rect x={8.25} y={2.25} width={7.5} height={13.5} rx={3.75} />
          <Path d="M5.25 12a6.75 6.75 0 0 0 13.5 0M12 18.75v3" />
        </Svg>
      )}
    </Pressable>
  );
}

/**
 * Inside the preview's sheet, over its scrim: while the dock records a change of `recordId`, the waveform and "Tap to
 * send" (as over the veil); once sent, that change's capture card, where the dock's cards stand, and only here (the
 * dock's overlay leaves it out meanwhile). The sheet closing while it records (its ✕, the dimmed page, a swipe) throws
 * the recording away: nothing changes.
 */
export function ChangeByVoiceLayer({ recordId }: { recordId: string }) {
  const dock = useDockIfAny();
  const run = dock?.run;
  // Its change's card is drawn here: the dock's overlay leaves it out while this is mounted (aimed-previews.ts).
  useAimedPreview(recordId);
  useEffect(
    () => () => {
      if (useDockTargetStore.getState().changing === recordId && useDockStore.getState().phase === "recording")
        run?.({ type: "cancel" });
    },
    [recordId, run],
  );
  const recording = useRecordingChange(recordId);
  const all = useCaptureCards(dock?.queue ?? null);
  const cards = useMemo(() => all.filter((c) => c.recordId === recordId && !c.late), [all, recordId]);
  const insets = useSafeAreaInsets();
  const above = DOCK_HEIGHT + dockBottom(insets.bottom) + SPACE.md;
  const dismiss = useCallback((key: string) => dock?.queue?.dismiss(key), [dock]);
  if (!dock || (!recording && cards.length === 0)) return null;
  return (
    <View pointerEvents="box-none" style={[styles.layer, { bottom: above }]} testID="row-preview-voice-layer">
      {recording ? <Waveform meter={dock.meter} /> : <JobCardStack cards={cards} onDismiss={dismiss} />}
    </View>
  );
}

const styles = StyleSheet.create({
  mic: {
    width: VOICE_MIC.size,
    height: VOICE_MIC.size,
    borderRadius: VOICE_MIC.radius,
    borderCurve: "continuous",
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: ON_BAND.glass,
  },
  // Recording: the brand disc with the white stop square, as the dock's mic.
  recording: { backgroundColor: MIC.disc },
  ring: { borderRadius: VOICE_MIC.radius },
  stop: { width: VOICE_MIC.stop, height: VOICE_MIC.stop, borderRadius: VOICE_MIC.stopRadius, backgroundColor: MIC.ink },
  down: { opacity: 0.7 },
  // Where the dock's cards stand over the page: 12 in from the sides, above the dock.
  layer: { position: "absolute", left: 12, right: 12, gap: SPACE.sm, alignItems: "stretch" },
});
