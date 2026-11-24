// A row's preview, read before its edit form, the same in every template (`poc.html` v70 viewSheet, the founder's of 15
// and 16 Nov): a band in the app's palette with its rings, as on Home, holding a glass ✕, a white Edit pill, the app's
// name and the title, with a to-do's white tick before it or an entry's amount after it. Under the band only what
// matters (rowView's `rows`); the rest folds under "Show more", which the sheet remembers while it's open. It's drawn
// inside the row's DrawerShell, so Edit swaps the form in place. While the row is on its way, PreviewSkeleton holds its
// shape. Ticking pops the tick (0.7 → 1.15 → 1 over 260 ms, none under Reduce Motion); "Show more" turns its chevron and
// eases the rest in from 6 pt above over 200 ms (Reanimated skips it under Reduce Motion, so the rest just appears).
import { useEffect, useRef, type ReactNode } from "react";
import { Pressable, ScrollView, StyleSheet, View } from "react-native";
import Animated, {
  Keyframe,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withSequence,
  withTiming,
} from "react-native-reanimated";

import { mixHex } from "@storelah/shared/theme/chart";

import { CloseGlyph, ChevronDownGlyph, TickGlyph } from "@/renderer/tree/icons";
import { EASE_OUT } from "@/ui/motion";
import { PaletteRings } from "@/ui/PaletteRings";
import { ShimmerBar, useShimmer } from "@/ui/SkeletonCard";
import { Text } from "@/ui/Text";
import { COLORS, FONTS, ON_BAND, RINGS, SECONDARY_TEXT, useLook, useUpNextInk } from "@/ui/tokens";

import type { RowViewModel, ViewLine } from "./preview";

/** A late to-do's When: the red mixed a fifth toward the ink (`poc.html` `.sv .mrow .v.over`). */
const LATE = mixHex(COLORS.over, COLORS.ink, 0.8);
/** The tick's pop and the fold's turn. */
const POP_MS = 260;
const TURN_MS = 200;
/** The rest comes in from 6 pt above (`poc.html` sv-more's play). */
const MORE_IN = new Keyframe({
  0: { opacity: 0, transform: [{ translateY: -6 }] },
  100: { opacity: 1, transform: [{ translateY: 0 }], easing: EASE_OUT },
}).duration(TURN_MS);

/** The band: the app's darkest step, its other four rippling in from the top-right corner, a shade on its text side. */
function Band({ children }: { children: ReactNode }) {
  const { palette } = useLook();
  const [ground, ...rings] = palette.steps;
  return (
    <View
      style={[
        styles.band,
        { backgroundColor: ground },
        palette.shade ? { experimental_backgroundImage: palette.shade } : null,
      ]}
    >
      <PaletteRings colors={rings} radii={RINGS.templateCard} />
      <View style={styles.grab} />
      {children}
    </View>
  );
}

/** The band's bar: the glass ✕ that closes the sheet, and Edit when the row can be changed. */
function BandBar({ onClose, onEdit, testID }: { onClose: () => void; onEdit?: () => void; testID: string }) {
  const { palette } = useLook();
  return (
    <View style={styles.bar}>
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
  );
}

/** A to-do's white tick on the band, popping as it's ticked. */
function BandTick({ done, onTick, testID }: { done: boolean; onTick?: () => void; testID: string }) {
  const { palette } = useLook();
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
      <Animated.View style={[styles.tick, done ? styles.tickDone : null, popped]}>
        {done ? <TickGlyph color={palette.steps[0]} /> : null}
      </Animated.View>
    </Pressable>
  );
}

function Line({ line, last }: { line: ViewLine; last: boolean }) {
  return (
    <View
      style={[styles.line, line.stacked ? styles.stacked : null, last ? null : styles.rule]}
      accessible
      accessibilityLabel={`${line.label}, ${line.text}`}
      testID={`preview-${line.label}`}
    >
      <Text style={styles.label}>{line.label}</Text>
      <Text
        style={[styles.words, line.late ? { color: LATE } : null, line.stacked ? styles.wordsStacked : null]}
        tabular
      >
        {line.text}
      </Text>
    </View>
  );
}

function Lines({ lines }: { lines: readonly ViewLine[] }) {
  return (
    <View>
      {lines.map((line, i) => (
        <Line key={line.label} line={line} last={i === lines.length - 1} />
      ))}
    </View>
  );
}

/** "Show more" and its chevron, turned up while the rest shows. */
function MoreButton({ open, onPress, testID }: { open: boolean; onPress: () => void; testID: string }) {
  const still = useReducedMotion();
  const turn = useSharedValue(open ? 1 : 0);
  useEffect(() => {
    turn.set(still ? (open ? 1 : 0) : withTiming(open ? 1 : 0, { duration: TURN_MS, easing: EASE_OUT }));
  }, [open, still, turn]);
  const turned = useAnimatedStyle(() => ({ transform: [{ rotate: `${180 * turn.get()}deg` }] }));
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ expanded: open }}
      onPress={onPress}
      style={styles.more}
      testID={`${testID}-more`}
    >
      <Text style={styles.moreWords}>{open ? "Show less" : "Show more"}</Text>
      <Animated.View style={turned}>
        <ChevronDownGlyph color={SECONDARY_TEXT} />
      </Animated.View>
    </Pressable>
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
  testID?: string;
}) {
  return (
    <View style={styles.sheet} testID={testID}>
      <Band>
        <BandBar onClose={onClose} onEdit={onEdit} testID={testID} />
        <Text style={styles.app}>{app}</Text>
        <View style={styles.titleRow}>
          {model.done !== null ? <BandTick done={model.done} onTick={onTick} testID={testID} /> : null}
          <Text
            style={[styles.title, model.done ? styles.titleDone : null]}
            accessibilityRole="header"
            testID={`${testID}-title`}
          >
            {model.title}
          </Text>
          {model.amount ? (
            <Text style={styles.amount} tabular testID={`${testID}-amount`}>
              {model.amount}
            </Text>
          ) : null}
        </View>
      </Band>
      <ScrollView style={styles.scroll} contentContainerStyle={styles.body} bounces={false}>
        {model.rows.length ? <Lines lines={model.rows} /> : null}
        {model.more.length ? (
          <>
            <MoreButton open={more} onPress={onMore} testID={testID} />
            {more ? (
              <Animated.View entering={MORE_IN} style={styles.extra} testID={`${testID}-extra`}>
                <Lines lines={model.more} />
              </Animated.View>
            ) : null}
          </>
        ) : null}
      </ScrollView>
    </View>
  );
}

/** The preview's shape while its row is on its way: the band with its ✕ and the app's name, a title and two lines. */
export function PreviewSkeleton({ app, onClose, testID }: { app: string; onClose: () => void; testID: string }) {
  const sweep = useShimmer();
  const ink = useUpNextInk();
  const onBand = { ...ink, sk: ON_BAND.sk, skHi: ON_BAND.skHi };
  return (
    <View
      style={styles.sheet}
      accessible
      accessibilityLabel="Loading this row"
      accessibilityState={{ busy: true }}
      testID={testID}
    >
      <Band>
        <BandBar onClose={onClose} testID={testID} />
        <Text style={styles.app}>{app}</Text>
        <ShimmerBar width="70%" height={28} radius={8} sweep={sweep} ink={onBand} />
      </Band>
      <View style={styles.body}>
        {[0, 1].map((k) => (
          <View key={k} style={[styles.line, k === 0 ? styles.rule : null]}>
            <ShimmerBar width={72} height={16} radius={6} sweep={sweep} ink={ink} />
            <ShimmerBar width={120} height={16} radius={6} sweep={sweep} ink={ink} />
          </View>
        ))}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  // `.sheet-up.read.sv`: 20 in at the sides, nothing above the band, 14 between what's under it.
  sheet: { flexShrink: 1, minHeight: 0, paddingHorizontal: 20, gap: 14 },
  // `.sv-band`: the sheet's full width and its round top, 8 above the grabber, 20 under the title, 4 between.
  band: {
    gap: 4,
    marginHorizontal: -20,
    paddingTop: 8,
    paddingHorizontal: 20,
    paddingBottom: 20,
    borderTopLeftRadius: 28,
    borderTopRightRadius: 28,
    borderCurve: "continuous",
    overflow: "hidden",
  },
  grab: { alignSelf: "center", width: 36, height: 5, borderRadius: 3, backgroundColor: ON_BAND.grab },
  // `.sv-band .tv-bar`: the ✕ and Edit, 6 under the grabber.
  bar: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", marginTop: 6 },
  close: {
    width: 32,
    height: 32,
    borderRadius: 16,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: ON_BAND.glass,
  },
  // `.sv-edit`: 34 high, 16 in, round, white with the band's colour in it.
  edit: {
    height: 34,
    paddingHorizontal: 16,
    borderRadius: 17,
    justifyContent: "center",
    backgroundColor: ON_BAND.white,
  },
  editWords: { fontFamily: FONTS.semibold, fontSize: 16, lineHeight: 22 },
  down: { opacity: 0.7 },
  // `.sv-app`: 8 under the bar.
  app: { marginTop: 8, fontFamily: FONTS.medium, fontSize: 14, lineHeight: 18, color: ON_BAND.white },
  // `.sv-title`: the tick, the title and the amount, 12 apart, at the top of the line.
  titleRow: { flexDirection: "row", alignItems: "flex-start", gap: 12 },
  title: {
    flex: 1,
    minWidth: 0,
    fontFamily: FONTS.semibold,
    fontSize: 22,
    lineHeight: 28,
    letterSpacing: -0.3,
    color: ON_BAND.white,
  },
  titleDone: { color: ON_BAND.done, textDecorationLine: "line-through" },
  amount: {
    flexShrink: 0,
    fontFamily: FONTS.semibold,
    fontSize: 22,
    lineHeight: 28,
    letterSpacing: -0.3,
    color: ON_BAND.white,
  },
  // `.sv-band .tick`: 24 round, a white ring; done, white with the band's colour in its tick. 2 down, on the title's line.
  tick: {
    width: 24,
    height: 24,
    marginTop: 2,
    borderRadius: 12,
    borderWidth: 1.5,
    borderColor: ON_BAND.tick,
    alignItems: "center",
    justifyContent: "center",
  },
  tickDone: { backgroundColor: ON_BAND.white, borderColor: ON_BAND.white },
  scroll: { flexGrow: 0, flexShrink: 1 },
  body: { gap: 14 },
  // `.mrow`: 12 above and below, a rule under each but the last; quiet labels, plain values.
  line: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    gap: 12,
    paddingVertical: 12,
  },
  rule: { borderBottomWidth: 1, borderBottomColor: COLORS.line },
  // A long note (`.mrow.note`): its label over its words, 2 apart, the words wrapping from the left.
  stacked: { flexDirection: "column", alignItems: "stretch", justifyContent: "flex-start", gap: 2 },
  wordsStacked: { textAlign: "left", fontFamily: FONTS.regular },
  label: { fontFamily: FONTS.regular, fontSize: 17, lineHeight: 22, color: SECONDARY_TEXT },
  words: {
    flexShrink: 1,
    fontFamily: FONTS.medium,
    fontSize: 17,
    lineHeight: 22,
    color: COLORS.ink,
    textAlign: "right",
  },
  // `.sv-more`: 32 high, 4 nearer what's above it.
  more: { alignSelf: "flex-start", flexDirection: "row", alignItems: "center", gap: 6, height: 32, marginTop: -4 },
  moreWords: { fontFamily: FONTS.medium, fontSize: 15, lineHeight: 20, color: SECONDARY_TEXT },
  // `.sv-extra`: 8 nearer the button.
  extra: { marginTop: -8 },
});
