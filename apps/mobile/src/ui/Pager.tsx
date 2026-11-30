// One sideways pager (docs/architecture/template-foundation.md section 3, "One pager"): a native paging scroll view
// that follows the finger, each page its own height, the pager easing to the settled page's height over 250 ms
// (`poc.html` fitCal, fitHome). It knows nothing about cards: the cards' `pager` block (renderer/tree/pager.tsx) and
// Home sit on it.
//
// `index` is controlled. A new `index` glides there; a person's swipe lands and calls `onSwipe`, so what a caller sets
// is never mistaken for a swipe. Only the pages by the one on show are drawn. A glide across many draws the others at
// the current page's height.
//
// `position`, when given, says where it is in pages: with the finger while a person drags it and while it glides, and
// on the page in place once it lands, lays out again (a keyboard, a new size) or is asked for another page with no
// glide. A scroll that is neither a drag nor a glide (UIKit clamping the offset as the content's size changes) never
// moves it, so whatever follows it can't be left between pages.
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import {
  StyleSheet,
  View,
  type LayoutChangeEvent,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
  type ScrollView,
} from "react-native";
import { GestureDetector, type NativeGesture } from "react-native-gesture-handler";
import Animated, {
  useAnimatedScrollHandler,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withTiming,
  type SharedValue,
} from "react-native-reanimated";

import { EASE_PAGER } from "./motion";
import { useNoPageSwipe } from "./page-swipe";

/** The height easing: its length and curve (`poc.html` fitCal). */
export const PAGER_EASE_MS = 250;
/** A glide that never reports its end (a thumbnail, a hidden screen) still lands (`poc.html` glide). */
const GLIDE_LANDS_MS = 600;

export type PageInfo = {
  /** On show or next to it: draw it in full. Otherwise draw a placeholder of `height`. */
  near: boolean;
  /** The current page's height, for that placeholder. */
  height: number;
};

export type PagerControls = {
  /** How much the pager is still to grow to reach the page on show. */
  growth: () => number;
};

export type PagerProps = {
  count: number;
  index: number;
  /** A person's swipe landed on another page. */
  onSwipe?: (index: number) => void;
  /** False steps by `index` only (Salary breakdown following the pay month), with no glide and no height easing. */
  swipe?: boolean;
  /** With swipe off, still glide to a new `index` and ease the height: To-do's week, stepped by its ‹ › alone. */
  glide?: boolean;
  /** Pages run this far past the pager's box each side, and pad it back: a card's pages meet its edges. */
  bleed?: number;
  renderPage: (index: number, info: PageInfo) => ReactNode;
  controls?: (controls: PagerControls) => void;
  /** Where it is, in pages (1.5: halfway from the second to the third): see the top of this file. */
  position?: SharedValue<number>;
  /** True while a drag or a glide moves it, for a caller that settles `position` itself when it isn't. */
  moving?: SharedValue<boolean>;
  /**
   * The scroll's own gesture, for something on a page whose drag must win over it: Home's Up next card blocks it
   * (`blocksExternalGesture`), so a sideways drag on the card never pages Home while a drag elsewhere still does.
   */
  gesture?: NativeGesture;
  testID?: string;
};

export function Pager({
  count,
  index,
  onSwipe,
  swipe = true,
  glide = false,
  bleed = 0,
  renderPage,
  controls,
  position,
  moving: movingOut,
  gesture,
  testID,
}: PagerProps) {
  const reduced = useReducedMotion();
  // On an app page that swipes to the next app, a drag here moves this pager, never the page.
  const noPageSwipe = useNoPageSwipe();
  const scroller = useRef<ScrollView>(null);
  const [width, setWidth] = useState(0);
  // The page in place. While a glide runs, `index` is already ahead of it.
  const [settled, setSettled] = useState(index);
  const [shownHeight, setShownHeight] = useState(0);
  const target = useRef(index);
  // Where it opens: the page asked for when the scroll view first draws (an index set before the first layout counts),
  // read once, because a change of `contentOffset` would jump the scroll view.
  const [opensAt, setOpensAt] = useState<number | null>(null);
  const heights = useRef(new Map<number, number>());
  const height = useSharedValue(-1);
  const heightWanted = useRef(-1);
  const dragged = useRef(false);
  const landing = useRef<ReturnType<typeof setTimeout> | null>(null);
  const eases = (swipe || glide) && !reduced;
  // A drag or a glide is under way: only then does `position` follow the scroll.
  const ownMoving = useSharedValue(false);
  const moving = movingOut ?? ownMoving;
  // Gone mid-glide (its landing never comes), it leaves nothing moving.
  useEffect(() => () => moving.set(false), [moving]);
  const standOn = useCallback(
    (at: number) => {
      moving.set(false);
      position?.set(at);
    },
    [moving, position],
  );

  const fit = useCallback(
    (to: number) => {
      if (to === heightWanted.current) return;
      const first = heightWanted.current < 0;
      heightWanted.current = to;
      height.set(first || !eases ? to : withTiming(to, { duration: PAGER_EASE_MS, easing: EASE_PAGER }));
    },
    [height, eases],
  );

  useEffect(() => {
    controls?.({ growth: () => Math.max(0, heightWanted.current - Math.max(0, height.get())) });
  }, [controls, height]);

  const land = useCallback(
    (at: number) => {
      if (landing.current) clearTimeout(landing.current);
      landing.current = null;
      setSettled(at);
      standOn(at);
    },
    [standOn],
  );

  useEffect(
    () => () => {
      if (landing.current) clearTimeout(landing.current);
    },
    [],
  );

  // The caller moved it: glide there. A swipe's own index is already the target.
  useEffect(() => {
    if (index === target.current) return;
    target.current = index;
    const known = heights.current.get(index);
    if (known !== undefined) fit(known);
    if (width === 0 || !eases) standOn(index);
    if (width === 0) return;
    if (eases) moving.set(true);
    scroller.current?.scrollTo({ x: index * width, y: 0, animated: eases });
    if (!eases) return;
    if (landing.current) clearTimeout(landing.current);
    landing.current = setTimeout(() => {
      scroller.current?.scrollTo({ x: index * width, y: 0, animated: false });
      land(index);
    }, GLIDE_LANDS_MS);
  }, [index, width, eases, fit, land, standOn, moving]);

  const onLayout = useCallback((e: LayoutChangeEvent) => {
    setWidth(e.nativeEvent.layout.width);
    setOpensAt((at) => at ?? target.current);
  }, []);

  // Fabric can hand this scroll view a recycled native one, still at the frame of what it last was (Data's full-width
  // grid). It takes `contentOffset` and its content size before its new frame, so on the last page UIKit clamps the
  // offset to the old, wider frame, and nothing sets it again. Once it has its own frame, it goes back to the page on
  // show. Only on a new width: the height easing lays it out on every frame, which mustn't stop a glide or a drag.
  // Laid out again with nothing moving it (a keyboard, a new size): `position` goes back to the page in place.
  const scrollWidth = useRef(0);
  const onScrollLayout = useCallback(
    (e: LayoutChangeEvent) => {
      if (!moving.get()) position?.set(target.current);
      const w = e.nativeEvent.layout.width;
      if (w === scrollWidth.current) return;
      scrollWidth.current = w;
      scroller.current?.scrollTo({ x: target.current * w, y: 0, animated: false });
      standOn(target.current);
    },
    [moving, position, standOn],
  );
  const onScroll = useAnimatedScrollHandler(
    (e) => {
      const w = e.layoutMeasurement.width;
      if (position && moving.get() && w > 0) position.set(e.contentOffset.x / w);
    },
    [position],
  );

  const measure = useCallback(
    (at: number, h: number) => {
      heights.current.set(at, h);
      if (at === target.current) {
        fit(h);
        setShownHeight(h);
      }
    },
    [fit],
  );

  const settle = useCallback(
    (x: number) => {
      if (width === 0) return;
      const at = Math.max(0, Math.min(count - 1, Math.round(x / width)));
      const byFinger = dragged.current;
      dragged.current = false;
      land(at);
      if (!byFinger || at === target.current) return;
      target.current = at;
      const known = heights.current.get(at);
      if (known !== undefined) {
        fit(known);
        setShownHeight(known);
      }
      onSwipe?.(at);
    },
    [count, width, land, fit, onSwipe],
  );

  // A finger on it ends any glide: its safety landing mustn't jump the page under the drag.
  const onScrollBeginDrag = useCallback(() => {
    dragged.current = true;
    moving.set(true);
    if (landing.current) clearTimeout(landing.current);
    landing.current = null;
  }, [moving]);
  // A lift with no speed, right on a page, ends with no momentum to report it.
  const onScrollEndDrag = useCallback(
    (e: NativeSyntheticEvent<NativeScrollEvent>) => {
      const x = e.nativeEvent.contentOffset.x;
      if (width > 0 && Math.abs(x - Math.round(x / width) * width) < 1) settle(x);
    },
    [settle, width],
  );
  const onMomentumScrollEnd = useCallback(
    (e: NativeSyntheticEvent<NativeScrollEvent>) => settle(e.nativeEvent.contentOffset.x),
    [settle],
  );

  const box = useAnimatedStyle(() => (height.get() < 0 ? {} : { height: height.get() }));
  const bleedStyle = bleed ? { marginHorizontal: -bleed } : null;

  // With no glide to wait for, the page in place is simply the one asked for.
  const inPlace = eases && width > 0 ? settled : index;
  const page = (at: number, boxWidth: number | undefined) => (
    <PageBox key={at} at={at} width={boxWidth} bleed={bleed} onHeight={measure}>
      {renderPage(at, { near: Math.abs(at - inPlace) <= 1 || at === index, height: shownHeight })}
    </PageBox>
  );

  return (
    <Animated.View style={[styles.box, bleedStyle, box]} onLayout={onLayout} testID={testID}>
      {width === 0 ? (
        page(index, undefined)
      ) : (
        <Scroll gesture={gesture ?? (swipe ? noPageSwipe : undefined)}>
          <Animated.ScrollView
            ref={scroller as never}
            testID={testID ? `${testID}-scroll` : undefined}
            horizontal
            pagingEnabled
            scrollEnabled={swipe}
            showsHorizontalScrollIndicator={false}
            overScrollMode="never"
            nestedScrollEnabled
            directionalLockEnabled
            contentOffset={{ x: (opensAt ?? index) * width, y: 0 }}
            onLayout={onScrollLayout}
            contentContainerStyle={styles.pages}
            scrollEventThrottle={16}
            onScroll={position ? onScroll : undefined}
            onScrollBeginDrag={onScrollBeginDrag}
            onScrollEndDrag={onScrollEndDrag}
            onMomentumScrollEnd={onMomentumScrollEnd}
          >
            {Array.from({ length: count }, (_, at) => page(at, width))}
          </Animated.ScrollView>
        </Scroll>
      )}
    </Animated.View>
  );
}

/** The pager's scroll view, inside its own gesture's detector when it has one. */
function Scroll({ gesture, children }: { gesture: NativeGesture | undefined; children: ReactNode }) {
  return gesture ? <GestureDetector gesture={gesture}>{children}</GestureDetector> : <>{children}</>;
}

function PageBox({
  at,
  width,
  bleed,
  onHeight,
  children,
}: {
  at: number;
  width: number | undefined;
  bleed: number;
  onHeight: (at: number, height: number) => void;
  children: ReactNode;
}) {
  const onLayout = useCallback(
    (e: LayoutChangeEvent) => onHeight(at, Math.ceil(e.nativeEvent.layout.height)),
    [at, onHeight],
  );
  return (
    <View
      style={[width === undefined ? null : { width }, bleed ? { paddingHorizontal: bleed } : null]}
      onLayout={onLayout}
    >
      {children}
    </View>
  );
}

const styles = StyleSheet.create({
  box: { overflow: "hidden" },
  pages: { alignItems: "flex-start" },
});
