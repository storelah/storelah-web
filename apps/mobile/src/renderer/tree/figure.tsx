// `figure`: the big figure and its caption, "RM 21 left today" (`poc.html` `.dfig`), dotted when a tap explains it. Red,
// with its other caption, once its over condition holds; below plan (`warnIf`, board round 77 `.dfig .v.warn`) it keeps
// the page's ink over a 4 pt Radix yellow 9 underline, 6 under its baseline. With `was`, the figure it stands in for is
// struck through beside it when the two read differently: "RM 21 ~~RM 33~~ a day". Round 60's sizes: 600 34/40, the
// struck figure and the caption 16/24.
import { Pressable, StyleSheet, View } from "react-native";

import { formatValue, holds, plainText, valueOf } from "@storelah/shared/blocks/bind";

import { Text } from "@/ui/Text";
import { FONTS, YELLOW_9, useThemedStyles, type ThemeLook } from "@/ui/tokens";
import { Underline } from "@/ui/Underline";

import { useBound, useTree, type BlockProps } from "./bind";
import { useCardText } from "./look";

/** `#display .dfig .v` and its `.warn` underline (board v103). */
const BIG = { fontSize: 34, lineHeight: 40 } as const;
const WARN = { thickness: 4, offset: 6 } as const;

export function FigureBlock({ node }: BlockProps) {
  const scope = useBound(node);
  const { run } = useTree();
  const themed = useThemedStyles(makeThemed);
  const card = useCardText();
  const over = node.overIf !== undefined && holds(node.overIf, scope);
  const warn = !over && node.warnIf !== undefined && holds(node.warnIf, scope);
  const { value: written } = node;
  const raw = valueOf(written, scope);
  const shown = node.abs && typeof raw === "number" ? Math.abs(raw) : raw;
  const figure = formatValue(shown, node.format as string, scope.currency);
  const was =
    node.was === undefined ? "" : formatValue(valueOf(node.was, scope), node.format as string, scope.currency);
  const caption = over && node.overCaption ? node.overCaption : node.caption;
  const words = caption ? (
    <Text style={[styles.caption, themed.quiet, node.dotted ? card.dotted : null]}>
      {plainText(String(caption), scope)}
    </Text>
  ) : null;
  const big = (
    <Text style={[styles.big, over ? themed.over : themed.big]} numberOfLines={1} tabular testID={`${node.id}-figure`}>
      {figure}
    </Text>
  );
  return (
    <View style={styles.row}>
      {warn ? (
        <Underline {...BIG} {...WARN} color={YELLOW_9} testID={`${node.id}-warn`}>
          {big}
        </Underline>
      ) : (
        big
      )}
      {was && was !== figure ? (
        <Text style={[styles.was, themed.was]} accessibilityLabel={`planned ${was}`} tabular testID={`${node.id}-was`}>
          {was}
        </Text>
      ) : null}
      {node.tap && words ? (
        <Pressable
          accessibilityRole="button"
          onPress={() => run(node.tap, scope)}
          hitSlop={8}
          testID={`${node.id}-caption`}
        >
          {words}
        </Pressable>
      ) : (
        words
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: "row", alignItems: "baseline", gap: 8, marginTop: 4 },
  big: { fontFamily: FONTS.semibold, ...BIG, letterSpacing: -0.6 },
  caption: { fontFamily: FONTS.regular, fontSize: 16, lineHeight: 24 },
  // `#display .dfig s.was`, which also takes the prototype's `.was` box (min-height 40).
  was: {
    minHeight: 40,
    fontFamily: FONTS.regular,
    fontSize: 16,
    lineHeight: 24,
    textDecorationLine: "line-through",
  },
});

// Colour only, one set per scheme (useThemedStyles): the figure in ink (over the yellow underline too, which is Radix
// yellow 9 in both schemes), red once over, its caption and the struck figure in ink-3.
const makeThemed = (t: ThemeLook) =>
  StyleSheet.create({
    big: { color: t.ink.ink },
    over: { color: t.over },
    quiet: { color: t.secondaryText },
    was: { color: t.secondaryText, textDecorationColor: t.secondaryText },
  });
