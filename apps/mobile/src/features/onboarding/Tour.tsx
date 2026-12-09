// The first open (round 93, board v120 `onb.js` and `onb.css`; DIRECTION.md 1, PASS2.md C, COPY.md 1): a short guided
// tour over the REAL Home, once per account (./seen.ts), after sign-in, invite and consent. An account without Expenses
// is first offered it, once, in the "Set up Expenses" popup (./ExpensesOffer.tsx; round 93, the founder's 6 Dec), and
// the tour waits until that is answered and Home is in front again: never under the popup, nor over the setup it opens.
// Five beats, each a card above the dock and a cut-out in the page's scrim round the one thing to try; outside the
// cut-out the dimmed page takes no touch, inside it the real thing works:
//   1 Just say it: the mic. The dock's own listening UI plays the tour's script (./recorder.ts); its example rows land
//     in Recently added, opening into place: "Lunch 12" and the dentist, or the dentist alone on a Home without Expenses (Set up
//     now, then the setup left unfinished). All said, it moves on.
//   2 To-do and Expenses are here (or "To-do is here" alone): the posters.
//   3 Not right? Say the fix: a row that came out wrong (6 am). It opens its real preview, whose Edit says the fix and
//     the row becomes 6 pm. The card sits under the status bar so the row has the middle.
//   4 Tap an app to see everything: the posters again ("Swipe sideways for the next app." only with both); a tap opens
//     the real app page (the card stays, nothing dimmed).
//   5 Connect your AI: the profile button. Connect opens Settings › Connected AIs; Later ends on Home.
// Skip on 1-4. The example rows exist only on the phone while it runs (./store.ts) and go when it ends (Skip, Later,
// Connect, leaving the app); nothing it does reaches the server but the seen flag at its end.
//
// The card: the page's ground, 28 corners, 20 in at the sides; dots 8 × 8, 8 apart, the step on in ink, the rest the
// shelf's quiet grey (no accent: the neutral-controls rule) and Skip in plain grey words; the title 22/28 600 (a sheet's
// title), one 15/20 line in ink-2, the app's brand-blue primary 48 tall (board `.btn.ac-btn`). Motion (Bluesky's ScreenTransition): the new words
// slide in from the right 300 ms on the out-exp curve as the old fade in 90; the cut-out glides 300 ms on the same
// curve; the end fades in 90. Reduce Motion: 90 ms fades only.
import { useQueryClient } from "@tanstack/react-query";
import { useRouter } from "expo-router";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AppState, BackHandler, StyleSheet, useWindowDimensions, View } from "react-native";
import Animated, {
  Easing,
  FadeIn,
  FadeOut,
  Keyframe,
  LinearTransition,
  SlideInRight,
  useAnimatedProps,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withSequence,
  withTiming,
} from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import Svg, { Path } from "react-native-svg";

import { CHANGED, markChange } from "@/features/capture/change-wash";
import { SHELF } from "@/features/home/layout";
import { DOCK_HEIGHT, dockBottom } from "@/features/shell/FloatingTabBar";
import { useUndo } from "@/features/shell/UndoRing";
import { useApps } from "@/lib/api/queries/apps";
import { qk } from "@/lib/api/queries/keys";
import { useSession } from "@/lib/auth/session";
import { LINKS } from "@/lib/links";
import { useDockStore } from "@/store/dock";
import { useHomeStore } from "@/store/home";
import { Button } from "@/ui/Button";
import { PressableScale } from "@/ui/Pressable";
import { Text } from "@/ui/Text";
import { FONTS, useShelfInk, useTheme } from "@/ui/tokens";
import type { WindowRect } from "@/ui/Menu";

import { ExpensesOffer } from "./ExpensesOffer";
import {
  hasExpenses,
  nextLine,
  STEP,
  stepLabel,
  TOUR_APPS,
  TOUR_FIX,
  TOUR_STEPS,
  tourCanStart,
  tourLines,
  tourStep,
  type ExampleTemplate,
} from "./script";
import { markSeen, sendSeen, seenUnsent, useSeenDue, type Once } from "./seen";
import { measureSpots } from "./spots";
import { endTour, fixRowId, nextBeat, startTour, undoFix, useTour } from "./store";

/** The card and the cut-out (board `onb.css`). */
export const TOUR = {
  side: 12,
  radius: 28,
  padX: 20,
  /** Over the dock by this much; under the status bar by this much while beat 3's row needs the middle. */
  gap: 12,
  top: 8,
  dot: 8,
  dotGap: 8,
  /** The dots' and Skip's row. */
  head: 44,
  button: 48,
  /** The cut-out stands out from its target by this much, its corners the target's plus this. */
  hole: 6,
  holeMin: 12,
} as const;
/** In and between beats (Bluesky ScreenTransition): 300 ms on the out-exp curve; out and under Reduce Motion, 90. */
export const TOUR_MS = { in: 300, out: 90, firstIn: 220, polled: 100 } as const;
/** After the mic lands a line (or a sheet closes), how long until the card comes back. */
export const TOUR_BACK_MS = { said: 1100, other: 900 } as const;
const OUT_EXP = Easing.out(Easing.exp);

type Target = { names: string[]; round: boolean; radius: number };
/** The cut-out as last placed, for the target named `key`. */
type Hole = { key: string; x: number; y: number; w: number; h: number; r: number };

const sameRect = (a: WindowRect | null, b: WindowRect) =>
  !!a &&
  Math.abs(a.x - b.x) < 0.5 &&
  Math.abs(a.y - b.y) < 0.5 &&
  Math.abs(a.width - b.width) < 0.5 &&
  Math.abs(a.height - b.height) < 0.5;

/** The card rises into place by `dy` (above the dock) or drops (under the status bar), fading in. */
const rise = (dy: number) =>
  new Keyframe({
    0: { opacity: 0, transform: [{ translateY: dy }] },
    100: { opacity: 1, transform: [{ translateY: 0 }], easing: OUT_EXP },
  }).duration(TOUR_MS.in);

/** The rounded hole in a full-screen scrim, as one even-odd path. */
function holePath(width: number, height: number, x: number, y: number, w: number, h: number, r: number): string {
  "worklet";
  const k = Math.max(0, Math.min(r, w / 2, h / 2));
  return (
    `M0 0H${width}V${height}H0Z` +
    `M${x + k} ${y}H${x + w - k}A${k} ${k} 0 0 1 ${x + w} ${y + k}V${y + h - k}A${k} ${k} 0 0 1 ${x + w - k} ${y + h}` +
    `H${x + k}A${k} ${k} 0 0 1 ${x} ${y + h - k}V${y + k}A${k} ${k} 0 0 1 ${x + k} ${y}Z`
  );
}

const AnimatedPath = Animated.createAnimatedComponent(Path);

/**
 * Mounted once over the tab screens and the dock (app/(tabs)/_layout.tsx): offers Expenses when that is due, then starts
 * the tour when it is due, and draws them.
 */
export function TourHost() {
  const { state, me } = useSession();
  const queryClient = useQueryClient();
  const readyMe = state === "ready" ? me : undefined;
  const due = useSeenDue("tour", readyMe);
  const offerDue = useSeenDue("expensesOffer", readyMe);
  const on = useTour((s) => s.on);
  const focused = useHomeStore((s) => s.focused);
  const apps = useApps({ enabled: state === "ready" }).data?.apps;

  // "Set up Expenses" first, once Home is in front (never while the apps are read or failed): only for an account
  // without Expenses. Set up now holds the tour back until Home has been left for the setup, so it never starts in the
  // moment before the setup slides in.
  const offer = offerDue && !!apps && !hasExpenses(apps);
  const [opening, setOpening] = useState(false);
  useEffect(
    () =>
      useHomeStore.subscribe((now, was) => {
        if (was.focused && !now.focused) setOpening(false);
      }),
    [],
  );

  // Once Home is in front with To-do on it and nothing offered, the tour starts over it (it never interrupts anything
  // else); an account without To-do is shown it once it has it.
  const ready = !!apps && tourCanStart(apps) && !offer && !opening;
  // Left mid-way, it isn't seen (round 93, 6 Dec): it starts again from its first beat once the app is back in front,
  // never while it's away.
  const [away, setAway] = useState(AppState.currentState === "background");
  useEffect(() => {
    const sub = AppState.addEventListener("change", (s) => setAway(s === "background"));
    return () => sub.remove();
  }, []);
  useEffect(() => {
    if (due && !on && focused && ready && !away && apps) startTour({ lines: tourLines(apps) });
  }, [due, on, focused, ready, away, apps]);

  // Seen on this device but not yet on the account (just answered, or ended offline): sent until it lands, as consent is.
  const userId = me?.user.id;
  const tourUnsent = seenUnsent("tour", me) && !on;
  const offerUnsent = seenUnsent("expensesOffer", me);
  useEffect(() => {
    if (!userId) return;
    const send = (what: Once) =>
      void sendSeen(what, userId).then((ok) => {
        if (ok) void queryClient.invalidateQueries({ queryKey: qk.me });
      });
    if (tourUnsent) send("tour");
    if (offerUnsent) send("expensesOffer");
  }, [tourUnsent, offerUnsent, userId, queryClient]);

  if (!userId) return null;
  if (on) return <TourLayer userId={userId} />;
  return offer && focused && !away && !opening ? (
    <ExpensesOffer userId={userId} onOpenSetup={() => setOpening(true)} />
  ) : null;
}

/** How the tour ended: Connect opens Connected AIs; the rest end on Home. Leaving the app ("left") isn't seeing it. */
type Ending = "skip" | "later" | "connect" | "left";

function TourLayer({ userId }: { userId: string }) {
  const router = useRouter();
  const queryClient = useQueryClient();
  const reduced = useReducedMotion();
  const insets = useSafeAreaInsets();
  const { width, height } = useWindowDimensions();
  const theme = useTheme();
  const shelf = useShelfInk();
  const step = useTour((s) => s.step);
  const rows = useTour((s) => s.rows);
  const focused = useHomeStore((s) => s.focused);
  const apps = useApps().data?.apps;

  // Beat 3's fix is a change as a voice edit's is (CaptureEndings): its values rolled in the preview, and "Changed" on
  // the undo ring, whose Undo puts 6 am back. The ring goes with the tour.
  useEffect(() => {
    const off = useTour.subscribe((now, was) => {
      const id = fixRowId(now.rows);
      const after = now.rows.find((r) => r.row.id === id)?.row;
      const before = was.rows.find((r) => r.row.id === id)?.row;
      if (!id || !after || !before || after === before || after.data.time === before.data.time) return;
      if (after.data.time !== TOUR_FIX.fixed.time) return;
      markChange(id, before.data);
      useUndo.getState().offerUndo(CHANGED, undoFix);
    });
    return () => {
      off();
      useUndo.getState().withdraw(undoFix);
    };
  }, []);

  // The tour ends: its rows and words gone, and Home in front again. Skip, Later and Connect have seen it (here at once,
  // then on the account); leaving the app hasn't, so the next open starts it again (round 93, 6 Dec).
  const end = useCallback(
    (how: Ending) => {
      if (how !== "left") {
        markSeen("tour", userId);
        void sendSeen("tour", userId).then((ok) => {
          if (ok) void queryClient.invalidateQueries({ queryKey: qk.me });
        });
      }
      const home = useHomeStore.getState().focused;
      endTour();
      if (how === "connect") router.push(LINKS.connectedAis);
      else if (how !== "left" && !home) router.dismissTo(LINKS.home);
    },
    [userId, queryClient, router],
  );

  // Leaving the app ends it: its example rows never outlive it.
  useEffect(() => {
    const sub = AppState.addEventListener("change", (s) => {
      if (s === "background") end("left");
    });
    return () => sub.remove();
  }, [end]);

  // Android's back is Skip (round 93, 6 Dec). While the mic listens it is the dock's first (registered before this one,
  // so asked after it): that back throws the take away, as it does anywhere, and the card comes back for the next one.
  useEffect(() => {
    const sub = BackHandler.addEventListener("hardwareBackPress", () => {
      if (useDockStore.getState().phase !== "idle") return false;
      end("skip");
      return true;
    });
    return () => sub.remove();
  }, [end]);

  // Each beat opens on Home (from an app page on beat 4) at its top, the shelf at its first poster (the board's onbHome,
  // onbTop, shelfTo(0)).
  const expenses = !!apps && hasExpenses(apps);
  const posterOf = useCallback(
    (template?: ExampleTemplate) =>
      apps?.find((a) => (template ? a.templateSlug === template : TOUR_APPS.includes(a.templateSlug ?? "")))?.slug,
    [apps],
  );
  const next = useCallback(() => {
    nextBeat();
    if (!useHomeStore.getState().focused) router.dismissTo(LINKS.home);
    const first = posterOf();
    if (first) useHomeStore.getState().landOn(first);
  }, [router, posterOf]);

  // A line the mic says lands in its own app: Home comes to its top and the shelf glides to that app's poster, as a
  // capture's does (the board's micSetDown), and its row leads Recently added.
  useEffect(
    () =>
      useTour.subscribe((now, was) => {
        const last = now.rows[now.rows.length - 1];
        if (now.rows.length <= was.rows.length || now.step !== STEP.mic || last?.said == null) return;
        const slug = posterOf(last.template);
        if (slug) useHomeStore.getState().landOn(slug);
      }),
    [posterOf],
  );

  // Out of the way while the mic is busy; back a moment after it lands, moving on once both lines are said.
  const [away, setAway] = useState(() => useDockStore.getState().phase !== "idle");
  const nextRef = useRef(next);
  useEffect(() => {
    nextRef.current = next;
  });
  useEffect(() => {
    let back: ReturnType<typeof setTimeout> | undefined;
    const off = useDockStore.subscribe((now, was) => {
      if (now.phase === was.phase) return;
      clearTimeout(back);
      if (now.phase !== "idle") return setAway(true);
      back = setTimeout(
        () => {
          setAway(false);
          const s = useTour.getState();
          if (s.on && s.step === STEP.mic && nextLine(s.rows, s.lines) == null) nextRef.current();
        },
        useTour.getState().step === STEP.mic ? TOUR_BACK_MS.said : TOUR_BACK_MS.other,
      );
    });
    return () => {
      off();
      clearTimeout(back);
    };
  }, []);

  // What this beat points at, on Home only (an app page, a sheet: the card stays and nothing is dimmed).
  const fixId = fixRowId(rows);
  const target = useMemo<Target | null>(() => {
    if (!focused) return null;
    if (step === STEP.mic) return { names: ["mic"], round: true, radius: 0 };
    if (step === STEP.ai) return { names: ["ai"], round: true, radius: 0 };
    if (step === STEP.fix) return fixId ? { names: [`row:${fixId}`], round: false, radius: 0 } : null;
    const posters = (apps ?? []).filter((a) => TOUR_APPS.includes(a.templateSlug ?? "")).map((a) => `poster:${a.slug}`);
    return posters.length ? { names: posters, round: false, radius: SHELF.radius } : null;
  }, [focused, step, fixId, apps]);

  // The cut-out: measured while the beat points at something; a new target once it holds still (a page sliding in,
  // the shelf gliding), then the cut-out glides there; the same target moved (a scroll) is followed at once.
  const [hole, setHole] = useState<Hole | null>(null);
  const hx = useSharedValue(0);
  const hy = useSharedValue(0);
  const hw = useSharedValue(0);
  const hh = useSharedValue(0);
  const hr = useSharedValue(0);
  const dim = useSharedValue(0);
  const key = target?.names.join(",") ?? "";
  useEffect(() => {
    if (!target || away) {
      dim.set(withTiming(0, { duration: TOUR_MS.out }));
      return;
    }
    let seen: WindowRect | null = null;
    let still = 0;
    let shown: string | null = null;
    let live = true;
    let fading: ReturnType<typeof setTimeout> | undefined;
    const place = (r: WindowRect) => {
      const p = TOUR.hole;
      const next: Hole = {
        key,
        x: r.x - p,
        y: r.y - p,
        w: r.width + 2 * p,
        h: r.height + 2 * p,
        r: target.round ? Math.min(r.width, r.height) / 2 + p : Math.max(TOUR.holeMin, target.radius + p),
      };
      // From another target it glides there; under Reduce Motion it fades out where it was and in where it goes.
      const swap = shown == null && dim.get() > 0.5;
      const glide = swap && !reduced;
      const to = (v: typeof hx, n: number) =>
        v.set(glide ? withTiming(n, { duration: TOUR_MS.in, easing: OUT_EXP }) : n);
      const move = () => {
        to(hx, next.x);
        to(hy, next.y);
        to(hw, next.w);
        to(hh, next.h);
        to(hr, next.r);
      };
      if (swap && reduced) {
        const fade = { duration: TOUR_MS.out };
        dim.set(withSequence(withTiming(0, fade), withTiming(1, fade)));
        fading = setTimeout(move, TOUR_MS.out);
      } else {
        move();
        if (shown == null) dim.set(withTiming(1, { duration: reduced ? TOUR_MS.out : TOUR_MS.firstIn }));
      }
      shown = key;
      setHole(next);
    };
    const poll = async () => {
      const r = await measureSpots(target.names);
      if (!live || !r) return;
      const same = sameRect(seen, r);
      seen = r;
      if (shown == null) {
        still = same ? still + 1 : 0;
        if (still >= 1) place(r);
      } else if (!same) place(r);
    };
    void poll();
    const timer = setInterval(() => void poll(), TOUR_MS.polled);
    return () => {
      live = false;
      clearInterval(timer);
      clearTimeout(fading);
    };
    // The target is its names: a new list of the same names is the same target.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, away, reduced]);

  const scrim = useAnimatedProps(() => ({
    d: holePath(width, height, hx.get(), hy.get(), hw.get(), hh.get(), hr.get()),
  }));
  const scrimStyle = useAnimatedStyle(() => ({ opacity: dim.get() }));
  const layer = useAnimatedStyle(
    () => ({ opacity: withTiming(away ? 0 : 1, { duration: away ? TOUR_MS.out : 200 }) }),
    [away],
  );

  const st = tourStep(step, expenses);
  const high = step === STEP.fix && focused;
  const cardPlace = high
    ? { top: insets.top + TOUR.top }
    : { bottom: DOCK_HEIGHT + dockBottom(insets.bottom) + TOUR.gap };
  const words = reduced ? FadeIn.duration(TOUR_MS.out) : SlideInRight.duration(TOUR_MS.in).easing(OUT_EXP);

  return (
    <Animated.View
      entering={FadeIn.duration(reduced ? TOUR_MS.out : TOUR_MS.firstIn)}
      exiting={FadeOut.duration(TOUR_MS.out)}
      pointerEvents={away ? "none" : "box-none"}
      style={[StyleSheet.absoluteFill, layer]}
      testID="tour"
    >
      <Animated.View pointerEvents="none" style={[StyleSheet.absoluteFill, scrimStyle]}>
        <Svg width={width} height={height}>
          <AnimatedPath animatedProps={scrim} fill={theme.scrim} fillRule="evenodd" />
        </Svg>
      </Animated.View>
      {hole && hole.key === key && !away ? <Blockers hole={hole} width={width} height={height} /> : null}
      <Animated.View
        key={high ? "top" : "low"}
        entering={reduced ? FadeIn.duration(TOUR_MS.out) : rise(high ? -16 : 16)}
        layout={reduced ? undefined : LinearTransition.duration(TOUR_MS.in).easing(OUT_EXP)}
        style={[styles.card, cardPlace, { backgroundColor: theme.ink.bg }]}
        testID="tour-card"
      >
        <View style={styles.head}>
          <View
            style={styles.dots}
            accessible
            accessibilityRole="image"
            accessibilityLabel={stepLabel(step)}
            testID="tour-dots"
          >
            {TOUR_STEPS.map((_, i) => (
              <View key={i} style={[styles.dot, { backgroundColor: i === step ? shelf.ink : shelf.dot }]} />
            ))}
          </View>
          {st.last ? null : (
            <PressableScale
              onPress={() => end("skip")}
              feedback="opacity"
              accessibilityRole="button"
              accessibilityLabel="Skip"
              style={styles.skip}
              testID="tour-skip"
            >
              <Text style={[styles.skipWords, { color: shelf.ink2 }]}>Skip</Text>
            </PressableScale>
          )}
        </View>
        <View style={styles.words}>
          <Animated.View key={step} entering={words} exiting={FadeOut.duration(TOUR_MS.out)} style={styles.wordsIn}>
            <Text accessibilityRole="header" style={[styles.title, { color: shelf.ink }]} testID="tour-title">
              {st.title}
            </Text>
            {st.line ? (
              <Text style={[styles.line, { color: shelf.ink2 }]} testID="tour-line">
                {st.line}
              </Text>
            ) : null}
          </Animated.View>
        </View>
        {st.last ? (
          <View style={styles.foot}>
            <Button
              label="Connect"
              variant="brand"
              onPress={() => end("connect")}
              style={styles.button}
              testID="tour-connect"
            />
            <PressableScale
              onPress={() => end("later")}
              feedback="opacity"
              accessibilityRole="button"
              accessibilityLabel="Later"
              style={styles.later}
              testID="tour-later"
            >
              <Text style={[styles.laterWords, { color: shelf.ink2 }]}>Later</Text>
            </PressableScale>
          </View>
        ) : (
          <Button label="Continue" variant="brand" onPress={next} style={styles.button} testID="tour-continue" />
        )}
      </Animated.View>
    </Animated.View>
  );
}

/** Outside the cut-out the dimmed page takes no touch: four still views round it take them all. */
function Blockers({ hole, width, height }: { hole: Hole; width: number; height: number }) {
  const take = () => true;
  const bottom = hole.y + hole.h;
  const right = hole.x + hole.w;
  const boxes = [
    { left: 0, top: 0, width, height: Math.max(0, hole.y) },
    { left: 0, top: bottom, width, height: Math.max(0, height - bottom) },
    { left: 0, top: hole.y, width: Math.max(0, hole.x), height: hole.h },
    { left: right, top: hole.y, width: Math.max(0, width - right), height: hole.h },
  ];
  return (
    <>
      {boxes.map((box, i) => (
        <View
          key={i}
          onStartShouldSetResponder={take}
          style={[styles.block, box]}
          testID={`tour-block-${i}`}
          accessibilityElementsHidden
          importantForAccessibility="no-hide-descendants"
        />
      ))}
    </>
  );
}

const styles = StyleSheet.create({
  card: {
    position: "absolute",
    left: TOUR.side,
    right: TOUR.side,
    paddingHorizontal: TOUR.padX,
    paddingTop: 4,
    paddingBottom: TOUR.padX,
    borderRadius: TOUR.radius,
    borderCurve: "continuous",
    overflow: "hidden",
    // `0 24px 60px rgba(0,0,0,.28), 0 2px 8px rgba(0,0,0,.12)`
    boxShadow: "0 24px 60px rgba(0, 0, 0, 0.28), 0 2px 8px rgba(0, 0, 0, 0.12)",
  },
  head: { minHeight: TOUR.head, flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  dots: { flexDirection: "row", gap: TOUR.dotGap },
  dot: { width: TOUR.dot, height: TOUR.dot, borderRadius: TOUR.dot / 2 },
  skip: { height: 44, marginRight: -8, paddingHorizontal: 8, justifyContent: "center" },
  skipWords: { fontFamily: FONTS.medium, fontSize: 15, lineHeight: 20 },
  words: { paddingTop: 4, paddingBottom: 16 },
  wordsIn: { gap: 4 },
  title: { fontFamily: FONTS.semibold, fontSize: 22, lineHeight: 28, letterSpacing: -0.3 },
  line: { fontFamily: FONTS.regular, fontSize: 15, lineHeight: 20 },
  foot: { gap: 4 },
  button: { minHeight: TOUR.button },
  later: { height: 44, marginBottom: -8, alignItems: "center", justifyContent: "center" },
  laterWords: { fontFamily: FONTS.medium, fontSize: 17, lineHeight: 22 },
  block: { position: "absolute" },
});
