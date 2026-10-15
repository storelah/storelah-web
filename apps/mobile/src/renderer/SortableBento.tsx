// The Overview's bento, rearranged by hand (web SortableBento.tsx + ComponentMenu.tsx). The tiles are drawn by the
// Renderer and laid out by Bento; this lets a writable session move and delete them.
//
// Holding a tile (HOLD_MS, so the page still scrolls under a swipe) lifts it and opens its menu where the finger is;
// moving the finger then closes the menu and drags the tile. Its place in the grid shows as a dashed outline, and the
// tile under the finger gets a ring: where it goes when let go. Dropped there, it takes that tile's place in the order
// (the same `arrayMove` as the web's) and the order is saved with PUT /api/apps/:slug/components/order {ids}; the
// cached bundle takes it at once and the old order comes back if the save fails. Unlike the web the other tiles do not
// reflow while dragging: the grid is laid out in rows, and a tile that changes row is a new view.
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
import { haptic } from "@/ui/haptics";
import { SPRING_SETTLE, SPRING_SNAP } from "@/ui/motion";
import { Text } from "@/ui/Text";
import { COLORS, LIFT_SHADOW, RADII, useAppTheme } from "@/ui/tokens";

import { Bento, type BentoTile } from "./Bento";
import { ComponentMenu } from "./ComponentMenu";

/**
 * How long a tile is held before it lifts and its menu opens: web SortableBento's TouchSensor delay and ComponentMenu's
 * long press, both 0.5 s (the apps grid's own hold, EditMode.ts HOLD_MS, is web AppsGrid's 450 ms).
 */
export const HOLD_MS = 500;
/** Movement, in pt, that turns the hold into a drag and closes the menu (web SortableBento's 10 px drag tolerance). */
export const MENU_SLOP = 10;
const LIFT = 0.03;

/** A tile with what its menu says about it. */
export type SortableTile = BentoTile & { title: string; kind: string };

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

type Handlers = {
  /** Picked up, the finger at (x, y) in the window. */
  begin: (id: string, x: number, y: number) => void;
  moved: () => void;
  enter: (id: string | null) => void;
  drop: (id: string, target: string | null) => void;
};

export function SortableBento({
  slug,
  tiles,
  columns,
  onDragging,
}: {
  slug: string;
  tiles: SortableTile[];
  columns?: 2 | 4;
  /** A tile is in the hand (the page stops scrolling under it) or has been let go. */
  onDragging?: (dragging: boolean) => void;
}) {
  const container = useRef<View>(null);
  const views = useRef(new Map<string, View>());
  const rects = useSharedValue<TileRect[]>([]);
  const [drag, setDrag] = useState<{ active: string; target: string | null } | null>(null);
  const [menu, setMenu] = useState<{ id: string; x: number; y: number } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const order = useComponentOrder(slug);
  const remove = useDeleteComponent(slug);
  const ids = useMemo(() => tiles.map((t) => t.id), [tiles]);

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
        if (target) save(moveTo(ids, id, ids.indexOf(target)));
      },
    };
  });
  const handlers = useMemo<Handlers>(
    () => ({
      begin: (id, x, y) => live.current?.begin(id, x, y),
      moved: () => live.current?.moved(),
      enter: (id) => live.current?.enter(id),
      drop: (id, target) => live.current?.drop(id, target),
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
  const menuIndex = menuTile ? ids.indexOf(menuTile.id) : -1;

  const move = (tile: SortableTile, by: -1 | 1) => save(moveTo(ids, tile.id, ids.indexOf(tile.id) + by));

  const deleteTile = async (tile: SortableTile) => {
    setMenu(null);
    const ok = await confirmDestructive(
      `Delete “${tile.title}”?`,
      "It comes off this page. The entries it shows are kept.",
      "Delete",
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
  const onTileAction = (tile: SortableTile, i: number, action: string) => {
    if (action === "delete") return void deleteTile(tile);
    const by = action === "moveEarlier" ? -1 : action === "moveLater" ? 1 : 0;
    if (!by || i + by < 0 || i + by >= ids.length) return;
    move(tile, by);
    AccessibilityInfo.announceForAccessibility(`${tile.title} moved to ${i + by + 1} of ${ids.length}`);
  };

  const wrapped = tiles.map((tile, i) => ({
    ...tile,
    node: (
      <SortTile
        id={tile.id}
        index={i}
        label={`${tile.title}, ${tile.kind}`}
        actions={tileActions(i, ids.length)}
        onAction={(action) => onTileAction(tile, i, action)}
        active={drag?.active === tile.id}
        target={drag?.target === tile.id}
        rects={rects}
        handlers={handlers}
        register={register}
      >
        {tile.node}
      </SortTile>
    ),
  }));

  return (
    <View>
      <View ref={container} collapsable={false}>
        <Bento tiles={wrapped} columns={columns} raised={drag?.active ?? null} />
      </View>
      {menu && menuTile ? (
        <ComponentMenu
          id={menuTile.id}
          title={menuTile.title}
          kind={menuTile.kind}
          at={menu}
          canMoveEarlier={menuIndex > 0}
          canMoveLater={menuIndex < ids.length - 1}
          onMove={(by) => {
            setMenu(null);
            move(menuTile, by);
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

/** The menu's choices for the tile at `index` of `count`, as accessibility actions: only the moves it can make. */
export function tileActions(index: number, count: number): AccessibilityActionInfo[] {
  return [...(index > 0 ? [MOVE_EARLIER] : []), ...(index < count - 1 ? [MOVE_LATER] : []), DELETE];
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
  handlers: Handlers;
  register: (id: string, view: View | null) => void;
  children: ReactNode;
}) {
  const theme = useAppTheme();
  const reduced = useReducedMotion();
  const x = useSharedValue(0);
  const y = useSharedValue(0);
  const lift = useSharedValue(0);
  const moved = useSharedValue(false);
  const over = useSharedValue<string | null>(null);
  const ref = useCallback((view: View | null) => register(id, view), [id, register]);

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
          const hit = tileAt(all, self.x + e.x, self.y + e.y, id);
          if (hit !== over.get()) {
            over.set(hit);
            scheduleOnRN(handlers.enter, hit);
          }
        })
        .onEnd((e, success) => {
          const hit = success ? over.get() : null;
          lift.set(withSpring(0, SPRING_SETTLE));
          // Dropped on a tile, it is drawn in its new place on the next render (and its offset reset there);
          // anywhere else it springs home with the flick.
          if (!hit) {
            x.set(withSpring(0, { ...SPRING_SNAP, velocity: e.velocityX }));
            y.set(withSpring(0, { ...SPRING_SNAP, velocity: e.velocityY }));
          }
          scheduleOnRN(handlers.drop, id, hit);
        }),
    [id, handlers, rects, reduced, x, y, lift, moved, over],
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
        {active ? <View pointerEvents="none" style={styles.outline} /> : null}
        <Animated.View style={[styles.content, active && styles.lifted, animated]}>{children}</Animated.View>
        {target ? (
          <View
            pointerEvents="none"
            testID={`drop-target-${id}`}
            style={[styles.ring, { borderColor: theme.accent }]}
          />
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
    borderColor: COLORS.lineStrong,
    backgroundColor: COLORS.surface,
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
