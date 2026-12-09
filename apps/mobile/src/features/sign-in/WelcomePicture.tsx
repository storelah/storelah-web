// Sign in's picture (Templates board v127 round 96, `r96Picture()` and its `.au-wel .r96-*` CSS): one picture that says
// both things the app does. A reminder lands at the top with a die-cut bell sticker; the week's spending stands in the
// middle as bars on a white floor; a question about it at the bottom ("How much on food this week?", the person's own
// message in Messenger blue) and the answer taken from it ("RM 86, mostly lunches", from Expenses). The cards are white,
// in the light theme's ink, in both themes. Example words only: nothing here is the person's data.
import type { ReactNode } from "react";
import { StyleSheet, View } from "react-native";
import Animated, { useAnimatedStyle, type SharedValue } from "react-native-reanimated";
import Svg, {
  Circle,
  Defs,
  Ellipse,
  FeDropShadow,
  Filter,
  G,
  Path,
  RadialGradient,
  Rect,
  Stop,
} from "react-native-svg";

import { EXPENSES_SLUG } from "@storelah/shared/templates/expenses";

import { AppBadge } from "@/ui/AppBadge";
import { CapTextScale, Text } from "@/ui/Text";
import { COLORS, FONTS, ON_BRAND, SIGN_IN, THEME, lookOf } from "@/ui/tokens";

import { cardAt, weekAt } from "./weekLoop";

const TODO_SLUG = "todo";

/** The light theme's ink, which the white cards keep in the dark theme too (`.r96-st`'s own --ink, --ink-2, --ink-3). */
const CARD_INK = { ink: THEME.light.ink.ink, ink2: THEME.light.ink.ink2, ink3: THEME.light.secondaryText } as const;

/** The week the picture shows, RM a day Monday to Sunday (`R96_FOOD`, `R96_REST`): food adds up to 86. */
export const WEEK = { food: [9, 14, 11, 15, 13, 16, 8], rest: [22, 8, 30, 12, 26, 41, 18] } as const;

/** The words, as the board has them. */
export const PICTURE_WORDS = {
  reminder: "Call the dentist",
  now: "now",
  when: "Today, 4 pm",
  question: "How much on food this week?",
  amount: "RM 86",
  answer: ", mostly lunches",
  entries: "11 entries this week",
  label:
    "A reminder: Call the dentist, today at 4 pm. A week of spending as bars, and a question about it, How much on food this week? Answered from Expenses: RM 86, mostly lunches.",
} as const;

/**
 * The still drawing of the week (the board's SVG that stands until three.js draws, and for good without it): each day a
 * white bar with its food part in Expenses' colour on top, on a soft white floor with a shadow under it. 394 × 240,
 * centred in the slot it fills.
 */
export function WeekStill() {
  const fill = lookOf(EXPENSES_SLUG).poster.badge.fill;
  const max = Math.max(...WEEK.food.map((f, i) => f + WEEK.rest[i]));
  return (
    <Svg width="100%" height="100%" viewBox="0 0 394 240" preserveAspectRatio="xMidYMid meet" testID="week-still">
      <Defs>
        <RadialGradient id="r96sh" cx="50%" cy="50%" rx="50%" ry="50%" fx="50%" fy="50%">
          <Stop offset="0" stopColor={SIGN_IN.shade} stopOpacity={0.45} />
          <Stop offset="1" stopColor={SIGN_IN.shade} stopOpacity={0} />
        </RadialGradient>
      </Defs>
      <Ellipse cx={197} cy={214} rx={190} ry={20} fill="url(#r96sh)" />
      <Rect x={40} y={182} width={314} height={26} rx={13} fill={SIGN_IN.floor} />
      {WEEK.food.map((f, i) => {
        const x = 63 + i * 40;
        const hr = (WEEK.rest[i] / max) * 128;
        const hf = (f / max) * 128;
        const y = 186 - hr - hf;
        return (
          <G key={i}>
            <Rect x={x} y={y + hf - 8} width={28} height={hr + 12} rx={8} fill={SIGN_IN.white} />
            <Rect
              x={x}
              y={y}
              width={28}
              height={hf}
              rx={8}
              fill={fill}
              stroke={SIGN_IN.white}
              strokeOpacity={0.9}
              strokeWidth={1.5}
            />
          </G>
        );
      })}
    </Svg>
  );
}

const BELL =
  "M23 7c-7 0-12 5.5-12 12.5V27c0 2.6-1.4 4.8-3.6 6.2-.9.6-.5 2 .6 2h30c1.1 0 1.5-1.4.6-2-2.2-1.4-3.6-3.6-3.6-6.2v-7.5C35 12.5 30 7 23 7z";

/** A colour at `k` of its brightness (CSS `filter: brightness(k)`): the bell's clapper in its shade. */
function brightness(hex: string, k: number): string {
  const n = parseInt(hex.slice(1), 16);
  const ch = (shift: number) =>
    Math.round(((n >> shift) & 255) * k)
      .toString(16)
      .padStart(2, "0");
  return `#${ch(16)}${ch(8)}${ch(0)}`;
}

/**
 * The die-cut bell sticker: To-do's amber bell with a white rim, a shine and a soft shadow, tilted 8° to the left. `art`
 * takes the drawn bell's place (the 3D one, once the live week draws), at the same 66 square; it swings with the loop.
 */
function BellSticker({ art, clock }: { art?: ReactNode; clock?: SharedValue<number> }) {
  const amber = lookOf(TODO_SLUG).poster.badge.fill;
  const swing = useAnimatedStyle(() => {
    if (!clock) return {};
    return { transform: [{ rotate: `${-8 + weekAt(clock.get()).swing}deg` }] };
  });
  return (
    <View style={styles.sticker}>
      <Animated.View style={[styles.stickerArt, swing]}>
        {art ?? (
          <Svg width={66} height={66} viewBox="-10 -10 66 66">
            <Defs>
              <Filter id="r96bell" filterUnits="userSpaceOnUse" x={-10} y={-10} width={66} height={66}>
                <FeDropShadow dx={0} dy={2} stdDeviation={1.5} floodColor={SIGN_IN.shade} floodOpacity={0.35} />
              </Filter>
            </Defs>
            <G filter="url(#r96bell)">
              <G stroke={SIGN_IN.white} strokeWidth={8} strokeLinejoin="round" fill={SIGN_IN.white}>
                <Path d={BELL} />
                <Circle cx={23} cy={38} r={4.5} />
                <Circle cx={23} cy={5} r={3} />
              </G>
              <Path fill={amber} d={BELL} />
              <Circle cx={23} cy={38} r={4.5} fill={brightness(amber, 0.7)} />
              <Circle cx={23} cy={5} r={3} fill={amber} />
              <Path
                d="M16 13c1.6-2 3.6-3 6-3.2"
                stroke={SIGN_IN.white}
                strokeOpacity={0.7}
                strokeWidth={2.4}
                strokeLinecap="round"
                fill="none"
              />
            </G>
          </Svg>
        )}
      </Animated.View>
    </View>
  );
}

/**
 * The picture, filling the mesh under the wordmark. `week` is what stands in the bars' slot between the two cards: the
 * still drawing by default; a live (three.js) scene can take its place. Whatever is given fills the slot and reaches 10
 * past it at the top and the bottom, under the cards (`.r96-gl > canvas, svg`). `clock` is the loop's time in ms
 * (weekLoop.ts): the cards come and go with it and the bell swings (`r96Paint`); without it they stand composed.
 * `sticker` takes the drawn bell's place.
 */
export function WelcomePicture({
  week,
  clock,
  sticker,
}: {
  week?: ReactNode;
  clock?: SharedValue<number>;
  sticker?: ReactNode;
}) {
  const note = useAnimatedStyle(() => (clock ? cardAt(weekAt(clock.get()).n, -16) : {}));
  const question = useAnimatedStyle(() => (clock ? cardAt(weekAt(clock.get()).q, 10) : {}));
  const answer = useAnimatedStyle(() => (clock ? cardAt(weekAt(clock.get()).a, 10) : {}));
  return (
    // Read as one picture with its own label; its words are drawn at their size, as a picture's are.
    <CapTextScale max={1}>
      <View
        style={styles.picture}
        accessible
        accessibilityRole="image"
        accessibilityLabel={PICTURE_WORDS.label}
        testID="sign-in-picture"
      >
        <Animated.View style={[styles.card, styles.note, note]}>
          <BellSticker art={sticker} clock={clock} />
          <View style={styles.noteWords}>
            <View style={styles.noteTop}>
              <Text style={styles.noteTitle} numberOfLines={1}>
                {PICTURE_WORDS.reminder}
              </Text>
              <Text style={styles.time}>{PICTURE_WORDS.now}</Text>
            </View>
            <View style={styles.from}>
              <AppBadge name="To-do" templateSlug={TODO_SLUG} />
              <Text style={styles.fromWords}>{PICTURE_WORDS.when}</Text>
            </View>
          </View>
        </Animated.View>
        <View style={styles.slot} testID="sign-in-week-slot">
          <View style={styles.slotFill}>{week ?? <WeekStill />}</View>
        </View>
        <View style={styles.qa}>
          <Animated.View style={[styles.question, question]} testID="sign-in-question">
            <Text style={styles.questionWords}>{PICTURE_WORDS.question}</Text>
          </Animated.View>
          <Animated.View style={[styles.card, styles.answer, answer]}>
            <Text style={styles.answerWords}>
              <Text style={styles.amount}>{PICTURE_WORDS.amount}</Text>
              {PICTURE_WORDS.answer}
            </Text>
            <View style={styles.from}>
              <AppBadge name="Expenses" templateSlug={EXPENSES_SLUG} />
              <Text style={styles.fromWords}>{PICTURE_WORDS.entries}</Text>
            </View>
          </Animated.View>
        </View>
      </View>
    </CapTextScale>
  );
}

const styles = StyleSheet.create({
  // `.demo.r96`: out to the mesh's edges (its 20 in given back), 24 under the wordmark; `.r96-st`'s three rows.
  picture: { flex: 1, minHeight: 0, marginHorizontal: -20, paddingTop: 24 },
  // `.r96-card`: white, lifted in a deep shade of the brand blue.
  card: { backgroundColor: SIGN_IN.white, boxShadow: SIGN_IN.cardShadow },
  // `.r96-note`: 20 in from the sides, the sticker's 44 column 14 from the words, 12 16 12 14 inside, 22 corners.
  note: {
    zIndex: 2,
    marginHorizontal: 20,
    flexDirection: "row",
    alignItems: "center",
    gap: 14,
    paddingTop: 12,
    paddingRight: 16,
    paddingBottom: 12,
    paddingLeft: 14,
    borderRadius: 22,
    borderCurve: "continuous",
  },
  // `.r96-stk`: a 44 square; the 66 sticker hangs 11 over each side, turned -8° about a point 18% down its middle.
  sticker: { width: 44, height: 44 },
  stickerArt: {
    position: "absolute",
    left: -11,
    top: -11,
    width: 66,
    height: 66,
    transform: [{ rotate: "-8deg" }],
    transformOrigin: "50% 18%",
  },
  noteWords: { flex: 1, minWidth: 0 },
  noteTop: { flexDirection: "row", alignItems: "baseline", justifyContent: "space-between", gap: 8 },
  noteTitle: {
    flexShrink: 1,
    fontFamily: FONTS.semibold,
    fontSize: 16,
    lineHeight: 22,
    color: CARD_INK.ink,
  },
  time: { flexShrink: 0, fontFamily: FONTS.regular, fontSize: 13, lineHeight: 18, color: CARD_INK.ink3 },
  // `.r96-n2`, `.r96-a2`: the app's badge 8 from its words, 4 under the line above.
  from: { flexDirection: "row", alignItems: "center", gap: 8, marginTop: 4 },
  fromWords: { flexShrink: 1, fontFamily: FONTS.regular, fontSize: 14, lineHeight: 20, color: CARD_INK.ink2 },
  // `.r96-gl`: the middle row, at least 140 tall, taking what is left.
  slot: { flex: 1, minHeight: 140 },
  slotFill: { position: "absolute", left: 0, right: 0, top: -10, bottom: -10 },
  // `.r96-qa`: 20 in, 8 apart.
  qa: { zIndex: 2, gap: 8, paddingHorizontal: 20 },
  question: {
    alignSelf: "flex-end",
    maxWidth: "82%",
    paddingVertical: 9,
    paddingHorizontal: 14,
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
    borderBottomRightRadius: 6,
    borderBottomLeftRadius: 20,
    backgroundColor: COLORS.brand,
    boxShadow: SIGN_IN.questionShadow,
  },
  questionWords: { fontFamily: FONTS.regular, fontSize: 16, lineHeight: 22, color: ON_BRAND },
  answer: {
    alignSelf: "flex-start",
    paddingVertical: 12,
    paddingHorizontal: 16,
    borderTopLeftRadius: 6,
    borderTopRightRadius: 20,
    borderBottomRightRadius: 20,
    borderBottomLeftRadius: 20,
  },
  answerWords: { fontFamily: FONTS.regular, fontSize: 16, lineHeight: 22, color: CARD_INK.ink2 },
  amount: {
    fontFamily: FONTS.semibold,
    fontSize: 20,
    lineHeight: 22,
    letterSpacing: -0.2,
    fontVariant: ["tabular-nums"],
    color: CARD_INK.ink,
  },
});
