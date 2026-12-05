// Notifications' switch, held at the page's top (board v103 `.n-seg`: `position: sticky`, held where the page's top
// ends, with a hairline once rows pass under it, `.n-seg.stuck`). Since round 93 the page has no native bar: the list
// starts under the status bar, and the switch is held at its top edge once the title has scrolled away.
//
// The list (Timeline.tsx) passes it as its ScrollView's StickyHeaderComponent. The scroll value is the list's native
// one, so the hold runs on the UI thread with the scroll.
import { useImperativeHandle, useState, type ReactNode, type Ref } from "react";
// React Native's ScrollView hands its sticky header its own Animated.Value for the scroll, driven natively in the same
// frame as the scroll: only its Animated can follow it there (a Reanimated copy of the offset would lag a frame and the
// held switch would shake), so this one file uses it.
/* eslint-disable no-restricted-imports -- the ScrollView's sticky header API hands over an RN Animated.Value */
import { Animated, StyleSheet, type LayoutChangeEvent, type ViewProps } from "react-native";
/* eslint-enable no-restricted-imports */

import { useInk } from "@/ui/tokens";

/** Held from `at` points of scroll on (where the header's top meets the list's top edge); 0 before. */
export function heldShift(scroll: Animated.Value, at: number) {
  return scroll.interpolate({
    inputRange: [at, at + 1],
    outputRange: [0, 1],
    extrapolateLeft: "clamp",
    extrapolateRight: "extend",
  });
}

/** The hairline at its foot: none at rest, there once rows pass under it. */
export function heldLine(scroll: Animated.Value, at: number) {
  return scroll.interpolate({ inputRange: [at, at + 1], outputRange: [0, 1], extrapolate: "clamp" });
}

/** The props React Native's ScrollView gives its StickyHeaderComponent (those used here). */
type StickyProps = {
  children?: ReactNode;
  onLayout: (e: LayoutChangeEvent) => void;
  scrollAnimatedValue: Animated.Value;
  nativeID?: ViewProps["nativeID"];
  ref?: Ref<{ setNextHeaderY: (y: number) => void }>;
};

export function HeldUnderBar({ children, onLayout, scrollAnimatedValue, nativeID, ref }: StickyProps) {
  const ink = useInk();
  const [at, setAt] = useState(0);
  // The ScrollView tells a sticky header where the next one starts, to push it off: there is no next one here.
  useImperativeHandle(ref, () => ({ setNextHeaderY: () => {} }), []);
  // It holds once the list has moved it up to the list's top edge.
  return (
    <Animated.View
      nativeID={nativeID}
      collapsable={false}
      onLayout={(e) => {
        setAt(e.nativeEvent.layout.y);
        onLayout(e);
      }}
      style={[styles.held, { transform: [{ translateY: heldShift(scrollAnimatedValue, at) }] }]}
      testID="notifications-held"
    >
      {children}
      <Animated.View
        pointerEvents="none"
        style={[styles.line, { backgroundColor: ink.line, opacity: heldLine(scrollAnimatedValue, at) }]}
        testID="notifications-held-line"
      />
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  // Over the rows it holds above, as React Native's own sticky header.
  held: { zIndex: 10 },
  // `.n-seg.stuck`'s border: 1 pt in the page's line, at the switch's foot.
  line: { position: "absolute", left: 0, right: 0, bottom: 0, height: 1 },
});
