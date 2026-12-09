// Where an app page's Overview is scrolled to, kept per app (store/home.ts `useScrollAnchors`) by the card at the top:
// opened from Home's sheet the page comes up on the card the sheet was showing, at the height the sheet showed it
// (just under the date, where the glance's top is on Home); scrolled and left, it comes back there next time, and
// Home's sheet follows it too. The tiles say where they are through a TileRegistry (renderer/tile-registry.ts).
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { LayoutChangeEvent, NativeScrollEvent, NativeSyntheticEvent, View } from "react-native";
import { useReducedMotion } from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { anchorAt, SHEET_GLANCE_TOP, type CardBox } from "@/features/home/layout";
import type { TileRegistry } from "@/renderer/tile-registry";
import { scrollAnchorOf, useScrollAnchors } from "@/store/home";

/** How long after the page opens a late layout (the cards' data landing) still moves it to its anchor. */
const RESTORE_MS = 1500;
/** The header bar's height under the status bar, on the iOS the app builds for. */
const BAR_HEIGHT = 54;
/** A card a tap scrolled to sits this far under the bar (`poc.html` seeDay). */
const UNDER_BAR = 8;
/** A card's foot a tap brought into view sits this far above the page's bottom, clear of the floating bar (`poc.html` showCalFoot). */
const FOOT_CLEARANCE = 100;
/** A block brought into view keeps its top at least this far under the page's top (`poc.html` tdShowBelow). */
const KEEP_TOP = 120;

/**
 * The scroll offset that brings a card's top to just under the bar. A fixed app draws its own bar over a page whose
 * scroll view starts at the bar's foot, with no inset from the native header: the card goes UNDER_BAR under the bar.
 * Otherwise the native header's automatic inset puts it under the status bar and the header.
 */
export function cardScrollY(boxY: number, frameY: number, top: number, fixed: boolean): number {
  return fixed ? boxY - UNDER_BAR : frameY + boxY - (top + BAR_HEIGHT + UNDER_BAR);
}

/**
 * How far a page is scrolled, from where its content and frame are on screen. A fixed app's scroll view starts its own
 * bar's height (`pad`) down the frame with no inset from the native header, so at rest its content starts that far
 * down. Elsewhere the native header's inset is part of the scroll offset, and `pad` is 0.
 */
export const pageOffset = (hostY: number, frameY: number, pad: number): number => frameY + pad - hostY;

type Scrollable = {
  scrollTo: (to: { y: number; animated?: boolean }) => void;
  scrollToEnd: (options?: { animated?: boolean }) => void;
};

/** Measures a view against another, as a promise (null when it cannot be measured). */
function boxOf(view: View, host: View): Promise<{ y: number; height: number } | null> {
  return new Promise((resolve) => {
    view.measureLayout(
      host,
      (_x, y, _w, height) => resolve({ y, height }),
      () => resolve(null),
    );
  });
}

function windowY(view: View): Promise<number> {
  return new Promise((resolve) => view.measureInWindow((_x, y) => resolve(y)));
}

/**
 * The page's side of the anchor. `enabled` is the Overview being shown. Hand `frame` to a view around the scroll
 * view, `content` to the view that holds everything scrolled, `registry` to the tiles (TileRegistryContext), and the
 * handlers to the scroll view. `pad` is how far a fixed app's page is padded under its own bar, and 0 on any other.
 */
export function useScrollAnchor(slug: string, enabled: boolean, pad = 0) {
  const fixed = pad > 0;
  const { top } = useSafeAreaInsets();
  const reduced = useReducedMotion();
  // The glance's top on Home: under the status bar, the sheet's date and the step above the glance.
  const line = top + SHEET_GLANCE_TOP;
  const registry = useMemo<TileRegistry>(() => new Map(), []);
  const frame = useRef<View>(null);
  const content = useRef<View>(null);
  const scroll = useRef<Scrollable>(null);
  // Read once, as the page opens: later writes are this page's own.
  const [opened] = useState(() => scrollAnchorOf(slug));
  const anchor = useRef(opened);
  const restoring = useRef(enabled && !!opened);
  // A page that always opens at its top (To-do's) learns so once its bundle is here: the anchor isn't restored then.
  const on = useRef(enabled);
  useEffect(() => {
    on.current = enabled;
  }, [enabled]);
  const sizes = useRef({ content: 0, view: 0 });
  const setAnchor = useScrollAnchors((s) => s.setAnchor);

  useEffect(() => {
    if (!restoring.current) return;
    const timer = setTimeout(() => (restoring.current = false), RESTORE_MS);
    return () => clearTimeout(timer);
  }, []);

  const restore = useCallback(async () => {
    const a = anchor.current;
    const tile = a ? registry.get(a.id) : undefined;
    const host = content.current;
    const outer = frame.current;
    if (!restoring.current || !on.current || !a || !tile || !host || !outer) return;
    const [box, hostY, frameY] = await Promise.all([boxOf(tile, host), windowY(host), windowY(outer)]);
    if (!box || !restoring.current) return;
    // The content's top is at hostY on screen: scrolled by `offset`. The anchor's point goes up to the line; never past
    // the end of the page.
    const offset = pageOffset(hostY, frameY, pad);
    const end = Math.max(0, sizes.current.content - sizes.current.view);
    const target = Math.min(end, offset + hostY + box.y + a.frac * box.height - line);
    if (target > offset + 0.5) scroll.current?.scrollTo({ y: target, animated: false });
  }, [registry, line, pad]);

  /** Where the page came to rest: the card at the line, or nothing at the top (above the first card). */
  const save = useCallback(async () => {
    const host = content.current;
    if (!enabled || !host) return;
    const hostY = await windowY(host);
    const measured = await Promise.all(
      [...registry.entries()].map(async ([id, view]) => {
        const box = await boxOf(view, host);
        return box ? { id, ...box } : null;
      }),
    );
    const boxes = measured.filter((b): b is CardBox => b != null);
    const at = line - hostY;
    const first = Math.min(...boxes.map((b) => b.y));
    setAnchor(slug, boxes.length === 0 || at <= first ? null : anchorAt(boxes, at));
  }, [enabled, registry, line, setAnchor, slug]);

  const onContentSizeChange = useCallback(
    (_w: number, h: number) => {
      sizes.current.content = h;
      void restore();
    },
    [restore],
  );
  const onLayout = useCallback(
    (e: LayoutChangeEvent) => {
      sizes.current.view = e.nativeEvent.layout.height;
      void restore();
    },
    [restore],
  );
  const onScrollBeginDrag = useCallback(() => {
    restoring.current = false;
  }, []);
  const onScrollEnd = useCallback(
    (_e?: NativeSyntheticEvent<NativeScrollEvent>) => {
      void save();
    },
    [save],
  );

  /** A card's tap: brings another card's top (or the point `from` down it) to just under the bar. */
  const toCard = useCallback(
    async (id: string, from = 0) => {
      const tile = registry.get(id);
      const host = content.current;
      const outer = frame.current;
      if (!tile || !host || !outer) return;
      restoring.current = false;
      const [box, frameY] = await Promise.all([boxOf(tile, host), windowY(outer)]);
      if (box) scroll.current?.scrollTo({ y: cardScrollY(box.y + from, frameY, top, fixed), animated: !reduced });
    },
    [registry, top, fixed, reduced],
  );

  /** A card's tap: brings its foot into view, allowing for what it's about to grow by. Does nothing when it's in view. */
  const showFoot = useCallback(
    async (id: string, grow: number) => {
      const tile = registry.get(id);
      const host = content.current;
      const outer = frame.current;
      if (!tile || !host || !outer) return;
      const [box, hostY, frameY] = await Promise.all([boxOf(tile, host), windowY(host), windowY(outer)]);
      if (!box) return;
      const foot = hostY + box.y + box.height + grow;
      const limit = frameY + pad + sizes.current.view - FOOT_CLEARANCE;
      if (foot > limit)
        scroll.current?.scrollTo({ y: pageOffset(hostY, frameY, pad) + foot - limit, animated: !reduced });
    },
    [registry, reduced, pad],
  );

  const toEnd = useCallback(() => scroll.current?.scrollToEnd({ animated: !reduced }), [reduced]);

  /** A block opened in place: its foot above the floating bar, never its top past KEEP_TOP. Nothing when it's in view. */
  const showBelow = useCallback(
    async (view: View, grow: number) => {
      const host = content.current;
      const outer = frame.current;
      if (!host || !outer) return;
      const [box, hostY, frameY] = await Promise.all([boxOf(view, host), windowY(host), windowY(outer)]);
      if (!box) return;
      const top = hostY + box.y;
      const limit = frameY + pad + sizes.current.view - FOOT_CLEARANCE;
      const by = Math.min(top + box.height + grow - limit, top - (frameY + KEEP_TOP));
      if (by > 0) scroll.current?.scrollTo({ y: pageOffset(hostY, frameY, pad) + by, animated: !reduced });
    },
    [reduced, pad],
  );

  return {
    registry,
    frame,
    content,
    scroll,
    onContentSizeChange,
    onLayout,
    onScrollBeginDrag,
    onScrollEnd,
    toCard,
    showFoot,
    toEnd,
    showBelow,
  };
}
