// The undo ring (board v113, round 88, `.undo-ring`; the founder, 5 Dec: "a bottom left undo circle that fully loads up
// that is minimalistic. apply this design for all of the undo instead of the current awkward middle toast"): the one
// Undo in the app. A change that can be taken back offers it here (`offerUndo`), and no toast says it: a 44 round
// button at the bottom left, level with the dock, on the dock's own glass with Lucide's undo-2 in the dock's ink, its
// 2.5 ink ring filling clockwise from 12 over the undo window (UNDO_MS); then it fades out (200 ms) and the change
// stands. A tap takes the change back and the ring goes; a newer offer takes its place (the older change stands).
// VoiceOver and TalkBack hear "<what>. Undo available." once, and the button is "Undo <what>". Under Reduce Motion the
// ring is drawn whole and still, and the button goes without fading. The window is the store's, not a drawing's, so
// every place that draws the ring (a page's, a sheet's: features/numbers/FlowToast.tsx) shows the same moment. It
// lives beside the dock it stands with, and draws on its glass.
import { useEffect } from "react";
import { AccessibilityInfo, StyleSheet } from "react-native";
import Animated, {
  Easing,
  FadeOut,
  ReduceMotion,
  useAnimatedProps,
  useReducedMotion,
  useSharedValue,
  withTiming,
} from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import Svg, { Circle } from "react-native-svg";
import { create } from "zustand";

import { BackToTodayGlyph } from "@/renderer/tree/icons";
import { EASE_OUT } from "@/ui/motion";
import { PressableScale } from "@/ui/Pressable";
import { DOCK, UNDO_RING, useSchemed } from "@/ui/tokens";

import { DockGlass } from "./DockGlass";
import { dockBottom, TAB_BAR_HEIGHT } from "./FloatingTabBar";

/** How long a change can be taken back (the toast's Undo had the same 4 s). */
export const UNDO_MS = 4000;

type Offer = { what: string; undo: () => void; at: number; seq: number };

let closing: ReturnType<typeof setTimeout> | undefined;
let offers = 0;

export const useUndo = create<{
  offer: Offer | null;
  /** Whether VoiceOver has heard this offer: a second ring drawing it (a sheet's) doesn't say it again. */
  told: boolean;
  /** Offers Undo for `what` ("Done", "Changed") for UNDO_MS; an offer still showing is replaced, its change standing. */
  offerUndo: (what: string, undo: () => void) => void;
  /** The ring's tap: takes the change back and the ring goes. */
  take: () => void;
  /** The change it would take back was refused (`undo` is its Undo): the ring goes, with nothing to take back. */
  withdraw: (undo: () => void) => void;
}>()((set, get) => ({
  offer: null,
  told: false,
  offerUndo: (what, undo) => {
    clearTimeout(closing);
    const seq = ++offers;
    set({ offer: { what, undo, at: Date.now(), seq }, told: false });
    closing = setTimeout(() => {
      if (get().offer?.seq === seq) set({ offer: null });
    }, UNDO_MS);
  },
  take: () => {
    const offer = get().offer;
    if (!offer) return;
    clearTimeout(closing);
    set({ offer: null });
    offer.undo();
  },
  withdraw: (undo) => {
    if (get().offer?.undo !== undo) return;
    clearTimeout(closing);
    set({ offer: null });
  },
}));

const AnimatedCircle = Animated.createAnimatedComponent(Circle);
// Skipped under Reduce Motion (a layout animation's default): the button goes at once.
const RING_OUT = FadeOut.duration(UNDO_RING.fadeMs).easing(EASE_OUT);
const SIZE = UNDO_RING.size;
const RADIUS = (SIZE - UNDO_RING.ring) / 2;
const LENGTH = 2 * Math.PI * RADIUS;

/**
 * The ring, while an Undo is offered. `above`: how tall what stands at the screen's foot is where there is no dock (a
 * sheet: 0, Data's bar: its height); the ring sits 16 above it, and above the safe area. Left out, it is level with the
 * dock. `announce: false` for a second one drawn over a sheet, so it is heard once, from the page's.
 */
export function UndoRing({ above, announce = true }: { above?: number; announce?: boolean }) {
  const offer = useUndo((s) => s.offer);
  return offer ? <Ring offer={offer} above={above} announce={announce} /> : null;
}

function Ring({ offer, above, announce }: { offer: Offer; above?: number; announce: boolean }) {
  const take = useUndo((s) => s.take);
  const reduced = useReducedMotion();
  const { bottom: inset } = useSafeAreaInsets();
  const ink = useSchemed(DOCK).on;
  const progress = useSharedValue(0);
  useEffect(() => {
    if (announce && !useUndo.getState().told) {
      useUndo.setState({ told: true });
      AccessibilityInfo.announceForAccessibility(`${offer.what}. Undo available.`);
    }
    // From where the window is now, so a ring drawn late (a sheet closing) shows the same moment as the first.
    const left = Math.max(0, UNDO_MS - (Date.now() - offer.at));
    progress.set(1 - left / UNDO_MS);
    progress.set(withTiming(1, { duration: left, easing: Easing.linear, reduceMotion: ReduceMotion.Never }));
  }, [offer, announce, progress]);
  const ringProps = useAnimatedProps(() => ({ strokeDashoffset: reduced ? 0 : LENGTH * (1 - progress.get()) }));
  const bottom =
    above === undefined ? dockBottom(inset) + TAB_BAR_HEIGHT / 2 - SIZE / 2 : Math.max(above, inset) + UNDO_RING.lift;
  return (
    <Animated.View exiting={RING_OUT} style={[styles.place, { bottom }]} testID="undo-ring-place">
      <PressableScale
        onPress={take}
        accessibilityRole="button"
        accessibilityLabel={`Undo ${offer.what}`}
        style={styles.button}
        testID="undo-ring"
      >
        <DockGlass radius={SIZE / 2} testID="undo-ring-glass" />
        <Svg width={SIZE} height={SIZE} style={StyleSheet.absoluteFill} pointerEvents="none" testID="undo-ring-arc">
          <AnimatedCircle
            cx={SIZE / 2}
            cy={SIZE / 2}
            r={RADIUS}
            fill="none"
            stroke={ink}
            strokeWidth={UNDO_RING.ring}
            strokeLinecap="round"
            strokeDasharray={`${LENGTH} ${LENGTH}`}
            animatedProps={ringProps}
            rotation={-90}
            origin={`${SIZE / 2}, ${SIZE / 2}`}
          />
        </Svg>
        <BackToTodayGlyph size={UNDO_RING.glyph} stroke={UNDO_RING.stroke} color={ink} />
      </PressableScale>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  // Over whatever it is drawn beside at the foot: the dock's fades and pieces, a sheet's foot.
  place: { position: "absolute", left: UNDO_RING.left, zIndex: 1 },
  button: {
    width: SIZE,
    height: SIZE,
    borderRadius: SIZE / 2,
    alignItems: "center",
    justifyContent: "center",
  },
});
