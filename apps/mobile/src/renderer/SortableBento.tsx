// The Overview's bento, rearranged by hand (web SortableBento.tsx + ComponentMenu.tsx). The tiles are drawn by the
// Renderer and laid out by Bento (or, on a page of template widgets, stacked full width: `stack`); this lets a
// writable session move and delete them.
//
// Holding a tile (HOLD_MS, so the page still scrolls under a swipe) lifts it and opens its menu where the finger is;
// moving the finger then closes the menu and drags the tile. Its place in the grid shows as a dashed outline, and the
// tile under the finger gets a ring: where it goes when let go. Dropped there, it takes that tile's place in the order
// (the same `arrayMove` as the web's, as the page then draws it) and the order is saved with
// PUT /api/apps/:slug/components/order {ids}; the cached bundle takes it at once and the old order comes back if the
// save fails. Unlike the web the other tiles do not reflow while dragging: the grid is laid out in rows, and a tile
// that changes row is a new view.
//
// The page draws its own arrangement of the saved order (`arrange`, Renderer's arrangeOverview: filter chips stay just
// above the first card they narrow), so some moves would draw nothing new: a card dropped on its own chips comes
// straight back. Only the tiles a drop really moves it past get the ring, the menu and VoiceOver offer only the moves
// that change the page, and a drop that changes nothing springs the tile home.
//
// VoiceOver and TalkBack reach the same choices as actions on each tile ("Move Earlier", "Move Later", "Delete"), on
// an element that spans the tile ahead of its own content, which stays as it is.
//
// Motion (MOTION.md): lift and ring are feedback, the spring home is spatial; transform and opacity on the UI thread,
// crossing to React only when the finger passes the menu slop, enters another tile, or lets go.
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import {
  AccessibilityInfo,
  BackHandler,
  StyleSheet,
  View,
  type AccessibilityActionEvent,
  type AccessibilityActionInfo,
} from "react-native";
import { Gesture, GestureDetector } from "react-native-gesture-handler";
import Animated, {
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withSpring,
  type SharedValue,
} from "react-native-reanimated";
import { scheduleOnRN } from "react-native-worklets";

import { ApiFailure } from "@/lib/api/client";
import { useComponentOrder, useDeleteComponent } from "@/lib/api/queries/components";
import { confirmDestructive } from "@/ui/alerts";
import { label } from "@/ui/copy";
import { haptic } from "@/ui/haptics";
import { SPRING_SETTLE, SPRING_SNAP } from "@/ui/motion";
import { Text } from "@/ui/Text";
import { LIFT_SHADOW, RADII, accentShows, useAppTheme, useTheme, useThemedStyles, type ThemeLook } from "@/ui/tokens";

import { Bento, Stack, type BentoTile } from "./Bento";
import { ComponentMenu } from "./ComponentMenu";

/**
 * How long a tile is held before it lifts and its menu opens: web SortableBento's TouchSensor delay and ComponentMenu's
 * long press, both 0.5 s.
 */
export const HOLD_MS = 500;
/** Movement, in pt, that turns the hold into a drag and closes the menu (web SortableBento's 10 px drag tolerance). */
export const MENU_SLOP = 10;
const LIFT = 0.03;

/** A tile with what its menu says about it. */
export type SortableTile = BentoTile & { title: string; kind: string };

/** The order the page draws for a saved order; by default the order itself. */
export type Arrange = (ids: readonly string[]) => string[];
const AS_IS: Arrange = (ids) => [...ids];

/** A tile's box in the grid's coordinates. */
export type TileRect = { id: string; x: number; y: number; width: number; height: number };

/** The tile (other than `except`) under a point in the grid's coordinates. A worklet: the drag asks as it moves. */
export function tileAt(rects: readonly TileRect[], x: number, y: number, except: string): string | null {
  "worklet";
  for (const r of rects) {
    if (r.id !== except && x >= r.x && x <= r.x + r.width && y >= r.y && y <= r.y + r.height) return r.id;
  }
  return null;
}

/** `ids` with `id` moved to index `to` (dnd-kit's arrayMove, which the web's drag uses). */
export function moveTo(ids: readonly string[], id: string, to: number): string[] {
  const from = ids.indexOf(id);
  if (from < 0 || to < 0 || to >= ids.length || from === to) return [...ids];
  const next = [...ids];
  next.splice(from, 1);
  next.splice(to, 0, id);
  return next;
}

/**
 * The order to save when `id` is dropped at index `to` of the drawn order `ids`, as the page will draw it, or null when
 * that drawing leaves the tile where it was (a card dropped on its own filter chips).
 */
export function placed(ids: readonly string[], id: string, to: number, arrange: Arrange = AS_IS): string[] | null {
  const next = arrange(moveTo(ids, id, to));
  return next.indexOf(id) === ids.indexOf(id) ? null : next;
}

/**
 * The order after "Move Earlier" (-1) or "Move Later" (1): the nearest place in that direction that really moves the
 * tile on the page, or null when there is none.
 */
export function stepped(ids: readonly string[], id: string, by: -1 | 1, arrange: Arrange = AS_IS): string[] | null {
  const from = ids.indexOf(id);
  if (from < 0) return null;
  for (let to = from + by; to >= 0 && to < ids.length; to += by) {
    const next = placed(ids, id, to, arrange);
    if (next && Math.sign(next.indexOf(id) - from) === by) return next;
  }
  return null;
}

type Handlers = {
  /** Picked up, the finger at (x, y) in the window. */
  begin: (id: string, x: number, y: number) => void;
  moved: () => void;
  enter: (id: string | null) => void;
  /** Let go over `target` (or nowhere): whether that moved the tile, which is then drawn in its new place. */
  drop: (id: string, target: string | null) => boolean;
};

export function SortableBento({
  slug,
  tiles,
  columns,
  arrange = AS_IS,
  onDragging,
  stack,
}: {
  slug: string;
  tiles: SortableTile[];
  columns?: 2 | 4;
  /** A widget page's column (Renderer stacksCards): the tiles stacked full width, `gap` apart, instead of the bento. */
  stack?: { gap: number };
  /** How the page draws a saved order (Renderer: arrangeOverview's chips-first rule). */
  arrange?: Arrange;
  /** A tile is in the hand (the page stops scrolling under it) or has been let go. */
  onDragging?: (dragging: boolean) => void;
}) {
  const container = useRef<View>(null);
  const views = useRef(new Map<string, View>());
  const rects = useSharedValue<TileRect[]>([]);
  /** For each tile, the tiles it can be dropped on: those a drop there really moves it to. */
  const targets = useSharedValue<Record<string, string[]>>({});
  const [drag, setDrag] = useState<{ active: string; target: string | null } | null>(null);
  const [menu, setMenu] = useState<{ id: string; x: number; y: number } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const order = useComponentOrder(slug);
  const remove = useDeleteComponent(slug);
  const ids = useMemo(() => tiles.map((t) => t.id), [tiles]);
  const droppable = useMemo(
    () => Object.fromEntries(ids.map((id) => [id, ids.filter((t, to) => t !== id && placed(ids, id, to, arrange))])),
    [ids, arrange],
  );
  // Ready before any gesture reads it: the drag's hit test runs on the UI thread.
  useLayoutEffect(() => targets.set(droppable), [droppable, targets]);

  /** Every tile's box in the grid, for the drag's hit test and the menu's place. */
  const measure = useCallback(() => {
    const host = container.current;
    const found = new Map<string, TileRect>();
    if (!host) return found;
    views.current.forEach((view, id) => {
      view.measureLayout(
        host,
        (x, y, w, h) => {
          found.set(id, { id, x, y, width: w, height: h });
          rects.set([...found.values()]);
        },
        () => {},
      );
    });
    return found;
  }, [rects]);

  const save = useCallback(
    (next: string[]) => {
      if (next.join() === ids.join()) return;
      setError(null);
      order.mutate(next, {
        onError: () => {
          haptic.error();
          setError("The new order could not be saved.");
        },
      });
    },
    [ids, order],
  );

  // The gestures call these through stable wrappers, so a tile's gesture is built once.
  const live = useRef<Handlers | null>(null);
  useLayoutEffect(() => {
    live.current = {
      begin: (id, x, y) => {
        measure();
        haptic.light();
        setDrag({ active: id, target: null });
        setMenu({ id, x, y });
        onDragging?.(true);
      },
      moved: () => setMenu(null),
      enter: (target) => {
        if (target) haptic.selection();
        setDrag((d) => (d ? { ...d, target } : d));
      },
      drop: (id, target) => {
        setDrag(null);
        onDragging?.(false);
        const next = target ? placed(ids, id, ids.indexOf(target), arrange) : null;
        if (next) save(next);
        return next !== null;
      },
    };
  });
  const handlers = useMemo<Handlers>(
    () => ({
      begin: (id, x, y) => live.current?.begin(id, x, y),
      moved: () => live.current?.moved(),
      enter: (id) => live.current?.enter(id),
      drop: (id, target) => live.current?.drop(id, target) ?? false,
    }),
    [],
  );

  const register = useCallback((id: string, view: View | null) => {
    if (view) views.current.set(id, view);
    else views.current.delete(id);
  }, []);

  // Android's back closes the menu first.
  useEffect(() => {
    if (!menu) return;
    const sub = BackHandler.addEventListener("hardwareBackPress", () => {
      setMenu(null);
      return true;
    });
    return () => sub.remove();
  }, [menu]);

  // A page that goes away mid-drag must not leave its scroll view locked.
  useEffect(() => () => onDragging?.(false), [onDragging]);

  const menuTile = menu ? tiles.find((t) => t.id === menu.id) : undefined;
  const steps = (id: string) => ({ earlier: stepped(ids, id, -1, arrange), later: stepped(ids, id, 1, arrange) });
  const menuSteps = menuTile ? steps(menuTile.id) : null;

  const deleteTile = async (tile: SortableTile) => {
    setMenu(null);
    const ok = await confirmDestructive(
      label`Delete “${tile.title}”?`,
      "It comes off this page. The entries it shows are kept.",
      "Delete",
      { verbatim: true },
    );
    if (!ok) return;
    setError(null);
    remove.mutate(tile.id, {
      onSuccess: () => {
        haptic.success();
        AccessibilityInfo.announceForAccessibility(`${tile.title} deleted`);
      },
      onError: (e) => {
        haptic.error();
        setError(
          `“${tile.title}” was not deleted. ${e instanceof ApiFailure ? e.message : "Check your connection, then try again."}`,
        );
      },
    });
  };

  // VoiceOver's and TalkBack's way to the menu's choices, said back once done (the tile keeps their focus).
  const onTileAction = (tile: SortableTile, action: string) => {
    if (action === "delete") return void deleteTile(tile);
    const { earlier, later } = steps(tile.id);
    const next = action === "moveEarlier" ? earlier : action === "moveLater" ? later : null;
    if (!next) return;
    save(next);
    AccessibilityInfo.announceForAccessibility(`${tile.title} moved to ${next.indexOf(tile.id) + 1} of ${ids.length}`);
  };

  const wrapped = tiles.map((tile, i) => {
    const { earlier, later } = steps(tile.id);
    return {
      ...tile,
      node: (
        <SortTile
          id={tile.id}
          index={i}
          label={`${tile.title}, ${tile.kind}`}
          actions={tileActions(earlier !== null, later !== null)}
          onAction={(action) => onTileAction(tile, action)}
          active={drag?.active === tile.id}
          target={drag?.target === tile.id}
          rects={rects}
          targets={targets}
          handlers={handlers}
          register={register}
        >
          {tile.node}
        </SortTile>
      ),
    };
  });

  return (
    <View>
      <View ref={container} collapsable={false}>
        {stack ? (
          <Stack tiles={wrapped} gap={stack.gap} raised={drag?.active ?? null} />
        ) : (
          <Bento tiles={wrapped} columns={columns} raised={drag?.active ?? null} />
        )}
      </View>
      {menu && menuTile ? (
        <ComponentMenu
          id={menuTile.id}
          title={menuTile.title}
          kind={menuTile.kind}
          at={menu}
          canMoveEarlier={menuSteps?.earlier != null}
          canMoveLater={menuSteps?.later != null}
          onMove={(by) => {
            setMenu(null);
            const next = by < 0 ? menuSteps?.earlier : menuSteps?.later;
            if (next) save(next);
          }}
          onDelete={() => void deleteTile(menuTile)}
          onClose={() => setMenu(null)}
        />
      ) : null}
      {error ? (
        <Text variant="caption" tone="bad" accessibilityRole="alert" testID="bento-error" style={styles.error}>
          {error}
        </Text>
      ) : null}
    </View>
  );
}

const MOVE_EARLIER: AccessibilityActionInfo = { name: "moveEarlier", label: "Move Earlier" };
const MOVE_LATER: AccessibilityActionInfo = { name: "moveLater", label: "Move Later" };
const DELETE: AccessibilityActionInfo = { name: "delete", label: "Delete" };

/** The menu's choices for a tile, as accessibility actions: only the moves it can make. */
export function tileActions(earlier: boolean, later: boolean): AccessibilityActionInfo[] {
  return [...(earlier ? [MOVE_EARLIER] : []), ...(later ? [MOVE_LATER] : []), DELETE];
}

function SortTile({
  id,
  index,
  label,
  actions,
  onAction,
  active,
  target,
  rects,
  targets,
  handlers,
  register,
  children,
}: {
  id: string;
  index: number;
  /** What VoiceOver calls the tile ("Volume, Chart"). */
  label: string;
  actions: AccessibilityActionInfo[];
  onAction: (action: string) => void;
  active: boolean;
  target: boolean;
  rects: SharedValue<TileRect[]>;
  targets: SharedValue<Record<string, string[]>>;
  handlers: Handlers;
  register: (id: string, view: View | null) => void;
  children: ReactNode;
}) {
  const theme = useAppTheme();
  const page = useTheme();
  const themed = useThemedStyles(makeThemed);
  // The accent, or the page's ink where the accent would vanish (the default near-black on the dark page).
  const ring = accentShows(theme, page.ink.bg) ? theme.accent : page.ink.ink;
  const reduced = useReducedMotion();
  const x = useSharedValue(0);
  const y = useSharedValue(0);
  const lift = useSharedValue(0);
  const moved = useSharedValue(false);
  const over = useSharedValue<string | null>(null);
  const ref = useCallback((view: View | null) => register(id, view), [id, register]);
  // Let go over a tile: drawn in its new place on the next render (its offset reset there), or, when the drop moved
  // nothing after all, sprung home from where it was let go.
  const dropped = useCallback(
    (target: string | null) => {
      if (handlers.drop(id, target) || !target) return;
      x.set(withSpring(0, SPRING_SNAP));
      y.set(withSpring(0, SPRING_SNAP));
    },
    [handlers, id, x, y],
  );

  const pan = useMemo(
    () =>
      Gesture.Pan()
        .activateAfterLongPress(HOLD_MS)
        .withTestId(`tile-drag-${id}`)
        .onStart((e) => {
          moved.set(false);
          over.set(null);
          if (!reduced) lift.set(withSpring(1, SPRING_SETTLE));
          scheduleOnRN(handlers.begin, id, e.absoluteX, e.absoluteY);
        })
        .onUpdate((e) => {
          x.set(e.translationX);
          y.set(e.translationY);
          if (!moved.get()) {
            if (Math.hypot(e.translationX, e.translationY) <= MENU_SLOP) return;
            moved.set(true);
            scheduleOnRN(handlers.moved);
          }
          // The finger in the grid's coordinates: this tile's box (where its slot is) plus the point in the slot.
          const all = rects.get();
          const self = all.find((r) => r.id === id);
          if (!self) return;
          const allowed = targets.get()[id] ?? [];
          const hit = tileAt(
            all.filter((r) => allowed.includes(r.id)),
            self.x + e.x,
            self.y + e.y,
            id,
          );
          if (hit !== over.get()) {
            over.set(hit);
            scheduleOnRN(handlers.enter, hit);
          }
        })
        .onEnd((e, success) => {
          const hit = success ? over.get() : null;
          lift.set(withSpring(0, SPRING_SETTLE));
          // Dropped anywhere but a tile, it springs home with the flick (`dropped` handles a drop on one).
          if (!hit) {
            x.set(withSpring(0, { ...SPRING_SNAP, velocity: e.velocityX }));
            y.set(withSpring(0, { ...SPRING_SNAP, velocity: e.velocityY }));
          }
          scheduleOnRN(dropped, hit);
        }),
    [id, handlers, dropped, rects, targets, reduced, x, y, lift, moved, over],
  );

  // In its new place in the order, the tile sits in its slot again.
  useLayoutEffect(() => {
    x.set(0);
    y.set(0);
  }, [index, x, y]);

  const animated = useAnimatedStyle(() => ({
    transform: [{ translateX: x.get() }, { translateY: y.get() }, { scale: 1 + LIFT * lift.get() }],
  }));

  return (
    <GestureDetector gesture={pan}>
      <View ref={ref} collapsable={false} testID={`sortable-${id}`} style={styles.slot}>
        {/* The tile as one element for VoiceOver and TalkBack, first in their order, carrying the menu's choices;
            behind the content, so a finger (and the content's own elements) still reach what is drawn on top. */}
        <View
          accessible
          accessibilityLabel={label}
          accessibilityActions={actions}
          onAccessibilityAction={(e: AccessibilityActionEvent) => onAction(e.nativeEvent.actionName)}
          pointerEvents="none"
          testID={`tile-actions-${id}`}
          style={StyleSheet.absoluteFill}
        />
        {active ? <View pointerEvents="none" style={[styles.outline, themed.outline]} /> : null}
        <Animated.View style={[styles.content, active && styles.lifted, animated]}>{children}</Animated.View>
        {target ? (
          <View pointerEvents="none" testID={`drop-target-${id}`} style={[styles.ring, { borderColor: ring }]} />
        ) : null}
      </View>
    </GestureDetector>
  );
}

const styles = StyleSheet.create({
  // Grow, not flex: 1, so a tile in a row of auto height keeps its content's height (flex-basis 0 would collapse it).
  slot: { flexGrow: 1 },
  content: { flexGrow: 1 },
  lifted: { borderRadius: RADII.lg, borderCurve: "continuous", boxShadow: LIFT_SHADOW },
  outline: {
    position: "absolute",
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    borderRadius: RADII.lg,
    borderCurve: "continuous",
    borderWidth: 2,
    borderStyle: "dashed",
  },
  ring: {
    position: "absolute",
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    margin: -4,
    borderRadius: RADII.lg + 4,
    borderCurve: "continuous",
    borderWidth: 2,
  },
  error: { textAlign: "center", marginTop: 12 },
});

// The dashed slot a lifted tile leaves, in the app's scheme: the page's strong hairline on its soft grey.
const makeThemed = (t: ThemeLook) =>
  StyleSheet.create({ outline: { borderColor: t.ink.lineStrong, backgroundColor: t.ink.surface } });
