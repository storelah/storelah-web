// A row's preview, read before its edit form, the same in every template (`poc.html` viewSheet, round 45: "Just show
// the values"). Round 81 (founder: "make it white popup default"): a plain card in the page's colour, no band. Its top
// row is what it is and the way out: the app's badge (ui/AppBadge) on the leading side, Close on the trailing side; it
// stays put while the rest scrolls. Then the values, never as label and value: the title (a to-do's tick before it, an
// entry's amount on its right), the plain lines (a note), and one badge (round 97, founder: "always have one badge
// present at all times only"): a to-do's due ("Due today, 8 pm", a late one red "Overdue, 13 Nov, 8 pm", "No due date"
// quiet), a spend's category, "Money in". At the card's foot, in thumb reach, one round pill on the leading side, the
// mic and "Edit" (Edit by voice, round 92), and "View info" quiet at its trailing end (round 97: "shouldnt view info be
// placed on the bottom right?"), folding the rest above the foot, each "Label: words" ("List: Work", "Last edited: 5 hr
// ago"); the sheet remembers it while it's open. Round 93 (founder: "expand ... opens that item where it lives, with
// its manual editor"): Expand, beside Close in its grey, is the way to edit by hand: round 96, the item's page over the
// screen it was opened on (./InPlaceEdit.tsx in RowDrawer's page, ./expand.ts). It's drawn in a floating card (round 46b,
// ui/FloatCard.tsx), inside the row's DrawerShell. While the row is on its way, PreviewSkeleton holds its shape. Ticking pops the tick (0.7 →
// 1.15 → 1 over 260 ms, none under Reduce Motion); "View info" turns its chevron and eases the rest in from 6 pt above
// over 200 ms (Reanimated skips it under Reduce Motion, so the rest just appears).
import { useEffect, useRef, type ReactNode } from "react";
import { Pressable, ScrollView, StyleSheet, View, type StyleProp, type ViewStyle } from "react-native";
import { GestureDetector } from "react-native-gesture-handler";
import Animated, {
  Keyframe,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withSequence,
  withTiming,
} from "react-native-reanimated";

import { mixHex } from "@storelah/shared/theme/chart";

import { ChangeByVoice } from "@/features/capture/ChangeByVoice";
import type { PreviewRoll } from "@/features/capture/change-wash";
import { TourSpot } from "@/features/onboarding/spots";
import { CloseGlyph, ChevronDownGlyph, ExpandGlyph, TickGlyph } from "@/renderer/tree/icons";
import { AppBadge } from "@/ui/AppBadge";
import { useFloatCard } from "@/ui/FloatCard";
import { EASE_OUT } from "@/ui/motion";
import { PressableScale } from "@/ui/Pressable";
import { RollText } from "@/ui/RollText";
import { ShimmerBar, useShimmer } from "@/ui/SkeletonCard";
import { NoteText } from "@/ui/NoteText";
import { Text } from "@/ui/Text";
import {
  FONTS,
  PREVIEW_BADGE,
  PREVIEW_CARD,
  TICK_FILL,
  useThemedStyles,
  useUpNextInk,
  type ThemeLook,
} from "@/ui/tokens";

import type { RowViewModel, ViewLine } from "./preview";

/** The tick's pop and the fold's turn. */
const POP_MS = 260;
const TURN_MS = 200;
/** The rest comes in from 6 pt above (`poc.html` sv-more's play). */
const MORE_IN = new Keyframe({
  0: { opacity: 0, transform: [{ translateY: -6 }] },
  100: { opacity: 1, transform: [{ translateY: 0 }], easing: EASE_OUT },
}).duration(TURN_MS);

/** A preview's Expand: what VoiceOver calls it ("Open in To-do") and what it does (round 96: the row's page). */
export type PreviewExpand = { label: string; onPress: () => void };

/**
 * The card's top row (`.sv81 .sv-top`), 16 from its top and outside its scroll, so it stays in view: the app's badge,
 * then Expand (round 93, Lucide's maximize-2) 12 left of Close, each a glyph on a 32 pt soft grey square, 44 to the
 * finger. Editing, the badge alone, in a row still Close's 32 high, so nothing moves (round 48: "Edit keeps the preview
 * exactly as it is").
 */
export function PreviewTop({
  app,
  templateSlug,
  heading,
  expand,
  onClose,
  testID,
}: {
  app: string;
  /** The template the app was made from: its badge's colour. */
  templateSlug: string | null | undefined;
  /**
   * What the card is, read on its badge when it isn't the preview ("Edit to-do, To-do"; the board's `aria-label`); the
   * preview's badge reads as the app's name. Either way the card's heading, as the band's name was.
   */
  heading?: string;
  expand?: PreviewExpand;
  onClose?: () => void;
  testID: string;
}) {
  const themed = useThemedStyles(makeThemed);
  return (
    <View style={styles.top} testID={`${testID}-top`}>
      <View accessible accessibilityRole="header" accessibilityLabel={heading ?? app} testID={`${testID}-app`}>
        <AppBadge name={app} templateSlug={templateSlug} />
      </View>
      <View style={styles.topEnd}>
        {expand ? (
          <PressableScale
            onPress={expand.onPress}
            accessibilityRole="button"
            accessibilityLabel={expand.label}
            style={[styles.close, themed.surface]}
            testID={`${testID}-expand`}
          >
            <ExpandGlyph size={PREVIEW_CARD.close.glyph} color={themed.ink2.color} />
          </PressableScale>
        ) : null}
        {onClose ? (
          // The first open's guide points at it: "Close it" (features/onboarding/spots.tsx).
          <TourSpot name="preview-close">
            <PressableScale
              onPress={onClose}
              accessibilityRole="button"
              accessibilityLabel="Close"
              style={[styles.close, themed.surface]}
              testID={`${testID}-close`}
            >
              <CloseGlyph size={PREVIEW_CARD.close.glyph} color={themed.ink2.color} />
            </PressableScale>
          </TourSpot>
        ) : null}
      </View>
    </View>
  );
}

/**
 * The card's foot (`.sv81 .sv-foot`): its buttons side by side, 8 apart, under the scroll, from the leading side, on
 * their middles; "View info" at its trailing end (round 97).
 */
export function PreviewFoot({ children, testID }: { children: ReactNode; testID?: string }) {
  return (
    <View style={styles.foot} testID={testID}>
      {children}
    </View>
  );
}

/**
 * A to-do's tick before its title, as its rows' ticks: a light grey ring, filled in To-do's orange with a white tick
 * once done (`poc.html` base `.tick`, `--c-spent` under `.td-theme`); it pops as it's ticked.
 */
function Tick({ done, onTick, testID }: { done: boolean; onTick?: () => void; testID: string }) {
  const still = useReducedMotion();
  const scale = useSharedValue(1);
  const was = useRef(done);
  useEffect(() => {
    if (done && !was.current && !still) {
      scale.set(0.7);
      scale.set(
        withSequence(
          withTiming(1.15, { duration: POP_MS * 0.6, easing: EASE_OUT }),
          withTiming(1, { duration: POP_MS * 0.4, easing: EASE_OUT }),
        ),
      );
    }
    was.current = done;
  }, [done, still, scale]);
  const popped = useAnimatedStyle(() => ({ transform: [{ scale: scale.get() }] }));
  const themed = useThemedStyles(makeThemed);
  return (
    <Pressable
      accessibilityRole="checkbox"
      accessibilityLabel={done ? "Mark not done" : "Mark done"}
      accessibilityState={{ checked: done, disabled: !onTick }}
      disabled={!onTick}
      hitSlop={10}
      onPress={onTick}
      testID={`${testID}-tick`}
    >
      <Animated.View
        style={[styles.tick, themed.tickRing, done ? styles.tickDone : null, popped]}
        testID={`${testID}-tick-ring`}
      >
        {done ? <TickGlyph color={PREVIEW_CARD.tickInk} /> : null}
      </Animated.View>
    </Pressable>
  );
}

/**
 * A badge (board v110 `.sv81 .sv-badges .tbadge`, round 82 D): only its words, Medium 12/16 on a 24 pt round grey pill;
 * a late to-do's in red, one saying there's nothing ("No due date", round 97 `.tbadge.empty`) in ink-3, every other in
 * ink-2; VoiceOver hears its label first ("Category, Food") unless they say it.
 */
export function PreviewBadge({ line, roll }: { line: ViewLine; roll?: PreviewRoll }) {
  const themed = useThemedStyles(makeThemed);
  const said = line.text.toLowerCase().includes(line.label.toLowerCase());
  return (
    <View
      style={[styles.badge, themed.surface]}
      accessible
      accessibilityLabel={said ? line.text : `${line.label}, ${line.text}`}
      testID={`preview-badge-${line.label}`}
    >
      <RollText
        value={line.text}
        from={roll?.from.get(`badge:${line.label}`)}
        rollKey={roll?.at}
        style={[styles.badgeWords, themed.ink2, line.empty ? themed.ink3 : null, line.late ? themed.late : null]}
        numberOfLines={1}
        tabular
      />
    </View>
  );
}

/**
 * "View info" and its chevron (board v110, round 83), "Hide info" with it turned up while the rest shows; quiet since
 * round 92 (13/18 Regular in ink-3, the chevron 14, 2 apart). Round 97: the trailing end of its foot row (`.sv-foot
 * .sv-more`, `.sv-acts .sv-more`), on the row's middle, 4 past the edge so its chevron ends on the card's.
 */
export function MoreButton({ open, onPress, testID }: { open: boolean; onPress: () => void; testID: string }) {
  const still = useReducedMotion();
  const turn = useSharedValue(open ? 1 : 0);
  useEffect(() => {
    turn.set(still ? (open ? 1 : 0) : withTiming(open ? 1 : 0, { duration: TURN_MS, easing: EASE_OUT }));
  }, [open, still, turn]);
  const turned = useAnimatedStyle(() => ({ transform: [{ rotate: `${180 * turn.get()}deg` }] }));
  const themed = useThemedStyles(makeThemed);
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ expanded: open }}
      onPress={onPress}
      style={styles.more}
      testID={`${testID}-more`}
    >
      <Text style={[styles.moreWords, themed.ink3]}>{open ? "Hide info" : "View info"}</Text>
      <Animated.View style={turned}>
        <ChevronDownGlyph color={themed.ink3.color} />
      </Animated.View>
    </Pressable>
  );
}

/** One of View info's lines, "Label: words" (`.sv-extra p`); a change rolls its words (`.sv-iv`), never its label. */
export function MoreLine({ line, roll }: { line: ViewLine; roll?: PreviewRoll }) {
  const themed = useThemedStyles(makeThemed);
  return (
    <RollText
      lead={`${line.label}: `}
      value={line.text}
      from={roll?.from.get(`more:${line.label}`)}
      rollKey={roll?.at}
      style={[styles.extraWords, themed.secondary]}
      tabular
      testID={`preview-${line.label}`}
    />
  );
}

/**
 * What "View info" folds, above the foot row (round 97), each "Label: words", easing in from 6 pt above; `children` in
 * their place, an editor's (InPlaceEdit's "List:" and its badge).
 */
export function MoreLines({
  lines = [],
  roll,
  children,
  style,
  testID,
}: {
  lines?: readonly ViewLine[];
  /** What a change just moved, rolled once. */
  roll?: PreviewRoll;
  children?: ReactNode;
  style?: StyleProp<ViewStyle>;
  testID: string;
}) {
  return (
    <Animated.View entering={MORE_IN} style={[styles.extra, style]} testID={`${testID}-extra`}>
      {children ?? lines.map((line) => <MoreLine key={line.label} line={line} roll={roll} />)}
    </Animated.View>
  );
}

export function RowPreview({
  model,
  app,
  templateSlug,
  more,
  onMore,
  onClose,
  expand,
  onTick,
  voice,
  roll,
  testID = "row-preview",
}: {
  model: RowViewModel;
  /** The app's name, on its badge over the title. */
  app: string;
  /** The template the app was made from: its badge's colour. */
  templateSlug: string | null | undefined;
  /** Whether the rest shows: kept by the sheet, so it stays while the sheet is open. */
  more: boolean;
  onMore: () => void;
  onClose: () => void;
  /** Expand, beside Close: the item's page, its form open (round 96, RowDrawer); none where it can't be changed. */
  expand?: PreviewExpand;
  onTick?: () => void;
  /** The entry "Edit by voice" changes (a to-do, a spend), or none: no mic (B3, features/capture/ChangeByVoice.tsx). */
  voice?: string;
  /**
   * What a change (spoken or by hand) just moved, its characters that changed rolled once (round 94, no colour flash;
   * features/capture/change-wash.tsx, ui/RollText.tsx).
   */
  roll?: PreviewRoll;
  testID?: string;
}) {
  const card = useFloatCard();
  const themed = useThemedStyles(makeThemed);
  const foot = !!voice || model.more.length > 0;
  const body = (
    <ScrollView
      style={styles.scroll}
      contentContainerStyle={[styles.body, foot ? styles.overFoot : null]}
      bounces={false}
      // In a floating card, long content scrolls under the top row, and a swipe down closes the card only from its top.
      onScroll={card ? (e) => card.scrollY.set(e.nativeEvent.contentOffset.y) : undefined}
      scrollEventThrottle={16}
    >
      <View style={styles.titleRow}>
        {model.done !== null ? <Tick done={model.done} onTick={onTick} testID={testID} /> : null}
        <RollText
          value={model.title}
          from={roll?.from.get("title")}
          rollKey={roll?.at}
          style={[styles.title, themed.ink, model.done ? [styles.titleDone, themed.secondary] : null]}
          testID={`${testID}-title`}
        />
        {model.amount ? (
          <RollText
            value={model.amount}
            from={roll?.from.get("amount")}
            rollKey={roll?.at}
            style={[styles.amount, themed.ink]}
            tabular
            testID={`${testID}-amount`}
          />
        ) : null}
      </View>
      {/* Round 97: a note drawn in full, its marks, bullets and numbers formatted (board noteHtml). */}
      {model.rows.map((line) => (
        <NoteText
          key={line.label}
          note={line.text}
          style={[styles.words, themed.ink2, line.late ? themed.late : null]}
          containerStyle={styles.wordsAt}
          testID={`preview-${line.label}`}
        />
      ))}
      {model.badges.length ? (
        <View style={styles.badges} testID={`${testID}-badges`}>
          {model.badges.map((line) => (
            <PreviewBadge key={line.label} line={line} roll={roll} />
          ))}
        </View>
      ) : null}
      {more && model.more.length ? <MoreLines lines={model.more} roll={roll} testID={testID} /> : null}
    </ScrollView>
  );
  return (
    <View style={styles.sheet} testID={testID}>
      <PreviewTop app={app} templateSlug={templateSlug} expand={expand} onClose={onClose} testID={testID} />
      {/* In a floating card the scroll keeps its own drags alongside the card's swipe down (ui/FloatCard.tsx). */}
      {card ? <GestureDetector gesture={card.scroll}>{body}</GestureDetector> : body}
      {foot ? (
        <PreviewFoot testID={`${testID}-foot`}>
          {voice ? (
            // The first open's guide points at it: "Tap Edit and say", "Then tap Send".
            <TourSpot name="preview-voice">
              <ChangeByVoice recordId={voice} testID={`${testID}-voice`} />
            </TourSpot>
          ) : null}
          {model.more.length ? <MoreButton open={more} onPress={onMore} testID={testID} /> : null}
        </PreviewFoot>
      ) : null}
    </View>
  );
}

/** The preview's shape while its row is on its way: the top row (the app's badge, Close), a title, a line, its badge. */
export function PreviewSkeleton({
  app,
  templateSlug,
  onClose,
  testID,
}: {
  app: string;
  templateSlug: string | null | undefined;
  onClose: () => void;
  testID: string;
}) {
  const sweep = useShimmer();
  const ink = useUpNextInk();
  return (
    <View
      style={styles.sheet}
      accessible
      accessibilityLabel="Loading this row"
      accessibilityState={{ busy: true }}
      testID={testID}
    >
      <PreviewTop app={app} templateSlug={templateSlug} onClose={onClose} testID={testID} />
      <View style={styles.body}>
        <ShimmerBar width="70%" height={28} radius={8} sweep={sweep} ink={ink} />
        <ShimmerBar width="90%" height={18} radius={6} sweep={sweep} ink={ink} />
        <View style={styles.badges}>
          <ShimmerBar
            width={96}
            height={PREVIEW_BADGE.pill.height}
            radius={PREVIEW_BADGE.pill.height / 2}
            sweep={sweep}
            ink={ink}
          />
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  // `.sheet-up.read.sv`: 16 in at the sides; the card keeps 20 under it.
  sheet: { flexShrink: 1, minHeight: 0, paddingHorizontal: 16 },
  // `.sv81 .sv-top`: 16 from the card's top, the badge and Close at its ends, level on their middles; Close's 32 high
  // with or without it, so editing moves nothing.
  top: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 12,
    minHeight: PREVIEW_CARD.top + PREVIEW_CARD.close.size,
    paddingTop: PREVIEW_CARD.top,
  },
  // `.sv-tb`: Expand 12 left of Close.
  topEnd: { flexDirection: "row", alignItems: "center", gap: PREVIEW_CARD.expandGap },
  // `.x-btn`: a 32 square with 10 corners on the soft grey.
  close: {
    width: PREVIEW_CARD.close.size,
    height: PREVIEW_CARD.close.size,
    borderRadius: PREVIEW_CARD.close.radius,
    borderCurve: "continuous",
    alignItems: "center",
    justifyContent: "center",
  },
  scroll: { flexGrow: 0, flexShrink: 1 },
  // `.sheet-up.sv`'s grid: 14 between its parts, each part's own margin pulling it in from there; the title 10 under
  // the top row.
  body: { gap: 14, paddingTop: PREVIEW_CARD.underTop },
  overFoot: { paddingBottom: PREVIEW_CARD.overFoot.inScroll },
  // `.sv81 .sv-foot`: its buttons, 8 apart, from the leading side, on their middles, 18 under the rest.
  foot: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "flex-start",
    gap: PREVIEW_CARD.foot.gap,
    marginTop: PREVIEW_CARD.overFoot.out,
  },
  // `.sv-head`: the tick, the title and the amount, 12 apart, at the top of the line.
  titleRow: { flexDirection: "row", alignItems: "flex-start", gap: 12 },
  title: {
    flex: 1,
    minWidth: 0,
    fontFamily: FONTS.semibold,
    fontSize: 22,
    lineHeight: 28,
    letterSpacing: -0.3,
  },
  titleDone: { textDecorationLine: "line-through" },
  amount: {
    flexShrink: 0,
    fontFamily: FONTS.semibold,
    fontSize: 22,
    lineHeight: 28,
    letterSpacing: -0.3,
  },
  // `.sv-head .tick`, the base `.tick`: 24 round, a 1.5 ring in `--tick-ring`; 2 down, on the title's line.
  tick: {
    width: 24,
    height: 24,
    marginTop: 2,
    borderRadius: 12,
    borderWidth: 1.5,
    alignItems: "center",
    justifyContent: "center",
  },
  // `.tick[aria-pressed="true"]`: filled in `--c-spent`, To-do's orange under `.td-theme`, with a white tick.
  tickDone: { backgroundColor: TICK_FILL, borderColor: TICK_FILL },
  // `.sv-note`: plain words 16/22, 10 under the title (the grid's 14, 4 back).
  words: { fontFamily: FONTS.regular, fontSize: 16, lineHeight: 22 },
  wordsAt: { marginTop: -4 },
  // `.sv-badges`: 14 under what's above, 6 apart, wrapping.
  badges: { flexDirection: "row", flexWrap: "wrap", gap: 6 },
  badge: PREVIEW_BADGE.pill,
  badgeWords: PREVIEW_BADGE.words,
  // `.sv-foot .sv-more` (round 97): the foot row's trailing end, on its middle, 44 high, 4 in at its sides and 4 out
  // past the right edge, so its chevron ends on the card's edge.
  more: {
    flexShrink: 0,
    alignSelf: "center",
    flexDirection: "row",
    alignItems: "center",
    gap: PREVIEW_CARD.more.gap,
    minHeight: 44,
    paddingHorizontal: 4,
    marginLeft: "auto",
    marginRight: -4,
  },
  moreWords: {
    fontFamily: PREVIEW_CARD.more.fontFamily,
    fontSize: PREVIEW_CARD.more.fontSize,
    lineHeight: PREVIEW_CARD.more.lineHeight,
  },
  // `.sv-extra`: "Label: words", quiet, from the left, 10 under the badges (the grid's 14, 4 back), above the foot.
  extra: { gap: 4, marginTop: -4 },
  extraWords: { fontFamily: FONTS.regular, fontSize: 15, lineHeight: 20 },
});

// Colour only, one set per scheme (useThemedStyles): the page's inks and soft grey (Close's square, a badge), the empty
// tick's ring, and a late value's red (`--c-over-ink`: the red mixed a fifth toward the ink in light, the lighter red
// itself in dark).
const makeThemed = (t: ThemeLook) =>
  StyleSheet.create({
    ink: { color: t.ink.ink },
    ink2: { color: t.ink.ink2 },
    ink3: { color: t.ink.ink3 },
    secondary: { color: t.secondaryText },
    surface: { backgroundColor: t.ink.surface },
    tickRing: { borderColor: t.tickRing },
    late: { color: t.dark ? t.over : mixHex(t.over, t.ink.ink, 0.8) },
  });
