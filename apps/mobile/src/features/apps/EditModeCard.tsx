// One app in the grid with edit mode on it (web AppsGrid.tsx): hold the card and the grid starts to shake, the card
// lifts and its menu opens beside it; moving the held finger closes the menu and drags the card, and dropping it on the
// trash asks to delete the app. In edit mode any card is picked up after a short hold (a swipe still scrolls), its ×
// badge asks to delete it, and a tap opens its name and icon sheet. VoiceOver and TalkBack get the same choices as
// actions on the card, and the Done button ends it all.
//
// Motion (MOTION.md): the shake is state (the grid can be changed now), the lift and the trash shrink are feedback, the
// spring home is spatial. Transform and opacity only, on the UI thread; the drag crosses to React only when it passes
// a threshold (the menu slop, the trash's edge) or ends. Under Reduce Motion nothing shakes or scales: the badges and
// the trash bar say the grid is editable, and the card over the trash dims.
import { memo, useEffect, useMemo, useRef, useState, type RefObject } from "react";
import { StyleSheet, View } from "react-native";
import { Gesture, GestureDetector } from "react-native-gesture-handler";
import Animated, {
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withDelay,
  withRepeat,
  withSequence,
  withSpring,
  withTiming,
  type SharedValue,
} from "react-native-reanimated";
import { scheduleOnRN } from "react-native-worklets";

import { Icon } from "@/ui/Icon";
import { FloatingMenu, type WindowRect } from "@/ui/Menu";
import { EASE_IN_OUT, EASE_OUT, QUICK_FADE_IN, QUICK_FADE_OUT, SPRING_SETTLE, SPRING_SNAP } from "@/ui/motion";
import { PressableScale, type PressAction } from "@/ui/Pressable";
import { COLORS, SPACE } from "@/ui/tokens";

import { AppCard, type AppWithCollections } from "./AppCard";
import { HOLD_MS, LIFT_SCALE, MENU_SLOP, PICK_UP_MS, TRASH_SCALE, onTrash } from "./EditMode";
import type { EditActions, TrashRect } from "./useEditMode";

/** The shake: a degree and a bit each way, a little out of step from card to card (web AppsGrid). */
const SHAKE_DEG = 1.3;
const shakeMs = (i: number) => 140 + (i % 3) * 20;
const shakeDelay = (i: number) => (i % 4) * 40;
const BADGE = 24;

export type EditCardProps = {
  app: AppWithCollections;
  index: number;
  editing: boolean;
  /** This card is under the finger. */
  dragged: boolean;
  /** …and over the trash (or waiting there for the alert). */
  overTrash: boolean;
  /** The delete alert is about this card. */
  waiting: boolean;
  menuOpen: boolean;
  actions: EditActions;
  trash: SharedValue<TrashRect | null>;
};

function EditModeCardImpl({
  app,
  index,
  editing,
  dragged,
  overTrash,
  waiting,
  menuOpen,
  actions,
  trash,
}: EditCardProps) {
  const reduced = useReducedMotion();
  const slug = app.slug;
  const x = useSharedValue(0);
  const y = useSharedValue(0);
  const rotate = useSharedValue(0);
  const scale = useSharedValue(1);
  const fade = useSharedValue(1);
  const moved = useSharedValue(false);
  const over = useSharedValue(false);

  const pan = useMemo(() => {
    const { hold, pickUp, moved: onMoved, overTrash: onOverTrash, drop } = actions;
    return Gesture.Pan()
      .activateAfterLongPress(editing ? PICK_UP_MS : HOLD_MS)
      .withTestId(`app-drag-${slug}`)
      .onStart(() => {
        moved.set(false);
        over.set(false);
        scheduleOnRN(editing ? pickUp : hold, slug);
      })
      .onUpdate((e) => {
        x.set(e.translationX);
        y.set(e.translationY);
        if (!moved.get() && Math.hypot(e.translationX, e.translationY) > MENU_SLOP) {
          moved.set(true);
          scheduleOnRN(onMoved);
        }
        const now = onTrash(trash.get(), e.absoluteX, e.absoluteY);
        if (now !== over.get()) {
          over.set(now);
          scheduleOnRN(onOverTrash, now);
        }
      })
      .onEnd((e, success) => {
        const dropped = success && onTrash(trash.get(), e.absoluteX, e.absoluteY);
        scheduleOnRN(drop, dropped);
        // A card dropped on the trash waits there for the alert; anywhere else it springs home with the flick.
        if (!dropped) {
          x.set(withSpring(0, { ...SPRING_SNAP, velocity: e.velocityX }));
          y.set(withSpring(0, { ...SPRING_SNAP, velocity: e.velocityY }));
        }
      });
  }, [actions, editing, slug, trash, x, y, moved, over]);

  // The shake, while the grid is in edit mode and this card is not in the hand.
  useEffect(() => {
    if (editing && !dragged && !reduced) {
      const ms = shakeMs(index);
      const swing = { duration: ms, easing: EASE_IN_OUT };
      rotate.set(
        withDelay(
          shakeDelay(index),
          withSequence(
            withTiming(-SHAKE_DEG, { duration: ms / 2, easing: EASE_OUT }),
            withRepeat(withTiming(SHAKE_DEG, swing), -1, true),
          ),
        ),
      );
    } else {
      rotate.set(withTiming(0, { duration: 150, easing: EASE_OUT }));
    }
  }, [editing, dragged, reduced, index, rotate]);

  // Lifted under the finger, small over the trash.
  useEffect(() => {
    const target = reduced ? 1 : dragged ? (overTrash ? TRASH_SCALE : LIFT_SCALE) : 1;
    scale.set(withSpring(target, SPRING_SETTLE));
    fade.set(withTiming(waiting || (reduced && overTrash) ? 0.5 : 1, { duration: 150, easing: EASE_OUT }));
  }, [dragged, overTrash, waiting, reduced, scale, fade]);

  // Parked on the trash while the alert asks; cancelled, it springs home (a drop elsewhere springs in the gesture).
  const parked = useRef(false);
  useEffect(() => {
    if (dragged && waiting) parked.current = true;
    else if (!dragged && parked.current) {
      parked.current = false;
      x.set(withSpring(0, SPRING_SNAP));
      y.set(withSpring(0, SPRING_SNAP));
    }
  }, [dragged, waiting, x, y]);

  const animated = useAnimatedStyle(() => ({
    opacity: fade.get(),
    transform: [
      { translateX: x.get() },
      { translateY: y.get() },
      { scale: scale.get() },
      { rotate: `${rotate.get()}deg` },
    ],
  }));

  const a11y = useMemo<PressAction[]>(
    () => [
      { name: "editIdentity", label: "Edit Name & Icon", onAction: () => actions.editIdentity(slug) },
      { name: "delete", label: "Delete App", onAction: () => actions.askDelete(slug) },
    ],
    [actions, slug],
  );

  // The menu floats in the screen's layer beside the card, so it needs the card's place on screen when it opens.
  const slot = useRef<View>(null);

  return (
    <View ref={slot} collapsable={false} style={[styles.slot, dragged && styles.raised]}>
      <GestureDetector gesture={pan}>
        <Animated.View style={[styles.card, animated]}>
          <AppCard
            app={app}
            onPress={editing ? () => actions.editIdentity(slug) : undefined}
            accessibilityHint={editing ? "Edits the app's name and icon" : undefined}
            actions={a11y}
          />
          {editing && !dragged ? (
            <Animated.View entering={QUICK_FADE_IN} exiting={QUICK_FADE_OUT} style={styles.badgeSpot}>
              <PressableScale
                onPress={() => actions.askDelete(slug)}
                accessibilityRole="button"
                accessibilityLabel={`Delete ${app.name}`}
                testID={`app-delete-${slug}`}
                style={styles.badge}
              >
                <Icon name="close" size={12} tone="onStrong" strokeWidth={2.4} />
              </PressableScale>
            </Animated.View>
          ) : null}
        </Animated.View>
      </GestureDetector>
      {menuOpen ? <AppMenu app={app} actions={actions} slot={slot} /> : null}
    </View>
  );
}

/**
 * The long-press menu, under the held app (over it when the app is low on the screen), in the screen's layer over a
 * clear backdrop: a touch anywhere else closes it (web: any pointer down outside the menu).
 */
function AppMenu({
  app,
  actions,
  slot,
}: {
  app: AppWithCollections;
  actions: EditActions;
  slot: RefObject<View | null>;
}) {
  const [anchor, setAnchor] = useState<WindowRect | null>(null);
  useEffect(() => {
    slot.current?.measureInWindow((x, y, width, height) => {
      if (width) setAnchor({ x, y, width, height });
    });
  }, [slot]);

  return (
    <FloatingMenu
      anchor={anchor}
      onClose={actions.closeMenu}
      backdropTestID="app-menu-backdrop"
      label={`${app.name} options`}
      testID={`app-menu-${app.slug}`}
      items={[
        {
          label: "Edit Name & Icon",
          icon: "edit",
          onPress: () => actions.editIdentity(app.slug),
          testID: `app-menu-edit-${app.slug}`,
        },
        {
          label: "Delete App",
          icon: "delete",
          destructive: true,
          onPress: () => actions.askDelete(app.slug),
          testID: `app-menu-delete-${app.slug}`,
        },
      ]}
    />
  );
}

/** Memoised: a drag re-renders the grid on each threshold, and only the cards whose flags changed redraw. */
export const EditModeCard = memo(EditModeCardImpl);

const styles = StyleSheet.create({
  // Rows, so the card's own `flex: 1` shares out the width as it does in the grid's row (a column would collapse it).
  slot: { flex: 1, flexDirection: "row" },
  raised: { zIndex: 10 },
  card: { flex: 1, flexDirection: "row" },
  // On the window's top-left corner, in the room the card's stage leaves above it.
  badgeSpot: { position: "absolute", top: SPACE.md - BADGE / 2, left: -BADGE / 3 },
  badge: {
    width: BADGE,
    height: BADGE,
    borderRadius: BADGE / 2,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: COLORS.ink,
    borderWidth: 2,
    borderColor: COLORS.bg,
  },
});
