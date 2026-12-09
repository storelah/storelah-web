// The first open's guide as it is drawn (board v127 rounds 94-96, poc.html onbTarget, onbBox, onbMeasure, onbBubble,
// onbPaint and the `.onb` CSS): the scrim with its cut-out, the Messenger-blue bubble, Skip, and what freezes the rest.
// Drawn over the root stack (./Tour.tsx TourHost) and, for the steps on Lunch's preview, inside the preview's own Modal
// (TourOver, in RowDrawer's `over`), so it shows over the card.
import { useQueryClient } from "@tanstack/react-query";
import { usePathname, useRouter } from "expo-router";
import { useCallback, useEffect, useMemo, useState } from "react";
import { StyleSheet, useWindowDimensions, View } from "react-native";
import Animated, {
  Easing,
  FadeIn,
  FadeOut,
  Keyframe,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withTiming,
} from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import Svg, { Path } from "react-native-svg";

import { SHELF } from "@/features/home/layout";
import { useApps } from "@/lib/api/queries/apps";
import { qk } from "@/lib/api/queries/keys";
import { useSession } from "@/lib/auth/session";
import { LINKS } from "@/lib/links";
import { useDockStore } from "@/store/dock";
import { useHomeStore } from "@/store/home";
import { FLOAT_CARD } from "@/ui/FloatCard";
import { PressableScale } from "@/ui/Pressable";
import { Text } from "@/ui/Text";
import {
  COLORS,
  FONTS,
  GUIDE_LOOK,
  GUIDE_SHADOW,
  ON_BRAND,
  PREVIEW_CARD,
  RADII,
  useSchemed,
  useTheme,
} from "@/ui/tokens";
import type { WindowRect } from "@/ui/Menu";

import {
  BUBBLE,
  bubbleAt,
  EXPENSES_TEMPLATE,
  GUIDE,
  GUIDE_PREVIEW,
  guideEnding,
  holeFor,
  isCardStep,
  type Box,
  type GuideEnd,
  type GuideStep,
  type Hole,
  type HoleShape,
  type Tail,
} from "./script";
import { markSeen, sendSeen } from "./seen";
import { measureSpots, onSpotTouched, showSpot } from "./spots";
import { cardNext, endTour, lunchId, setPreview, tourNow, useTour } from "./store";

/** How often the guide reads the app and measures its target (the board's onbTick runs each frame). */
export const POLL_MS = 100;
/** The guide's motion (board onbStart, onbTick, onbEnd, `.onb-hole`). */
export const GUIDE_MS = {
  in: 220,
  inReduced: 90,
  bubble: 400,
  bubbleReduced: 120,
  hole: 260,
  out: 160,
  outReduced: 90,
};
/** A card step's bubble waits for its page to settle after the scroll, at most this long (board onbScroll). */
export const SETTLE_MS = 1200;
/** The bubble (board `.gc`, `.gct`, `.gcs`) and Skip (`.gskip`). */
export const BUBBLE_LOOK = { padX: 16, padY: 10, radius: 20, gap: 16, skip: { height: 44, padX: 18, right: 20 } };
const BUBBLE_EASE = Easing.bezier(0.2, 0.8, 0.2, 1);

/** How the guide ended: on Home, where it is, or by leaving the app (not seen). */
export type Ending = GuideEnd | "left";

/** How it ends, wherever it is drawn: seen (here, then on the account) unless the app was left. */
export function useEnd() {
  const router = useRouter();
  const pathname = usePathname();
  const queryClient = useQueryClient();
  const { me } = useSession();
  const userId = me?.user.id;
  return useCallback(
    (how: Ending) => {
      if (!useTour.getState().on) return;
      if (how !== "left" && userId) {
        markSeen("tour", userId);
        void sendSeen("tour", userId).then((ok) => {
          if (ok) void queryClient.invalidateQueries({ queryKey: qk.me });
        });
      }
      // Ending on Home: from anywhere else (an app page, Settings, the preview) back to it (board onbHome).
      const home = pathname === "/apps" && useHomeStore.getState().focused && !useTour.getState().preview;
      endTour(how !== "left");
      if (how === "home" && !home) router.dismissTo(LINKS.home);
    },
    [userId, queryClient, router, pathname],
  );
}

/** Lunch's preview is open: the guide draws inside its Modal (RowDrawer's `over`), its own dim stepping back. */
export function TourOver({ recordId }: { recordId: string }) {
  const mine = useTour((s) => s.on && lunchId(s.rows) === recordId);
  useEffect(() => {
    if (!mine) return;
    setPreview(recordId);
    return () => setPreview(null);
  }, [mine, recordId]);
  return mine ? <GuideLayer where="preview" /> : null;
}

/** Whether the guide is on one of its preview steps for `recordId`: the preview's dim gives way to the guide's. */
export const useGuideOnPreview = (recordId: string): boolean =>
  useTour((s) => s.on && lunchId(s.rows) === recordId && GUIDE_PREVIEW.includes(s.next ?? "talk"));

/** What a step points at: its spots, the cut-out's shape, and whether it is in the preview's card. */
type Aim = { names: string[]; shape: HoleShape; inCard?: true };

function aimOf(step: GuideStep, lunch: string | null, expenses: string | undefined): Aim | null {
  const card = GUIDE[step].card;
  if (card) return { names: [`card:${card}`], shape: "section" };
  switch (step) {
    case "talk":
      return { names: ["mic"], shape: "round" };
    case "fix":
      return lunch ? { names: [`row:${lunch}`], shape: "band" } : null;
    case "edit":
    case "send":
      return { names: ["preview-voice"], shape: { radius: PREVIEW_CARD.voice.borderRadius }, inCard: true };
    case "close":
      return { names: ["preview-close"], shape: { radius: PREVIEW_CARD.close.radius }, inCard: true };
    case "open":
      return expenses ? { names: [`poster:${expenses}`], shape: { radius: SHELF.radius } } : null;
    case "back":
      return expenses ? { names: [`app-back:${expenses}`], shape: "round" } : null;
    case "ai":
      return { names: ["ai"], shape: "round" };
    case "ai2":
      return { names: ["cais"], shape: { firstRow: RADII.lg } };
    case "here":
      return { names: ["connect:claude", "connect:chatgpt"], shape: { radius: RADII.lg } };
    default:
      return null;
  }
}

/** Where each step is drawn: over the preview's Modal for its three, over the root stack for the rest. */
const drawnIn = (step: GuideStep | null): "root" | "preview" =>
  step && GUIDE_PREVIEW.includes(step) ? "preview" : "root";

/** The scrim with its cut-out, the bubble, Skip and what freezes the rest. */
export function GuideLayer({ where }: { where: "root" | "preview" }) {
  const reduced = useReducedMotion();
  const insets = useSafeAreaInsets();
  const { width, height } = useWindowDimensions();
  const theme = useTheme();
  const look = useSchemed(GUIDE_LOOK);
  const end = useEnd();
  const step = useTour((s) => s.step);
  const next = useTour((s) => s.next);
  const lunch = useTour((s) => lunchId(s.rows));
  const phase = useDockStore((s) => s.phase);
  const apps = useApps().data?.apps;
  const expenses = apps?.find((a) => a.templateSlug === EXPENSES_TEMPLATE)?.slug;

  // The mic at work on the first step: out of the way (its listening UI is the dock's, under this layer), back once it
  // lands. "Then tap Send" shows while it records.
  const busy = phase !== "idle";
  const away = busy && (next === "talk" || (step === null && next === "fix"));
  // The scrim lifts while 12 becomes 15 and while Lunch lands (board `lift`).
  const lift = step === null && (next === "fix" || next === "close");
  const mine = drawnIn(step ?? next) === where;
  const aim = useMemo(
    () => (step && mine && !away ? aimOf(step, lunch, expenses) : null),
    [step, mine, away, lunch, expenses],
  );

  // The target, measured every POLL_MS; a card step's card is scrolled under the bar once and its bubble waits for the
  // page to settle (or SETTLE_MS).
  const key = aim ? `${step}:${aim.names.join(",")}` : "";
  const [seen, setSeen] = useState<Seen | null>(null);
  useEffect(() => {
    if (!aim || !step) return;
    let live = true;
    let last: WindowRect | null = null;
    let settled = false;
    const cardStep = isCardStep(step);
    const since = tourNow();
    if (cardStep) showSpot(aim.names[0]);
    const poll = async () => {
      const [r, c] = await Promise.all([
        measureSpots(aim.names),
        aim.inCard ? measureSpots(["preview-card"]) : Promise.resolve(null),
      ]);
      if (!live) return;
      const still = !!r && sameBox(last, r);
      last = r;
      settled ||= !cardStep || still || reduced || tourNow() - since > SETTLE_MS;
      // The preview card's box runs to its foot under the content (FloatCard's clip pads it).
      const card = c ? { ...c, height: c.height + FLOAT_CARD.foot } : null;
      setSeen((was) =>
        was && was.key === key && was.settled === settled && sameOrNone(was.box, r) && sameOrNone(was.card, card)
          ? was
          : { key, box: r, card, settled },
      );
    };
    void poll();
    const timer = setInterval(() => void poll(), POLL_MS);
    return () => {
      live = false;
      clearInterval(timer);
    };
    // The aim is its key: a new object for the same step and spots is the same aim.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, reduced]);
  const now = seen?.key === key ? seen : null;
  const box = now?.box ?? null;
  const card = now?.card ?? null;
  const settled = !!now?.settled;

  const hole = aim && box ? holeFor(aim.shape, box, width) : null;
  // The bubble's box: a card step's section, else the target's own (board onbBox).
  const near = hole && step && isCardStep(step) ? hole : box;
  const words = step ? GUIDE[step] : null;
  const shown = !!step && !!near && settled && mine && !away && (!busy || (step === "send" && phase === "recording"));

  // On the last bubbles a touch on the connect cards does its real action and ends it where it is.
  useEffect(() => {
    if (step !== "here" || !shown) return;
    return onSpotTouched((name) => {
      if (name.startsWith("connect:")) {
        const how = guideEnding(step, "inside");
        if (how) setTimeout(() => end(how), 0);
      }
    });
  }, [step, shown, end]);

  // Skip sits on the profile button's own box, measured once it is drawn (Home is under every step's screen).
  const [profileY, setProfileY] = useState<number | null>(null);
  useEffect(() => {
    let live = true;
    void measureSpots(["ai"]).then((r) => {
      if (live && r) setProfileY(r.y);
    });
    return () => {
      live = false;
    };
  }, []);

  const dim = useSharedValue(lift ? 0 : 1);
  useEffect(() => {
    dim.set(withTiming(lift || away ? 0 : 1, { duration: GUIDE_MS.hole, easing: Easing.out(Easing.quad) }));
  }, [lift, away, dim]);
  const scrimStyle = useAnimatedStyle(() => ({ opacity: dim.get() }));

  if (!mine) return null;
  const skipTop = profileY ?? insets.top + SKIP_UNDER_STATUS;
  const tapOut = () => {
    if (!shown || !step) return;
    if (isCardStep(step)) return cardNext();
    const how = guideEnding(step, "outside");
    if (how) end(how);
  };
  // It fades in as it starts (board onbStart) and over the preview; back over the page from the preview, its scrim is
  // already there, so it comes back at once.
  const fadesIn = where === "preview" || (step ?? next) === "talk";
  return (
    <Animated.View
      entering={fadesIn ? FadeIn.duration(reduced ? GUIDE_MS.inReduced : GUIDE_MS.in) : undefined}
      exiting={FadeOut.duration(reduced ? GUIDE_MS.outReduced : GUIDE_MS.out)}
      pointerEvents={away ? "none" : "box-none"}
      style={StyleSheet.absoluteFill}
      testID={`tour-${where}`}
    >
      <Animated.View pointerEvents="none" style={[StyleSheet.absoluteFill, scrimStyle]}>
        <Svg width={width} height={height}>
          <Path d={scrimPath(width, height, hole)} fill={look.scrim} fillRule="evenodd" testID="tour-scrim" />
        </Svg>
      </Animated.View>
      {away ? null : step && isCardStep(step) ? (
        <Catcher box={{ x: 0, y: 0, width, height }} onTap={tapOut} testID="tour-catch" />
      ) : (
        <Blockers hole={lift ? null : hole} width={width} height={height} onTap={tapOut} />
      )}
      {step && isCardStep(step) && box && shown ? (
        <ExampleMark box={box} width={width} arrows={GUIDE[step].card === "calendar"} />
      ) : null}
      {shown && words && near ? (
        <Bubble
          key={step}
          step={step}
          near={near}
          card={aim?.inCard ? card : null}
          screen={{ width, height }}
          reduced={reduced}
          onNext={cardNext}
          onDone={() => end(guideEnding(step, "button") ?? "home")}
          onTap={tapOut}
        />
      ) : null}
      {words?.last || away ? null : (
        <PressableScale
          onPress={() => end("home")}
          feedback="opacity"
          accessibilityRole="button"
          accessibilityLabel="Skip"
          style={[styles.skip, { top: skipTop, backgroundColor: theme.ink.bg, boxShadow: GUIDE_SHADOW.skip }]}
          testID="tour-skip"
        >
          <Text style={[styles.skipWords, { color: theme.ink.ink }]}>Skip</Text>
        </PressableScale>
      )}
    </Animated.View>
  );
}

/**
 * Skip sits on the profile button's own box (board fix round 8: 62-106, 20 from the right); until that is measured, as
 * far under the status bar as the board's.
 */
export const SKIP_UNDER_STATUS = 18;

/** What was measured for the aim `key`: the target's box, the preview card's, and whether the page has settled. */
type Seen = { key: string; box: Box | null; card: Box | null; settled: boolean };

const sameOrNone = (a: Box | null, b: Box | null) => (a && b ? sameBox(a, b) : a === b);

const sameBox = (a: Box | null, b: Box) =>
  !!a &&
  Math.abs(a.x - b.x) < 0.5 &&
  Math.abs(a.y - b.y) < 0.5 &&
  Math.abs(a.width - b.width) < 0.5 &&
  Math.abs(a.height - b.height) < 0.5;

/** The scrim over the whole screen with the cut-out as a hole (even-odd), its corners each their own. */
export function scrimPath(width: number, height: number, hole: Hole | null): string {
  const all = `M0 0H${width}V${height}H0Z`;
  if (!hole || hole.width <= 0 || hole.height <= 0) return all;
  const { x, y, width: w, height: h } = hole;
  const [tl, tr, br, bl] = hole.corners.map((r) => Math.max(0, Math.min(r, w / 2, h / 2)));
  return (
    all +
    `M${x + tl} ${y}H${x + w - tr}A${tr} ${tr} 0 0 1 ${x + w} ${y + tr}V${y + h - br}A${br} ${br} 0 0 1 ${x + w - br} ${y + h}` +
    `H${x + bl}A${bl} ${bl} 0 0 1 ${x} ${y + h - bl}V${y + tl}A${tl} ${tl} 0 0 1 ${x + tl} ${y}Z`
  );
}

/** A tap anywhere in `box` is taken: on a card step it moves on. */
function Catcher({ box, onTap, testID }: { box: Box; onTap: () => void; testID: string }) {
  return (
    <View
      onStartShouldSetResponder={() => true}
      onResponderRelease={onTap}
      style={[styles.block, { left: box.x, top: box.y, width: box.width, height: box.height }]}
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      testID={testID}
    />
  );
}

/** Outside the cut-out (all of it while there is none) the page takes no touch; on the last bubbles a tap ends it. */
function Blockers({
  hole,
  width,
  height,
  onTap,
}: {
  hole: Hole | null;
  width: number;
  height: number;
  onTap: () => void;
}) {
  if (!hole) return <Catcher box={{ x: 0, y: 0, width, height }} onTap={onTap} testID="tour-block-all" />;
  const bottom = hole.y + hole.height;
  const right = hole.x + hole.width;
  const boxes: Box[] = [
    { x: 0, y: 0, width, height: Math.max(0, hole.y) },
    { x: 0, y: bottom, width, height: Math.max(0, height - bottom) },
    { x: 0, y: hole.y, width: Math.max(0, hole.x), height: hole.height },
    { x: right, y: hole.y, width: Math.max(0, width - right), height: hole.height },
  ];
  return (
    <>
      {boxes.map((box, i) => (
        <Catcher key={i} box={box} onTap={onTap} testID={`tour-block-${i}`} />
      ))}
    </>
  );
}

/**
 * The poster's small "Example" word on the lit card's title line, at its right end, left of the calendar's arrows
 * (board round 96 `.onb-ex`, onbExMark), in the page's quiet ink.
 */
function ExampleMark({ box, width, arrows }: { box: Box; width: number; arrows: boolean }) {
  const theme = useTheme();
  const right = width - (box.x + box.width) + (arrows ? EXAMPLE_MARK.arrows + EXAMPLE_MARK.beforeArrows : 0);
  return (
    <View pointerEvents="none" style={[styles.example, { top: box.y + EXAMPLE_MARK.top, right }]}>
      <Text style={[styles.exampleWords, { color: theme.secondaryText }]} testID="tour-example">
        Example
      </Text>
    </View>
  );
}

/**
 * Where the Example word sits on a card on the page (renderer/tree/card.tsx `onPage`: a 1 pt hairline, 16 above what it
 * holds; the title line 22 high, board `.ctitle`): its 16 pt line centred on the title, 1 + 16 + 3 down. The calendar's
 * arrows (`.wk-sw`: two 32 pt buttons 8 apart) end that line, the word 12 before them.
 */
export const EXAMPLE_MARK = { top: 20, arrows: 72, beforeArrows: 12 };

/** The bubble's tail (board `.gtail`): 26 × 20, out 6.5 past its side, flipped to the corner nearest the target. */
const TAIL = { width: 26, height: 20, out: 6.5, path: "M6 0C6 10 4 16 0 20C8 20.5 15 20 26 20Z" } as const;
const TAIL_FLIP: Record<Tail, { scaleX: number; scaleY: number }> = {
  bl: { scaleX: 1, scaleY: 1 },
  br: { scaleX: -1, scaleY: 1 },
  tl: { scaleX: 1, scaleY: -1 },
  tr: { scaleX: -1, scaleY: -1 },
};

/** It rises 8 into place and fades in (board onbTick's bubble animation). */
const rise = new Keyframe({
  0: { opacity: 0, transform: [{ translateY: 8 }] },
  100: { opacity: 1, transform: [{ translateY: 0 }], easing: BUBBLE_EASE },
}).duration(GUIDE_MS.bubble);

/** The Messenger-blue bubble (board `.gc`): its words, the words to say in quotes, and Next or the last button. */
function Bubble({
  step,
  near,
  card,
  screen,
  reduced,
  onNext,
  onDone,
  onTap,
}: {
  step: GuideStep;
  near: Box;
  card: Box | null;
  screen: { width: number; height: number };
  reduced: boolean;
  onNext: () => void;
  onDone: () => void;
  onTap: () => void;
}) {
  const g = GUIDE[step];
  const [size, setSize] = useState<{ width: number; height: number } | null>(null);
  const place = size ? bubbleAt(near, size, screen, { up: !!g.up, card }) : null;
  const flip = TAIL_FLIP[place?.tail ?? "bl"];
  const right = place?.tail === "br" || place?.tail === "tr";
  const top = place?.tail === "tl" || place?.tail === "tr";
  // Laid out off screen until its size is known, then placed and brought in.
  return (
    <View
      onLayout={(e) => {
        const { width, height } = e.nativeEvent.layout;
        setSize((was) => (was && was.width === width && was.height === height ? was : { width, height }));
      }}
      pointerEvents="box-none"
      style={[
        styles.slot,
        { maxWidth: screen.width - 2 * BUBBLE.edge },
        place ? { left: place.left, top: place.top } : styles.unplaced,
      ]}
      testID="tour-bubble"
    >
      <Animated.View
        key={place ? "in" : "measuring"}
        entering={place ? (reduced ? FadeIn.duration(GUIDE_MS.bubbleReduced) : rise) : undefined}
        onStartShouldSetResponder={() => !!g.tap}
        onResponderRelease={onTap}
        style={[styles.bubble, { boxShadow: GUIDE_SHADOW.bubble }]}
        accessibilityRole="text"
        testID="tour-bubble-fill"
      >
        <Svg
          width={TAIL.width}
          height={TAIL.height}
          viewBox={`0 0 ${TAIL.width} ${TAIL.height}`}
          style={[
            styles.tail,
            right ? { right: -TAIL.out } : { left: -TAIL.out },
            top ? { top: -0.5 } : { bottom: -0.5 },
            { transform: [{ scaleX: flip.scaleX }, { scaleY: flip.scaleY }] },
          ]}
          pointerEvents="none"
        >
          <Path d={TAIL.path} fill={COLORS.brand} />
        </Svg>
        <View style={styles.bubbleRow}>
          <Text style={styles.bubbleWords} accessibilityLiveRegion="polite" testID="tour-words">
            {g.t}
            {g.b ? <Text style={styles.bubbleWords}>{` “${g.b}”`}</Text> : null}
          </Text>
          {g.card ? (
            <PressableScale
              onPress={onNext}
              feedback="opacity"
              accessibilityRole="button"
              accessibilityLabel="Next"
              style={styles.bubbleButton}
              testID="tour-next"
            >
              <Text style={styles.bubbleButtonWords}>Next</Text>
            </PressableScale>
          ) : null}
          {g.last ? (
            <PressableScale
              onPress={onDone}
              feedback="opacity"
              accessibilityRole="button"
              accessibilityLabel={g.btn ?? "Not now"}
              style={styles.bubbleButton}
              testID="tour-done"
            >
              <Text style={styles.bubbleButtonWords}>{g.btn ?? "Not now"}</Text>
            </PressableScale>
          ) : null}
        </View>
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  block: { position: "absolute" },
  slot: { position: "absolute" },
  bubble: {
    paddingHorizontal: BUBBLE_LOOK.padX,
    paddingVertical: BUBBLE_LOOK.padY,
    borderRadius: BUBBLE_LOOK.radius,
    borderCurve: "continuous",
    backgroundColor: COLORS.brand,
  },
  // Laid out off screen until its size is known, then placed.
  unplaced: { left: 0, top: -1000, opacity: 0 },
  tail: { position: "absolute" },
  bubbleRow: { flexDirection: "row", alignItems: "center", gap: BUBBLE_LOOK.gap },
  bubbleWords: { flexShrink: 1, fontFamily: FONTS.regular, fontSize: 16, lineHeight: 24, color: ON_BRAND },
  bubbleButton: { height: 44, marginVertical: -13, marginRight: -10, paddingHorizontal: 10, justifyContent: "center" },
  bubbleButtonWords: { fontFamily: FONTS.semibold, fontSize: 16, lineHeight: 22, color: ON_BRAND },
  skip: {
    position: "absolute",
    right: BUBBLE_LOOK.skip.right,
    height: BUBBLE_LOOK.skip.height,
    paddingHorizontal: BUBBLE_LOOK.skip.padX,
    borderRadius: BUBBLE_LOOK.skip.height / 2,
    justifyContent: "center",
  },
  skipWords: { fontFamily: FONTS.medium, fontSize: 16, lineHeight: 22 },
  example: { position: "absolute" },
  exampleWords: { fontFamily: FONTS.medium, fontSize: 13, lineHeight: 16 },
});
