// Home's Up next (`poc.html` v70 doFirst, dfStep, dfDrag, the founder's of 10 to 16 Nov): what most needs doing now,
// one card at a time, on Home's apps page. The items are ./up-next.ts's.
//
// The card: solid white with a 1 pt outline, its item's app's palette rippling in from its top-right corner, "i of n" in
// a small pill over the rings; the app's name, the title (two lines at most), a badge when it's due (a late one's words
// in red), then its buttons: "Done" for something to tick (its tick fills in To-do's orange and pops, the title is
// struck through, and 0.56 s later it's ticked, the next card rising, with a "Done · Undo" toast), "Remind me" (a
// pull-down menu of 10 minutes, 30 minutes or 1 hour that hides it that long), and ‹ › to step through. A tap on its
// words opens its app.
//
// The stack: one or two cards sit under it, the one directly under a skeleton of a card; 18 pt under the stack always,
// so the panel never changes height. A sideways drag moves the card 1:1 with a slight tilt; past 60 pt it flies off and
// the next rises out of the stack (back: it sinks into the stack and the one before flies in from the left); a short
// drag springs back. ‹ ›, Done and Remind me move it the same way. The card's pan wins over Home's pager, so dragging it
// never pages Home. Under Reduce Motion: no fly or tilt, a plain cross-fade.
//
// All clear: "Today" over "You're clear for today." and a small picture of a list ticking itself, a full card's height.
import { BlurView } from "expo-blur";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { Pressable, StyleSheet, View, type LayoutChangeEvent } from "react-native";
import { Gesture, GestureDetector, type NativeGesture } from "react-native-gesture-handler";
import Animated, {
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withSequence,
  withSpring,
  withTiming,
} from "react-native-reanimated";
import { scheduleOnRN } from "react-native-worklets";
import Svg, { Path } from "react-native-svg";

import { REMIND_CHOICES, remindWords, type UpNextItem } from "@storelah/shared/notify/up-next";

import { useFlowToast } from "@/features/numbers/FlowToast";
import { TickGlyph } from "@/renderer/tree/icons";
import { useUpNextHidden } from "@/store/up-next";
import { EmptyArt } from "@/ui/EmptyArt";
import { haptic } from "@/ui/haptics";
import { EASE_OUT, EASE_PAGER, QUICK_FADE_IN, SPRING_SNAP } from "@/ui/motion";
import { PaletteRings } from "@/ui/PaletteRings";
import { Portal, usePortalFrame } from "@/ui/Portal";
import { SkeletonCard } from "@/ui/SkeletonCard";
import { Text } from "@/ui/Text";
import { COLORS, FONTS, RINGS, TICK_FILL, UP_NEXT_DARK, useUpNextInk, type Palette, type UpNextInk } from "@/ui/tokens";

import type { Tickable } from "./up-next";

/** Home's pager's own gesture, which Up next's drag blocks (TopSheet provides it). */
export const HomePagerGesture = createContext<NativeGesture | null>(null);

/** The card's motion (`poc.html` dfStep, dfRise, dfDrag), in pt and ms. */
export const UP_NEXT_MOTION = {
  /** A drag past this flies the card off; a shorter one springs back. */
  flyAt: 60,
  /** The tilt: a degree for every this many pt of drag. */
  tilt: 28,
  /** Off to the left, and how long it takes. */
  flyX: 440,
  flyMs: 220,
  /** The next rising out of the stack: from this far down and this small, half seen. */
  riseY: 14,
  riseScale: 0.94,
  riseMs: 300,
  /** Going back: the card sinks into the stack, then the one before flies in from the left. */
  sinkMs: 200,
  backX: 420,
  backMs: 320,
  /** Under Reduce Motion, a cross-fade. */
  fadeMs: 150,
  /** Done's tick shows this long before it's ticked. */
  doneMs: 560,
};
/** The room under the stack, whatever it holds, so the panel never changes height (`poc.html` .df-stack). */
export const STACK_FOOT = 18;
/** A card's least height, and the all clear card's (`poc.html` .dofirst.none). */
export const CARD_MIN = 196;

type Enter = "rise" | "fromLeft" | "fade";

export type UpNextProps = {
  /** Up next's items in order; null while they're read. */
  items: UpNextItem[] | null;
  /** Each app's palette by its slug, for the card's corner. */
  paletteOf: (appSlug: string) => Palette;
  /** Opens an item's app. */
  onOpen: (appSlug: string) => void;
  /** Ticks an item's to-do (./up-next.ts useTickDue). */
  onTick: (tick: Tickable) => Promise<void>;
};

export function UpNext({ items, paletteOf, onOpen, onTick }: UpNextProps) {
  const ink = useUpNextInk();
  if (!items) {
    return (
      <View style={styles.stack} testID="up-next-loading">
        <SkeletonCard style={styles.loading} />
      </View>
    );
  }
  if (items.length === 0) return <AllClear ink={ink} />;
  return <Stack items={items} ink={ink} paletteOf={paletteOf} onOpen={onOpen} onTick={onTick} />;
}

/** Nothing needs doing: "You're clear for today." beside the ticking list, a full card's height. */
function AllClear({ ink }: { ink: UpNextInk }) {
  const pager = useContext(HomePagerGesture);
  // It holds still, but a sideways drag on it still doesn't page Home.
  const hold = useMemo(() => {
    const g = Gesture.Pan().activeOffsetX([-8, 8]).failOffsetY([-10, 10]);
    return pager ? g.blocksExternalGesture(pager) : g;
  }, [pager]);
  return (
    <View style={styles.stack}>
      <GestureDetector gesture={hold}>
        <View
          style={[styles.card, styles.clear, { backgroundColor: ink.card, borderColor: ink.rim }]}
          accessibilityLabel="Up next"
          testID="up-next-clear"
        >
          <View style={styles.art} pointerEvents="none">
            <EmptyArt kind="done" width={136} />
          </View>
          <View style={styles.top}>
            <Text style={[styles.app, { color: ink.ink2 }]} numberOfLines={1}>
              Today
            </Text>
          </View>
          <Text style={[styles.title, styles.clearTitle, { color: ink.ink }]} numberOfLines={2}>
            You&apos;re clear for today.
          </Text>
        </View>
      </GestureDetector>
    </View>
  );
}

function Stack({
  items,
  ink,
  paletteOf,
  onOpen,
  onTick,
}: {
  items: UpNextItem[];
  ink: UpNextInk;
  paletteOf: (appSlug: string) => Palette;
  onOpen: (appSlug: string) => void;
  onTick: (tick: Tickable) => Promise<void>;
}) {
  const reduced = useReducedMotion();
  const pager = useContext(HomePagerGesture);
  const say = useFlowToast((s) => s.say);
  const hide = useUpNextHidden((s) => s.hide);
  const unhide = useUpNextHidden((s) => s.unhide);
  const n = items.length;
  const [at, setAt] = useState(0);
  const i = Math.min(at, n - 1);
  const item = items[i];
  // The card ticking its to-do: Done's tick filled and the title struck through until it's gone.
  const [ticking, setTicking] = useState<string | null>(null);
  // The reminder menu: open, and under what (null until its button is measured; it shows once placed).
  const [menu, setMenu] = useState<{ anchor: Rect | null } | null>(null);

  const tx = useSharedValue(0);
  const ty = useSharedValue(0);
  const scale = useSharedValue(1);
  const opacity = useSharedValue(1);
  /** A step or an entrance is under way, or a to-do is ticking: drags and steps wait. */
  const busy = useSharedValue(false);
  const count = useSharedValue(n);
  useEffect(() => count.set(n), [count, n]);

  /** How the next card in place comes in, set by a step for the card it brings. */
  const enter = useSharedValue<Enter | null>(null);
  const shownKey = useRef(item.key);
  const keys = useRef(items.map((x) => x.key));
  useLayoutEffect(() => {
    keys.current = items.map((x) => x.key);
  }, [items]);

  const play = useCallback(
    (how: Enter) => {
      const M = UP_NEXT_MOTION;
      const done = () => {
        "worklet";
        busy.set(false);
      };
      busy.set(true);
      if (how === "fade") {
        tx.set(0);
        ty.set(0);
        scale.set(1);
        opacity.set(0);
        opacity.set(withTiming(1, { duration: M.fadeMs, easing: EASE_OUT }, done));
      } else if (how === "rise") {
        tx.set(0);
        ty.set(M.riseY);
        scale.set(M.riseScale);
        opacity.set(0.5);
        const rise = { duration: M.riseMs, easing: EASE_PAGER };
        ty.set(withTiming(0, rise));
        scale.set(withTiming(1, rise));
        opacity.set(withTiming(1, rise, done));
      } else {
        ty.set(0);
        scale.set(1);
        tx.set(-M.backX);
        opacity.set(0.6);
        const back = { duration: M.backMs, easing: EASE_PAGER };
        tx.set(withTiming(0, back));
        opacity.set(withTiming(1, back, done));
      }
    },
    [busy, tx, ty, scale, opacity],
  );

  // A new card in place: the way a step asked for, or, when the one shown has gone (ticked, or hidden by a reminder),
  // the next rising out of the stack.
  useLayoutEffect(() => {
    let how = enter.get();
    enter.set(null);
    const was = shownKey.current;
    shownKey.current = item.key;
    if (!how && was !== item.key && !keys.current.includes(was)) how = reduced ? "fade" : "rise";
    if (how) play(how);
    if (was !== item.key) setTicking(null);
  }, [item.key, play, reduced, enter]);

  const springBack = useCallback(() => {
    tx.set(withSpring(0, SPRING_SNAP));
  }, [tx]);

  /** One step: forward (the card flies off to the left, the next rises) or back; `from` is where a drag left it. */
  const step = useCallback(
    (fwd: boolean, from = 0) => {
      const M = UP_NEXT_MOTION;
      if (busy.get() || count.get() < 2) {
        springBack();
        return;
      }
      busy.set(true);
      const go = () => {
        enter.set(reduced ? "fade" : fwd ? "rise" : "fromLeft");
        setAt((a) => {
          const total = count.get();
          const now = Math.min(a, total - 1);
          return (now + (fwd ? 1 : total - 1)) % total;
        });
        // The items changed under the step and the same card is still in place: it comes back in all the same.
        setTimeout(() => {
          const how = enter.get();
          if (!how) return;
          enter.set(null);
          play(how);
        }, 50);
      };
      const then = (finished?: boolean) => {
        "worklet";
        if (finished) scheduleOnRN(go);
      };
      if (reduced) {
        opacity.set(withTiming(0, { duration: M.fadeMs, easing: EASE_OUT }, then));
        return;
      }
      if (fwd) {
        tx.set(from);
        tx.set(withTiming(-M.flyX, { duration: M.flyMs, easing: EASE_OUT }, then));
        opacity.set(withTiming(0.4, { duration: M.flyMs, easing: EASE_OUT }));
      } else {
        const sink = { duration: M.sinkMs, easing: EASE_OUT };
        tx.set(withTiming(0, sink));
        ty.set(withTiming(M.riseY, sink));
        scale.set(withTiming(M.riseScale, sink));
        opacity.set(withTiming(0, sink, then));
      }
    },
    [busy, count, enter, play, reduced, springBack, tx, ty, scale, opacity],
  );

  const start = useSharedValue({ x: 0, y: 0 });
  const pan = useMemo(() => {
    const g = Gesture.Pan()
      .manualActivation(true)
      .onTouchesDown((e) => {
        const t = e.changedTouches[0];
        if (t) start.set({ x: t.absoluteX, y: t.absoluteY });
      })
      .onTouchesMove((e, state) => {
        const t = e.allTouches[0];
        if (!t) return;
        const mx = t.absoluteX - start.get().x;
        const my = t.absoluteY - start.get().y;
        if (Math.abs(my) > 10 && Math.abs(my) > Math.abs(mx)) return state.fail();
        // Sideways past 8 pt it's the card's, whatever it then does: Home's pager never takes it.
        if (Math.abs(mx) > 8) state.activate();
      })
      .onUpdate((e) => {
        if (!busy.get() && !reduced) tx.set(e.translationX);
      })
      .onEnd((e) => {
        if (busy.get()) return;
        if (Math.abs(e.translationX) >= UP_NEXT_MOTION.flyAt && count.get() > 1) {
          scheduleOnRN(step, e.translationX < 0, reduced ? 0 : e.translationX);
        } else {
          tx.set(withSpring(0, { ...SPRING_SNAP, velocity: e.velocityX }));
        }
      });
    return pager ? g.blocksExternalGesture(pager) : g;
  }, [busy, count, pager, reduced, start, step, tx]);

  const cardStyle = useAnimatedStyle(() => ({
    opacity: opacity.get(),
    transform: [
      { translateX: tx.get() },
      { translateY: ty.get() },
      { rotate: `${tx.get() / UP_NEXT_MOTION.tilt}deg` },
      { scale: scale.get() },
    ],
  }));

  const done = useCallback(() => {
    if (!item.tick || ticking || busy.get()) return;
    const tick = item.tick;
    haptic.selection();
    setTicking(item.key);
    busy.set(true);
    setTimeout(
      () => {
        busy.set(false);
        void onTick(tick).finally(() => setTicking((k) => (k === item.key && keys.current.includes(k) ? null : k)));
      },
      reduced ? 0 : UP_NEXT_MOTION.doneMs,
    );
  }, [item, ticking, busy, reduced, onTick]);

  const remindAt = useRef<View>(null);
  const openMenu = useCallback(() => {
    setMenu({ anchor: null });
    remindAt.current?.measureInWindow((x, y, width, height) =>
      setMenu((m) => (m ? { anchor: { x, y, width, height } } : m)),
    );
  }, []);
  const pick = useCallback(
    (label: string, minutes: number) => {
      const key = item.key;
      setMenu(null);
      haptic.selection();
      hide(key, minutes);
      say(remindWords(label), () => unhide(key));
    },
    [item.key, hide, unhide, say],
  );

  const palette = paletteOf(item.appSlug);
  const isTicking = ticking === item.key;
  return (
    <View style={styles.stack} testID="up-next">
      {n > 2 ? (
        <View
          pointerEvents="none"
          style={[styles.card, styles.third, { backgroundColor: ink.card, borderColor: ink.rim }]}
          testID="up-next-third"
        />
      ) : null}
      {n > 1 ? <SkeletonCard style={styles.under} testID="up-next-under" /> : null}
      <GestureDetector gesture={pan}>
        <Animated.View
          style={[styles.card, { backgroundColor: ink.card, borderColor: ink.rim }, cardStyle]}
          accessibilityLabel={`Up next, ${i + 1} of ${n}`}
          testID="up-next-card"
        >
          <PaletteRings colors={palette.steps} radii={RINGS.upNext} />
          {n > 1 ? (
            <View style={[styles.count, { backgroundColor: ink.card, borderColor: ink.rim }]} testID="up-next-count">
              <Text style={[styles.countWords, { color: ink.ink2 }]} tabular>
                {`${i + 1} of ${n}`}
              </Text>
            </View>
          ) : null}
          <View style={styles.top}>
            <Text style={[styles.app, { color: ink.ink2 }]} numberOfLines={1} testID="up-next-app">
              {item.appName}
            </Text>
          </View>
          <Pressable
            onPress={() => onOpen(item.appSlug)}
            accessibilityRole="button"
            accessibilityLabel={[item.title, item.badge].filter(Boolean).join(", ")}
            accessibilityHint={`Opens ${item.appName}`}
            style={styles.body}
            testID="up-next-open"
          >
            <Text
              style={[styles.title, { color: isTicking ? ink.ink3 : ink.ink }, isTicking ? styles.struck : null]}
              numberOfLines={2}
              testID="up-next-title"
            >
              {item.title}
            </Text>
            {item.badge ? (
              <View style={[styles.badge, { backgroundColor: ink.badge }]}>
                <Text
                  style={[styles.badgeWords, { color: item.late ? ink.late : ink.ink2 }]}
                  numberOfLines={1}
                  tabular
                  testID="up-next-badge"
                >
                  {item.badge}
                </Text>
              </View>
            ) : null}
          </Pressable>
          <View style={styles.acts}>
            {item.tick ? (
              <Button ink={ink} onPress={done} label={`Done: ${item.title}`} testID="up-next-done">
                <DoneTick on={isTicking} ink={ink} reduced={reduced} />
                <Text style={[styles.buttonWords, { color: ink.ink }]}>Done</Text>
              </Button>
            ) : null}
            <View ref={remindAt} collapsable={false} style={styles.grow}>
              <Button ink={ink} onPress={openMenu} label="Remind me" expanded={!!menu} testID="up-next-remind">
                <Text style={[styles.buttonWords, { color: ink.ink }]}>Remind me</Text>
              </Button>
            </View>
            {n > 1 ? (
              <View style={[styles.arrows, { backgroundColor: ink.button }]} accessibilityLabel="Step through">
                <Arrow ink={ink} back onPress={() => step(false)} />
                <Arrow ink={ink} onPress={() => step(true)} />
              </View>
            ) : null}
          </View>
        </Animated.View>
      </GestureDetector>
      {menu ? <RemindMenu anchor={menu.anchor} ink={ink} onPick={pick} onClose={() => setMenu(null)} /> : null}
    </View>
  );
}

/** One of the card's grey buttons: 48 high, radius 16, the board's 18/24 medium words. */
function Button({
  ink,
  onPress,
  label,
  expanded,
  testID,
  children,
}: {
  ink: UpNextInk;
  onPress: () => void;
  label: string;
  expanded?: boolean;
  testID: string;
  children: ReactNode;
}) {
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={expanded === undefined ? undefined : { expanded }}
      style={({ pressed }) => [styles.button, { backgroundColor: pressed ? ink.buttonDown : ink.button }]}
      testID={testID}
    >
      {children}
    </Pressable>
  );
}

/** Half of the ‹ › control: 42 wide. */
function Arrow({ ink, back = false, onPress }: { ink: UpNextInk; back?: boolean; onPress: () => void }) {
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={back ? "Previous" : "Next"}
      style={({ pressed }) => [styles.arrow, pressed ? { backgroundColor: ink.buttonDown } : null]}
      testID={back ? "up-next-prev" : "up-next-next"}
    >
      <Svg width={20} height={20} viewBox="0 0 24 24">
        <Path
          d={back ? "M15 6s-6 4.42-6 6 6 6 6 6" : "M9 6s6 4.42 6 6-6 6-6 6"}
          stroke={ink.ink}
          strokeWidth={1.7}
          fill="none"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </Svg>
    </Pressable>
  );
}

/** Done's tick circle: a ring, then To-do's orange with a white tick that pops in. */
function DoneTick({ on, ink, reduced }: { on: boolean; ink: UpNextInk; reduced: boolean }) {
  const pop = useSharedValue(1);
  useEffect(() => {
    if (!on || reduced) return;
    pop.set(0.7);
    pop.set(
      withSequence(
        withTiming(1.18, { duration: 204, easing: EASE_OUT }),
        withTiming(1, { duration: 136, easing: EASE_OUT }),
      ),
    );
  }, [on, reduced, pop]);
  const style = useAnimatedStyle(() => ({ transform: [{ scale: pop.get() }] }));
  return (
    <Animated.View
      style={[
        styles.tick,
        on ? { backgroundColor: TICK_FILL } : { borderColor: ink.tickRing, borderWidth: 1.5 },
        style,
      ]}
      testID={on ? "up-next-ticked" : "up-next-tick"}
    >
      {on ? <TickGlyph size={13} color={COLORS.paperInk} /> : null}
    </Animated.View>
  );
}

type Rect = { x: number; y: number; width: number; height: number };

/** "Remind me"'s pull-down menu under its button (HIG pull-down buttons: three choices, no title). */
function RemindMenu({
  anchor,
  ink,
  onPick,
  onClose,
}: {
  anchor: Rect | null;
  ink: UpNextInk;
  onPick: (label: string, minutes: number) => void;
  onClose: () => void;
}) {
  return (
    <Portal>
      <RemindLayer anchor={anchor} ink={ink} onPick={onPick} onClose={onClose} />
    </Portal>
  );
}

const MENU = { width: 200, gap: 8, edge: 16 };

function RemindLayer({
  anchor,
  ink,
  onPick,
  onClose,
}: {
  anchor: Rect | null;
  ink: UpNextInk;
  onPick: (label: string, minutes: number) => void;
  onClose: () => void;
}) {
  const frame = usePortalFrame();
  const [height, setHeight] = useState(0);
  const onLayout = (e: LayoutChangeEvent) => setHeight(e.nativeEvent.layout.height);
  const place =
    frame && anchor
      ? {
          left: Math.max(MENU.edge, Math.min(anchor.x - frame.x, frame.width - MENU.width - MENU.edge)),
          top: Math.min(
            anchor.y - frame.y + anchor.height + MENU.gap,
            frame.height - frame.bottomInset - height - MENU.edge,
          ),
        }
      : null;
  return (
    <>
      <Pressable
        accessible={false}
        importantForAccessibility="no"
        onPressIn={onClose}
        style={StyleSheet.absoluteFill}
        testID="up-next-menu-backdrop"
      />
      <Animated.View
        entering={QUICK_FADE_IN}
        onLayout={onLayout}
        accessibilityRole="menu"
        accessibilityLabel="Remind me in"
        accessibilityViewIsModal
        onAccessibilityEscape={onClose}
        style={[
          styles.menu,
          { boxShadow: `0 16px 40px rgba(0, 0, 0, 0.18), 0 0 0 0.5px ${ink.hair}` },
          place ?? styles.unplaced,
        ]}
        testID="up-next-menu"
      >
        <BlurView intensity={30} tint={ink === UP_NEXT_DARK ? "dark" : "light"} style={StyleSheet.absoluteFill} />
        <View style={[StyleSheet.absoluteFill, { backgroundColor: ink.menu }]} />
        {REMIND_CHOICES.map((c) => (
          <Pressable
            key={c.minutes}
            onPress={() => onPick(c.label, c.minutes)}
            accessibilityRole="menuitem"
            accessibilityLabel={c.label}
            style={({ pressed }) => [styles.menuRow, pressed ? { backgroundColor: ink.button } : null]}
            testID={`up-next-remind-${c.minutes}`}
          >
            <Text style={[styles.menuWords, { color: ink.ink }]}>{c.label}</Text>
          </Pressable>
        ))}
      </Animated.View>
    </>
  );
}

const styles = StyleSheet.create({
  // The stack and the room under it (`.df-stack`).
  stack: { paddingBottom: STACK_FOOT },
  loading: { minHeight: CARD_MIN, borderRadius: 26 },
  // `.dofirst`: 26 round, a 1 pt outline, no shadow; 18 / 16 / 16 in.
  card: {
    minHeight: CARD_MIN,
    paddingTop: 18,
    paddingHorizontal: 16,
    paddingBottom: 16,
    borderWidth: 1,
    borderRadius: 26,
    borderCurve: "continuous",
    overflow: "hidden",
  },
  // `.df-under`: 12 in at the sides, 10 lower, its foot 8 above the stack's.
  under: { position: "absolute", left: 12, right: 12, top: 10, bottom: 8 },
  // `.df-stack.s2::after`: 26 in, 20 lower, to the stack's foot.
  third: { position: "absolute", left: 26, right: 26, top: 20, bottom: 0, minHeight: 0, borderRadius: 24 },
  top: { minHeight: 22, flexDirection: "row", alignItems: "center", paddingRight: 72 },
  app: { fontFamily: FONTS.regular, fontSize: 16, lineHeight: 22 },
  count: {
    position: "absolute",
    top: 14,
    right: 14,
    zIndex: 1,
    height: 24,
    paddingHorizontal: 9,
    borderRadius: 12,
    borderWidth: 1,
    justifyContent: "center",
  },
  countWords: { fontFamily: FONTS.medium, fontSize: 13, lineHeight: 22 },
  body: { gap: 8, marginTop: 12, alignItems: "flex-start" },
  title: { paddingRight: 8, fontFamily: FONTS.semibold, fontSize: 22, lineHeight: 28, letterSpacing: -0.3 },
  struck: { textDecorationLine: "line-through" },
  badge: { height: 24, paddingHorizontal: 8, borderRadius: 8, borderCurve: "continuous", justifyContent: "center" },
  badgeWords: { fontFamily: FONTS.medium, fontSize: 13, lineHeight: 24 },
  acts: { flexDirection: "row", gap: 8, marginTop: 18 },
  grow: { flex: 1 },
  button: {
    flex: 1,
    height: 48,
    borderRadius: 16,
    borderCurve: "continuous",
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
  },
  buttonWords: { fontFamily: FONTS.medium, fontSize: 18, lineHeight: 24 },
  tick: { width: 22, height: 22, borderRadius: 11, alignItems: "center", justifyContent: "center" },
  arrows: { flexDirection: "row", height: 48, borderRadius: 16, borderCurve: "continuous", overflow: "hidden" },
  arrow: { width: 42, height: 48, alignItems: "center", justifyContent: "center" },
  // All clear (`.dofirst.none`): the picture on the right, the words clear of it.
  clear: { justifyContent: "flex-start" },
  clearTitle: { marginTop: 12, paddingRight: 140 },
  art: { position: "absolute", right: 14, top: 0, bottom: 0, justifyContent: "center" },
  // The pull-down menu (`.rm-menu`): 200 wide, a glass of the card's colour, 18 round, rows of 44.
  menu: {
    position: "absolute",
    width: MENU.width,
    padding: 6,
    borderRadius: 18,
    borderCurve: "continuous",
    overflow: "hidden",
  },
  unplaced: { left: 0, top: 0, opacity: 0 },
  menuRow: { height: 44, paddingHorizontal: 12, borderRadius: 12, justifyContent: "center" },
  menuWords: { fontFamily: FONTS.regular, fontSize: 17, lineHeight: 22 },
});
