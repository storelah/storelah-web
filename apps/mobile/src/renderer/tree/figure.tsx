// `figure`: the big figure and its caption, "RM 21 left today" (`poc.html` `.dfig`), dotted when a tap explains it. Red,
// with its other caption, once its over condition holds. With `was`, the figure it stands in for is struck through
// beside it when the two read differently: "RM 21 ~~RM 33~~ a day".
import { Pressable, StyleSheet, View } from "react-native";

import { formatValue, holds, plainText, valueOf } from "@storelah/shared/blocks/bind";

import { Text } from "@/ui/Text";
import { COLORS, FONTS, SECONDARY_TEXT } from "@/ui/tokens";

import { useBound, useTree, type BlockProps } from "./bind";
import { DOTTED } from "./look";

export function FigureBlock({ node }: BlockProps) {
  const scope = useBound(node);
  const { run } = useTree();
  const over = node.overIf !== undefined && holds(node.overIf, scope);
  const { value: written } = node;
  const raw = valueOf(written, scope);
  const shown = node.abs && typeof raw === "number" ? Math.abs(raw) : raw;
  const figure = formatValue(shown, node.format as string, scope.currency);
  const was =
    node.was === undefined ? "" : formatValue(valueOf(node.was, scope), node.format as string, scope.currency);
  const caption = over && node.overCaption ? node.overCaption : node.caption;
  const words = caption ? (
    <Text style={[styles.caption, node.dotted ? DOTTED : null]}>{plainText(String(caption), scope)}</Text>
  ) : null;
  return (
    <View style={styles.row}>
      <Text style={[styles.big, over ? styles.over : null]} numberOfLines={1} tabular testID={`${node.id}-figure`}>
        {figure}
      </Text>
      {was && was !== figure ? (
        <Text style={styles.was} accessibilityLabel={`planned ${was}`} tabular testID={`${node.id}-was`}>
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
  big: { fontFamily: FONTS.semibold, fontSize: 32, lineHeight: 38, letterSpacing: -0.6, color: COLORS.ink },
  over: { color: COLORS.over },
  caption: { fontFamily: FONTS.regular, fontSize: 18, lineHeight: 24, color: SECONDARY_TEXT },
  // `.dfig .was`, which also takes the prototype's `.was` box: the row comes to 52 high, as it does there, so the chart
  // below sits as far down.
  was: {
    minHeight: 42,
    fontFamily: FONTS.regular,
    fontSize: 17,
    lineHeight: 24,
    color: SECONDARY_TEXT,
    textDecorationLine: "line-through",
    textDecorationColor: SECONDARY_TEXT,
  },
});
