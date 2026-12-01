// Notifications' switch, held under the bar (board v103 `.n-seg`: `position: sticky`, held where the page's top ends,
// with a hairline once rows pass under it, `.n-seg.stuck`). React Native's own sticky header holds a header at the
// scroll view's top edge, which on iOS runs under the translucent large-title bar: there the switch went under the bar
// and the status bar. This one holds it at the collapsed bar's foot instead (`useBarFoot`): it rides under the large
// title as the title collapses, and stays under the small bar from then on.
//
// The list (Timeline.tsx) passes it as its ScrollView's StickyHeaderComponent, inside a HeldTop for the bar's foot. The
// scroll value is the list's native one, so the hold runs on the UI thread with the scroll.
import { getDefaultHeaderHeight } from "expo-router/react-navigation";
import { createContext, useContext, useImperativeHandle, useState, type ReactNode, type Ref } from "react";
// React Native's ScrollView hands its sticky header its own Animated.Value for the scroll, driven natively in the same
// frame as the scroll: only its Animated can follow it there (a Reanimated copy of the offset would lag a frame and the
// held switch would shake), so this one file uses it.
/* eslint-disable no-restricted-imports -- the ScrollView's sticky header API hands over an RN Animated.Value */
import {
  Animated,
  Platform,
  StyleSheet,
  useWindowDimensions,
  type LayoutChangeEvent,
  type ViewProps,
} from "react-native";
/* eslint-enable no-restricted-imports */
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { useInk } from "@/ui/tokens";

/**
 * Where a header held under the bar stays, from the list's top edge: the collapsed bar's foot on iOS, where the list
 * runs under the bar (the large title's inset); on Android, whose bar stands above the list, its top edge.
 */
export const HeldTop = createContext(0);

/** The collapsed navigation bar's foot from the screen's top on iOS (the status bar and the 44 pt bar); 0 elsewhere. */
export function useBarFoot(): number {
  const frame = useWindowDimensions();
  const { top } = useSafeAreaInsets();
  return Platform.OS === "ios" ? getDefaultHeaderHeight(frame, false, top) : 0;
}

/** Held from `held` points of scroll on (where the header's top meets the bar's foot); 0 before. */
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
  const top = useContext(HeldTop);
  const ink = useInk();
  const [y, setY] = useState(0);
  // The ScrollView tells a sticky header where the next one starts, to push it off: there is no next one here.
  useImperativeHandle(ref, () => ({ setNextHeaderY: () => {} }), []);
  // It holds once the list has moved its top as far as the bar's foot.
  const at = y - top;
  return (
    <Animated.View
      nativeID={nativeID}
      collapsable={false}
      onLayout={(e) => {
        setY(e.nativeEvent.layout.y);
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
