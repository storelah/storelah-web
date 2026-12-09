// A capture's chip tossed into its app's poster (board v92, round 69 micSetDown, `.mic-drop`): once the entry is saved
// on Home's Shelf, a chip with its title lifts off the capture card where its words sit and flies on an arc into the
// poster (fly.ts arcOf, arcAt), shrinking as it goes in; as it lands, the poster bounces and the new row opens into
// place (`onLand`; round 94, no colour). The chip is the card's own white with its edge and shadow, the words at the card's size on one line. It
// rides over the page and takes no touches. The layer (DropLayer, in the dock's overlay) draws every chip on its way.
import { useEffect, useRef, useState } from "react";
import { StyleSheet, View, type LayoutChangeEvent } from "react-native";
import Animated, { Easing, useAnimatedStyle, useSharedValue, withDelay, withTiming } from "react-native-reanimated";
import { scheduleOnRN } from "react-native-worklets";
import { create } from "zustand";

import { Text } from "@/ui/Text";
import type { WindowRect } from "@/ui/Menu";
import { measureInWindow } from "@/ui/measure";
import { CAPTURE_CARD, captureCardShadow, FONTS, useSchemed } from "@/ui/tokens";

import { ARC_MS, LIFT_MS, LIFT_SCALE, arcAt, arcOf } from "./fly";

/** The chip's padding (`.md-chip`: 8 by 14): it sits so its words lie where the card's did. */
export const CHIP_PAD = { x: 14, y: 8 };
/** At most this wide, its words cut short. */
export const CHIP_MAX = 280;

export type Drop = {
  key: string;
  title: string;
  /** Where the card's words are, in window coordinates. */
  from: WindowRect;
  /** What it is aimed at (the poster's figure), in window coordinates. */
  to: WindowRect;
  onLand: () => void;
};

type Drops = { drops: readonly Drop[]; add: (drop: Drop) => void; remove: (key: string) => void };

export const useDrops = create<Drops>()((set) => ({
  drops: [],
  add: (drop) => set((s) => ({ drops: [...s.drops.filter((d) => d.key !== drop.key), drop] })),
  remove: (key) => set((s) => ({ drops: s.drops.filter((d) => d.key !== key) })),
}));

/** Tosses a chip: it lands in `to` LIFT_MS + ARC_MS from now, calling `onLand` then. */
export const tossChip = (drop: Drop) => useDrops.getState().add(drop);

function DropChip({ drop, origin }: { drop: Drop; origin: { x: number; y: number } }) {
  const look = useSchemed(CAPTURE_CARD);
  const lift = useSharedValue(0);
  const t = useSharedValue(0);
  const [arc, setArc] = useState<ReturnType<typeof arcOf> | null>(null);
  const latest = useRef(drop);
  useEffect(() => {
    latest.current = drop;
  });
  // Laid out: the arc from its centre to the target's, then the lift and the toss.
  const onLayout = (e: LayoutChangeEvent) => {
    if (arc) return;
    const { width, height } = e.nativeEvent.layout;
    const cx = drop.from.x - CHIP_PAD.x + width / 2;
    const cy = drop.from.y - CHIP_PAD.y + height / 2;
    setArc(arcOf(drop.to.x + drop.to.width / 2 - cx, drop.to.y + drop.to.height / 2 - cy));
  };
  useEffect(() => {
    if (!arc) return;
    const landed = () => {
      latest.current.onLand();
      useDrops.getState().remove(latest.current.key);
    };
    lift.set(withTiming(1, { duration: LIFT_MS, easing: Easing.bezier(0.2, 0, 0, 1) }));
    t.set(
      withDelay(
        LIFT_MS,
        withTiming(1, { duration: ARC_MS, easing: Easing.linear }, (finished) => {
          "worklet";
          if (finished) scheduleOnRN(landed);
        }),
      ),
    );
  }, [arc, lift, t]);
  const style = useAnimatedStyle(() => {
    if (!arc) return { opacity: 0 };
    const p = t.get();
    if (p <= 0) return { opacity: 1, transform: [{ scale: 1 + (LIFT_SCALE - 1) * lift.get() }] };
    const at = arcAt(arc, p);
    return { opacity: at.opacity, transform: [{ translateX: at.x }, { translateY: at.y }, { scale: at.scale }] };
  });
  return (
    <Animated.View
      pointerEvents="none"
      onLayout={onLayout}
      style={[
        styles.chip,
        {
          left: drop.from.x - origin.x - CHIP_PAD.x,
          top: drop.from.y - origin.y - CHIP_PAD.y,
          backgroundColor: look.bg,
          boxShadow: captureCardShadow(look.edge),
        },
        style,
      ]}
      testID={`drop-chip-${drop.key}`}
    >
      <Text numberOfLines={1} style={[styles.words, { color: look.ink }]}>
        {drop.title}
      </Text>
    </Animated.View>
  );
}

/** Every chip on its way, over the page (the dock's overlay); takes no touches. */
export function DropLayer() {
  const drops = useDrops((s) => s.drops);
  const self = useRef<View>(null);
  // The layer's own place in the window, which the chips' window coordinates are taken from.
  const [origin, setOrigin] = useState({ x: 0, y: 0 });
  const measure = () => void measureInWindow(self.current).then((r) => r && setOrigin({ x: r.x, y: r.y }));
  return (
    <View
      ref={self}
      collapsable={false}
      onLayout={measure}
      pointerEvents="none"
      style={StyleSheet.absoluteFill}
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      testID="drop-layer"
    >
      {drops.map((d) => (
        <DropChip key={d.key} drop={d} origin={origin} />
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  // `.md-chip`: the card's white, a pill, 8 by 14 in, one line.
  chip: {
    position: "absolute",
    maxWidth: CHIP_MAX,
    paddingVertical: CHIP_PAD.y,
    paddingHorizontal: CHIP_PAD.x,
    borderRadius: 999,
  },
  words: { fontFamily: FONTS.regular, fontSize: 17, lineHeight: 22 },
});
