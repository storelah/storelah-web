// "Edit by voice" on a row's preview (round 76; founder, 1 Dec): the preview's one foot button (rounds 92 and 93, board
// `.sv-foot .sv-vmic`: a round pill on the leading side, the mic and "Edit", heard as "Edit by voice"; editing by hand is
// the card's Expand), that runs the dock mic's own flow aimed at that entry. A tap starts the
// dock's recording (store/dock.ts, the recorder, the veil) with the entry as its one-shot target (store/dock-target.ts
// `aim`), and the button turns brand blue with a white stop square and reads "Send"; a second tap (or the dock's) sends.
// The capture then runs its normal stages to Saved, with no glide Home and no flight into a poster (JobCardStack
// `changesEntry`); CaptureEndings applies what comes back (the wash, "Changed" with Undo). Closing the preview while it records throws the recording away: nothing changes (ChangeByVoiceLayer).
//
// The preview is a card in its own Modal (features/setup/Drawer.tsx DrawerShell), drawn over the tab layout's veil and
// dock. So while it records a change, the recording's voice is this preview's to draw (ChangeByVoiceLayer, in the
// shell's screen-wide `over` layer, not in the card): the words, the waveform and "Tap to send" once, where the dock
// draws them above its mic, and nothing under the Modal draws them too (aimed-previews.ts usePreviewOwnsVoice). The
// preview's dim gives way to the veil under it (the board's `.svmic`), so the page is blurred, the dock shows through
// in its recording look, and a tap on its mic (taken by this layer over that spot) sends, as the preview's own mic
// does. Once sent, the change's capture card runs its stages in the same place; CaptureEndings then washes the changed
// values and says "Changed" with Undo, or the card says why it was refused.
//
// One owner at a time: idle, the preview alone; recording, the Send button in the card's foot, the dock's mic, and this
// layer's voice; sending to its end, this layer's card; then the preview with its wash (or the refusal on the card).
//
// Where no dock is above the sheet (a screen outside the tabs), or for a read-only session, there is no mic. At the
// week's Entries limit (round 88's svVoice quotaGate) "Edit by voice" records nothing: the dock's gate opens the upgrade
// sheet, and the preview steps aside for it (UpgradeSheet.tsx), as it does for the Upgrade on the one card drawn here
// for a change the quota held back.
import { useCallback, useEffect, useMemo } from "react";
import { Pressable, StyleSheet, useWindowDimensions, View } from "react-native";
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

import { DOCK_HEIGHT, dockBottom, MIC_OFFSET, ORB_SIZE } from "@/features/shell/FloatingTabBar";
import { Button } from "@/ui/Button";
import { haptic } from "@/ui/haptics";
import { EASE_IN_OUT } from "@/ui/motion";
import { PREVIEW_CARD, SPACE } from "@/ui/tokens";
import { useDockStore } from "@/store/dock";
import { useDockTargetStore } from "@/store/dock-target";

import { useAimedPreview } from "./aimed-previews";
import { useDockIfAny, useDockOrbShown, VoiceFloat } from "./Dock";
import { JobCardStack } from "./JobCardStack";
import { useCaptureCards } from "./queue";
import { showUpgrade, useUpgradeSheet } from "./UpgradeSheet";

/** Its marks (`.sv81 .sv-vmic`): Phosphor's Microphone, 1.5 thick, at the button's icon size; recording, a stop. */
const VOICE_MIC = { stroke: 1.5, stop: 12, stopRadius: 3 } as const;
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
 * The preview's "Edit by voice" for `recordId`. Null where it can't record: no dock above (outside the tabs), a
 * read-only session, or a dock with no recorder.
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
    // It didn't start: nothing is aimed any more. At the week's limit the upgrade sheet says why; else it failed.
    if (useDockStore.getState().phase !== "recording") {
      useDockTargetStore.getState().aim(null);
      if (!useUpgradeSheet.getState().open) haptic.error();
    }
  }, [dock, recordId]);

  // The dock is off for a read-only session (or no one signed in): no mic then.
  if (!dock || !dock.voice || dock.disabled) return null;
  return (
    // The breathing ring is on a box round the pill, as round as it.
    <Animated.View style={[styles.ring, ring]}>
      <Button
        label={recording ? "Send" : "Edit"}
        accessibilityLabel={recording ? "Send" : "Edit by voice"}
        accessibilityHint={
          recording ? "Stops recording and sends the change" : dock.full ? "This week's entries are used" : undefined
        }
        variant={recording ? "brand" : "soft"}
        selected={recording}
        icon={(color, size) =>
          recording ? (
            <View style={[styles.stop, { backgroundColor: color }]} testID={`${testID}-stop`} />
          ) : (
            <Svg
              width={size}
              height={size}
              viewBox="0 0 24 24"
              fill="none"
              stroke={color}
              strokeWidth={VOICE_MIC.stroke}
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <Rect x={8.25} y={2.25} width={7.5} height={13.5} rx={3.75} />
              <Path d="M5.25 12a6.75 6.75 0 0 0 13.5 0M12 18.75v3" />
            </Svg>
          )
        }
        onPress={press}
        style={PREVIEW_CARD.voice}
        testID={testID}
      />
    </Animated.View>
  );
}

/**
 * Over the preview's Modal, screen-wide (DrawerShell's `over`): while the dock records a change of `recordId`, the
 * words, the waveform and "Tap to send" above the dock's mic, as the dock draws them, with the mic's spot taken for a
 * tap that sends; once sent, that change's capture card, where the dock's cards stand, and only here (the dock's
 * overlay leaves it out meanwhile). The preview closing while it records (its ✕, a swipe) throws the recording away:
 * nothing changes.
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
  const { width } = useWindowDimensions();
  const orb = useDockOrbShown((s) => s.shown > 0);
  const above = DOCK_HEIGHT + dockBottom(insets.bottom) + SPACE.md;
  const dismiss = useCallback((key: string) => dock?.queue?.dismiss(key), [dock]);
  const send = useCallback(() => dock?.run({ type: "tap", now: Date.now(), voice: dock.voice }), [dock]);
  const upgrade = useCallback(() => showUpgrade(recordId), [recordId]);
  if (!dock || (!recording && cards.length === 0)) return null;
  return (
    <View pointerEvents="box-none" style={StyleSheet.absoluteFill} testID="row-preview-voice-layer">
      <View pointerEvents="box-none" style={[styles.above, { bottom: above }]} testID="row-preview-voice-above">
        {recording ? (
          <VoiceFloat meter={dock.meter} />
        ) : (
          <JobCardStack cards={cards} onDismiss={dismiss} onUpgrade={upgrade} />
        )}
      </View>
      {recording && orb ? (
        // The dock's mic shows through, in its recording look, under the Modal: its tap is taken here, on its spot.
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Stop and send"
          onPress={send}
          style={[styles.orb, { bottom: dockBottom(insets.bottom), left: width / 2 + MIC_OFFSET - ORB_SIZE / 2 }]}
          testID="row-preview-voice-orb"
        />
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  ring: { borderRadius: PREVIEW_CARD.voice.borderRadius },
  // Recording: the stop square in the white words' colour, as the dock's mic has it.
  stop: { width: VOICE_MIC.stop, height: VOICE_MIC.stop, borderRadius: VOICE_MIC.stopRadius },
  // Where the dock's cards and voice stand over the page (DockOverlay's `above`): 12 in from the sides, above the dock.
  above: { position: "absolute", left: 12, right: 12, gap: SPACE.sm, alignItems: "stretch" },
  // The dock's mic: a 64 pt circle, MIC_OFFSET right of the screen's middle.
  orb: { position: "absolute", width: ORB_SIZE, height: ORB_SIZE, borderRadius: ORB_SIZE / 2 },
});
