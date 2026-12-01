// A row's preview, read before its edit form, the same in every template (`poc.html` viewSheet, round 45: "Just show
// the values"): a band in the app's palette with its rings, as on Home, holding only a glass ✕, the app's name and a
// white Edit pill. Under it the values, never as label and value: the title (a to-do's tick before it, an entry's
// amount on its right), the plain lines (a note), then the badges ("Food", a spend's day "Today"; "Due today, 8 pm", a
// late one red). "Show more", on the right, folds the rest, each "Label: words" ("Last edited: 5 hr ago"); the sheet
// remembers it while it's open. It's drawn in a floating card (round 46b, ui/FloatCard.tsx: no grab handle, long
// content scrolling under the band), inside the row's DrawerShell, so Edit brings the form up in its place. While the row
// is on its way, PreviewSkeleton holds its shape. Ticking pops the tick (0.7 → 1.15 → 1 over 260 ms, none under Reduce
// Motion); "Show more" turns its chevron and eases the rest in from 6 pt above over 200 ms (Reanimated skips it under
// Reduce Motion, so the rest just appears).
import { useEffect, useRef, type ReactNode } from "react";
import { Pressable, ScrollView, StyleSheet, View } from "react-native";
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
import { WashFill, Washed, type PreviewWash } from "@/features/capture/change-wash";
import { CloseGlyph, ChevronDownGlyph, TickGlyph } from "@/renderer/tree/icons";
import { useFloatCard } from "@/ui/FloatCard";
import { EASE_OUT } from "@/ui/motion";
import { PaletteRings } from "@/ui/PaletteRings";
import { ShimmerBar, useShimmer } from "@/ui/SkeletonCard";
import { Text } from "@/ui/Text";
import {
  FONTS,
  ON_BAND,
  RINGS,
  PREVIEW_BADGE,
  TICK_FILL,
  useLook,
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

/** The band: the app's darkest step, its other four rippling in from the top-right corner, a shade on its text side. */
export function Band({ children }: { children: ReactNode }) {
  const { palette } = useLook();
  const [ground, ...rings] = palette.steps;
  // A floating card has no grab handle: it closes by its ✕, the dimmed page or a swipe down.
  const floating = useFloatCard() !== null;
  return (
    <View
      style={[
        styles.band,
        { backgroundColor: ground },
        palette.shade ? { experimental_backgroundImage: palette.shade } : null,
      ]}
    >
      <PaletteRings colors={rings} radii={RINGS.templateCard} />
      {floating ? null : <View style={styles.grab} />}
      {children}
    </View>
  );
}

/**
 * The band's bar: the glass ✕ that closes the sheet, the app's name centred as the sheet's heading, and Edit when the
 * row can be changed.
 */
function BandBar({
  app,
  onClose,
  onEdit,
  voice,
  testID,
}: {
  app: string;
  onClose: () => void;
  onEdit?: () => void;
  /** The entry "Change by voice" changes, for its mic beside Edit (B3, round 76). */
  voice?: string;
  testID: string;
}) {
  const { palette } = useLook();
  return (
    <View style={styles.bar}>
      <Text style={styles.app} numberOfLines={1} accessibilityRole="header" testID={`${testID}-app`}>
        {app}
      </Text>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Close"
        hitSlop={8}
        onPress={onClose}
        style={({ pressed }) => [styles.close, pressed ? styles.down : null]}
        testID={`${testID}-close`}
      >
        <CloseGlyph size={16} color={ON_BAND.white} />
      </Pressable>
      <View style={styles.right}>
        {voice ? <ChangeByVoice recordId={voice} testID={`${testID}-voice`} /> : null}
        {onEdit ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Edit"
            onPress={onEdit}
            style={({ pressed }) => [styles.edit, pressed ? styles.down : null]}
            testID={`${testID}-edit`}
          >
            <Text style={[styles.editWords, { color: palette.steps[0] }]}>Edit</Text>
          </Pressable>
        ) : null}
      </View>
    </View>
  );
}

/**
 * The band while the card is the row's form (board v93 rounds 47 and 48, `.sv-card` editing): Cancel on the left, the
 * app's name centred, and Done, the white pill, saving it.
 */
export function EditBar({
  app,
  label,
  busy,
  disabled = false,
  onCancel,
  onDone,
}: {
  app: string;
  /** What the card is now, for VoiceOver ("Edit spend"; the board's `aria-label`). */
  label: string;
  busy: boolean;
  /** A rule of the form breaks (board v103 svCheck): Done is off until it's put right. */
  disabled?: boolean;
  onCancel: () => void;
  onDone: () => void;
}) {
  const { palette } = useLook();
  return (
    <View style={styles.bar}>
      <Text
        style={styles.app}
        numberOfLines={1}
        accessibilityRole="header"
        accessibilityLabel={`${label}, ${app}`}
        testID="row-edit-app"
      >
        {app}
      </Text>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Cancel"
        hitSlop={8}
        onPress={onCancel}
        style={({ pressed }) => [styles.cancel, pressed ? styles.down : null]}
        testID="row-drawer-close"
      >
        <Text style={styles.cancelWords}>Cancel</Text>
      </Pressable>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Done"
        accessibilityState={{ busy, disabled }}
        disabled={busy || disabled}
        onPress={onDone}
        style={({ pressed }) => [styles.edit, pressed || busy ? styles.down : null, disabled ? styles.off : null]}
        testID="row-save"
      >
        <Text style={[styles.editWords, { color: palette.steps[0] }]}>Done</Text>
      </Pressable>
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
        {done ? <TickGlyph color={ON_BAND.white} /> : null}
      </Animated.View>
    </Pressable>
  );
}

/**
 * A badge (board v103 `#display .tbadge`): only its words, Medium 12/16 on a 20 pt grey pill; a late to-do's in red, a
 * strong one ("High priority", `.tbadge.pri-high`, round 54's rule) in the app's ink on the same grey; VoiceOver hears
 * its label first ("List, Work") unless they say it.
 */
function Badge({ line, wash }: { line: ViewLine; wash?: PreviewWash }) {
  const { accentInk } = useLook();
  const themed = useThemedStyles(makeThemed);
  const said = line.text.toLowerCase().includes(line.label.toLowerCase());
  return (
    <View
      style={[styles.badge, themed.badge]}
      accessible
      accessibilityLabel={said ? line.text : `${line.label}, ${line.text}`}
      testID={`preview-badge-${line.label}`}
    >
      <WashFill wash={wash} slot={`badge:${line.label}`} radius={PREVIEW_BADGE.pill.borderRadius} />
      <Text
        style={[
          styles.badgeWords,
          themed.ink2,
          line.late ? themed.late : null,
          line.strong ? { color: accentInk } : null,
        ]}
        numberOfLines={1}
        tabular
      >
        {line.text}
      </Text>
    </View>
  );
}

/** "Show more" and its chevron, turned up while the rest shows. */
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
      hitSlop={{ top: 6, bottom: 6 }}
      style={styles.more}
      testID={`${testID}-more`}
    >
      <Text style={[styles.moreWords, themed.ink2]}>{open ? "Show less" : "Show more"}</Text>
      <Animated.View style={turned}>
        <ChevronDownGlyph color={themed.ink2.color} />
      </Animated.View>
    </Pressable>
  );
}

/** What "Show more" folds, each "Label: words", easing in from 6 pt above. */
export function MoreLines({ lines, testID }: { lines: readonly ViewLine[]; testID: string }) {
  const themed = useThemedStyles(makeThemed);
  return (
    <Animated.View entering={MORE_IN} style={styles.extra} testID={`${testID}-extra`}>
      {lines.map((line) => (
        <Text key={line.label} style={[styles.extraWords, themed.secondary]} tabular testID={`preview-${line.label}`}>
          {`${line.label}: ${line.text}`}
        </Text>
      ))}
    </Animated.View>
  );
}

export function RowPreview({
  model,
  app,
  more,
  onMore,
  onClose,
  onEdit,
  onTick,
  voice,
  wash,
  testID = "row-preview",
}: {
  model: RowViewModel;
  /** The app's name, over the title. */
  app: string;
  /** Whether the rest shows: kept by the sheet, so it stays while the sheet is open. */
  more: boolean;
  onMore: () => void;
  onClose: () => void;
  /** None for a row that can't be changed here (a read-only session). */
  onEdit?: () => void;
  onTick?: () => void;
  /** The entry "Change by voice" changes (a to-do, a spend), or none: no mic (B3, features/capture/ChangeByVoice.tsx). */
  voice?: string;
  /** What a spoken change just moved, washed once (B3, features/capture/change-wash.tsx). */
  wash?: PreviewWash;
  testID?: string;
}) {
  const card = useFloatCard();
  const themed = useThemedStyles(makeThemed);
  const body = (
    <ScrollView
      style={styles.scroll}
      contentContainerStyle={styles.body}
      bounces={false}
      // In a floating card, long content scrolls under the band, and a swipe down closes the card only from its top.
      onScroll={card ? (e) => card.scrollY.set(e.nativeEvent.contentOffset.y) : undefined}
      scrollEventThrottle={16}
    >
      <View style={styles.titleRow}>
        {model.done !== null ? <Tick done={model.done} onTick={onTick} testID={testID} /> : null}
        <Text
          style={[styles.title, themed.ink, model.done ? [styles.titleDone, themed.secondary] : null]}
          testID={`${testID}-title`}
        >
          {model.title}
        </Text>
        {model.amount ? (
          <Washed wash={wash} slot="amount" style={styles.amountBox}>
            <Text style={[styles.amount, themed.ink]} tabular testID={`${testID}-amount`}>
              {model.amount}
            </Text>
          </Washed>
        ) : null}
      </View>
      {model.rows.map((line) => (
        <Text
          key={line.label}
          style={[styles.words, themed.ink2, line.late ? themed.late : null]}
          testID={`preview-${line.label}`}
        >
          {line.text}
        </Text>
      ))}
      {model.badges.length ? (
        <View style={styles.badges} testID={`${testID}-badges`}>
          {model.badges.map((line) => (
            <Badge key={line.label} line={line} wash={wash} />
          ))}
        </View>
      ) : null}
      {model.more.length ? (
        <>
          <MoreButton open={more} onPress={onMore} testID={testID} />
          {more ? <MoreLines lines={model.more} testID={testID} /> : null}
        </>
      ) : null}
    </ScrollView>
  );
  return (
    <View style={styles.sheet} testID={testID}>
      <Band>
        <BandBar app={app} onClose={onClose} onEdit={onEdit} voice={voice} testID={testID} />
      </Band>
      {/* In a floating card the scroll keeps its own drags alongside the card's swipe down (ui/FloatCard.tsx). */}
      {card ? <GestureDetector gesture={card.scroll}>{body}</GestureDetector> : body}
    </View>
  );
}

/** The preview's shape while its row is on its way: the band with its ✕ and the app's name, a title, a line, badges. */
export function PreviewSkeleton({ app, onClose, testID }: { app: string; onClose: () => void; testID: string }) {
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
      <Band>
        <BandBar app={app} onClose={onClose} testID={testID} />
      </Band>
      <View style={styles.body}>
        <ShimmerBar width="70%" height={28} radius={8} sweep={sweep} ink={ink} />
        <ShimmerBar width="90%" height={18} radius={6} sweep={sweep} ink={ink} />
        <View style={styles.badges}>
          <ShimmerBar width={64} height={24} radius={8} sweep={sweep} ink={ink} />
          <ShimmerBar width={96} height={24} radius={8} sweep={sweep} ink={ink} />
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  // `.sheet-up.read.sv`: 16 in at the sides, nothing above the band, 20 under it.
  sheet: { flexShrink: 1, minHeight: 0, paddingHorizontal: 16, gap: 20 },
  // `.sv-band`: the sheet's full width and its round top, 8 above the grabber, 4 under the grabber, 12 under the bar.
  band: {
    gap: 4,
    marginHorizontal: -16,
    paddingTop: 8,
    paddingHorizontal: 16,
    paddingBottom: 12,
    borderTopLeftRadius: 28,
    borderTopRightRadius: 28,
    borderCurve: "continuous",
    overflow: "hidden",
  },
  grab: { alignSelf: "center", width: 36, height: 5, borderRadius: 3, backgroundColor: ON_BAND.grab },
  // `.sv-band .tv-bar`: 44 high, the ✕ and Edit at its ends, the app's name centred between them.
  bar: { minHeight: 44, flexDirection: "row", justifyContent: "space-between", alignItems: "center" },
  app: {
    position: "absolute",
    left: 56,
    right: 56,
    textAlign: "center",
    fontFamily: FONTS.semibold,
    fontSize: 17,
    lineHeight: 22,
    color: ON_BAND.white,
  },
  close: {
    width: 32,
    height: 32,
    borderRadius: 16,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: ON_BAND.glass,
  },
  // The mic and Edit at the bar's end, 10 apart (`.sv-rt`, round 76).
  right: { flexDirection: "row", alignItems: "center", gap: 10 },
  // `.sv-edit`: 34 high, 16 in, 10 corners (board v103), white with the band's colour in it.
  edit: {
    height: 34,
    paddingHorizontal: 16,
    borderRadius: 10,
    borderCurve: "continuous",
    justifyContent: "center",
    backgroundColor: ON_BAND.white,
  },
  off: { opacity: 0.5 },
  editWords: { fontFamily: FONTS.semibold, fontSize: 16, lineHeight: 22 },
  // Editing: Cancel in the band's white words, where the ✕ was.
  cancel: { minHeight: 34, justifyContent: "center" },
  cancelWords: { fontFamily: FONTS.regular, fontSize: 16, lineHeight: 22, color: ON_BAND.white },
  down: { opacity: 0.7 },
  scroll: { flexGrow: 0, flexShrink: 1 },
  // `.sheet-up.sv`'s grid: 14 between its parts, each part's own margin pulling it in from there.
  body: { gap: 14, paddingBottom: 8 },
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
  amountBox: { flexShrink: 0 },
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
  // `.sv-note` (board v103): plain words 16/22, 10 under the title (the grid's 14, 4 back).
  words: { marginTop: -4, fontFamily: FONTS.regular, fontSize: 16, lineHeight: 22 },
  // `.sv-badges`: 14 under what's above, 6 apart, wrapping.
  badges: { flexDirection: "row", flexWrap: "wrap", gap: 6 },
  // `#display .tbadge` (board v103): a 20 pt grey pill, 8 in; a late one keeps the grey, its words red.
  badge: PREVIEW_BADGE.pill,
  badgeWords: PREVIEW_BADGE.words,
  // `.sv-more`: on the right, 44 high, 8 under the badges and the rest right under it (6 and 10 back from the grid's
  // 14). When it's last, its 10 below reaches 2 past the body's 8, which the scroll clips; the 6 of slop above keeps
  // the tap 48 high.
  more: {
    alignSelf: "flex-end",
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    minHeight: 44,
    marginTop: -6,
    marginBottom: -10,
  },
  moreWords: { fontFamily: FONTS.medium, fontSize: 14, lineHeight: 20 },
  // `.sv-extra`: "Label: words", quiet, from the left, right under "Show more" (4 more back).
  extra: { gap: 4, marginTop: -4 },
  extraWords: { fontFamily: FONTS.regular, fontSize: 15, lineHeight: 20 },
});

// Colour only, one set per scheme (useThemedStyles): the page's inks and grey under the band, the empty tick's ring, and
// a late value's red (`--c-over-ink`: the red mixed a fifth toward the ink in light, the lighter red itself in dark).
const makeThemed = (t: ThemeLook) =>
  StyleSheet.create({
    ink: { color: t.ink.ink },
    ink2: { color: t.ink.ink2 },
    secondary: { color: t.secondaryText },
    tickRing: { borderColor: t.tickRing },
    badge: { backgroundColor: t.ink.surface },
    late: { color: t.dark ? t.over : mixHex(t.over, t.ink.ink, 0.8) },
  });
