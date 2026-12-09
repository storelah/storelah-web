// A row coming in, with no colour (`poc.html` round 94: r94RowIn, r94Find; store/row-in.ts). Marked new, it opens into
// place: its height grows from 0, so the rows under it move down, and its content fades in and rises 8 pt, 500 ms on M3's
// emphasized curve. Marked found, its content rises 8 pt and fades in from .4 over 420 ms. Once per mark, the first time
// the row shows; under Reduce Motion it is just there. The row's own content is drawn as it is the rest of the time.
import { useEffect, useRef, useState, type ReactNode } from "react";
import { StyleSheet, type LayoutChangeEvent } from "react-native";
import Animated, { useAnimatedStyle, useReducedMotion, useSharedValue, withTiming } from "react-native-reanimated";
import { scheduleOnRN } from "react-native-worklets";

import { useRowIn, useRowInMark, type RowInMark, type RowInPlace } from "@/store/row-in";

import { EASE_EMPHASIZED, FIND, ROW_IN } from "./motion";

export function RowIn({
  id,
  place,
  height,
  children,
  testID,
}: {
  /** The entry the row draws. */
  id: string;
  /** Where it is drawn: each place plays a mark once. */
  place: RowInPlace;
  /** The row's height, when it is fixed (Data's 48 pt rows); else it is measured. */
  height?: number;
  children: ReactNode;
  testID?: string;
}) {
  const mark = useRowInMark(id, place);
  const reduced = useReducedMotion();
  // The mark played (or playing): a later save of the same row plays again.
  const [seen, setSeen] = useState<number | null>(null);
  const [run, setRun] = useState<RowInMark | null>(null);
  if (mark && mark.at !== seen) {
    setSeen(mark.at);
    setRun(reduced ? null : mark);
  }
  // Under Reduce Motion it is just there, and the mark is spent.
  useEffect(() => {
    if (mark && reduced) useRowIn.getState().done(id, place);
  }, [mark, reduced, id, place]);
  if (!run) return children;
  const end = () => {
    setRun(null);
    useRowIn.getState().done(id, place);
  };
  return run.how === "open" ? (
    <OpenIn key={run.at} height={height} onDone={end} testID={testID}>
      {children}
    </OpenIn>
  ) : (
    <RiseIn key={run.at} onDone={end} testID={testID}>
      {children}
    </RiseIn>
  );
}

/** r94RowIn: the height from 0 (clipped), the content from 0 and 8 pt lower. */
function OpenIn({
  height,
  onDone,
  children,
  testID,
}: {
  height?: number;
  onDone: () => void;
  children: ReactNode;
  testID?: string;
}) {
  const shown = useSharedValue(0);
  const tall = useSharedValue(height ?? 0);
  const [measured, setMeasured] = useState(height != null);
  useEffect(() => {
    if (!measured) return;
    shown.set(
      withTiming(1, { duration: ROW_IN.ms, easing: EASE_EMPHASIZED }, (finished) => {
        "worklet";
        if (finished) scheduleOnRN(onDone);
      }),
    );
    // Once, when its height is known.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [measured]);
  const measure = (e: LayoutChangeEvent) => {
    tall.set(e.nativeEvent.layout.height);
    if (!measured) setMeasured(true);
  };
  const box = useAnimatedStyle(() => ({ height: tall.get() * shown.get() }));
  const rise = useAnimatedStyle(() => ({
    opacity: shown.get(),
    transform: [{ translateY: ROW_IN.rise * (1 - shown.get()) }],
  }));
  return (
    <Animated.View style={[styles.clip, box]} testID={testID}>
      <Animated.View
        style={[height == null ? styles.natural : null, rise]}
        onLayout={height == null ? measure : undefined}
      >
        {children}
      </Animated.View>
    </Animated.View>
  );
}

/** r94Find: the content rises 8 pt and fades in from .4. */
function RiseIn({ onDone, children, testID }: { onDone: () => void; children: ReactNode; testID?: string }) {
  const shown = useSharedValue(0);
  useEffect(() => {
    shown.set(
      withTiming(1, { duration: FIND.ms, easing: EASE_EMPHASIZED }, (finished) => {
        "worklet";
        if (finished) scheduleOnRN(onDone);
      }),
    );
    // Once.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const rise = useAnimatedStyle(() => ({
    opacity: FIND.from + (1 - FIND.from) * shown.get(),
    transform: [{ translateY: FIND.rise * (1 - shown.get()) }],
  }));
  return (
    <Animated.View style={rise} testID={testID}>
      {children}
    </Animated.View>
  );
}

/**
 * r94Find for something found in place (Notifications' picked day, `poc.html` nSpotDay): the style that raises it 8 pt
 * and fades it in from .4 over 420 ms each time `seq` comes as a new number; at rest, and under Reduce Motion, it is
 * just there.
 */
export function useFindRise(seq: number | null) {
  const reduced = useReducedMotion();
  const shown = useSharedValue(1);
  // The pick last played: drawn again for it, it stays where it is.
  const played = useRef<number | null>(null);
  useEffect(() => {
    if (seq == null || reduced || played.current === seq) return;
    played.current = seq;
    shown.set(0);
    shown.set(withTiming(1, { duration: FIND.ms, easing: EASE_EMPHASIZED }));
  }, [seq, reduced, shown]);
  return useAnimatedStyle(() => ({
    opacity: FIND.from + (1 - FIND.from) * shown.get(),
    transform: [{ translateY: FIND.rise * (1 - shown.get()) }],
  }));
}

const styles = StyleSheet.create({
  clip: { overflow: "hidden" },
  // Laid out at its own height inside the growing box, so the box knows how tall to grow.
  natural: { position: "absolute", top: 0, left: 0, right: 0 },
});
