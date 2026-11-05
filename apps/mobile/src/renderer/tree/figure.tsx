// `figure`: the big figure and its dotted caption, "RM 21 left today" (`poc.html` `.dfig`). Red, with its other caption,
// once its over condition holds.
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
  const caption = over && node.overCaption ? node.overCaption : node.caption;
  const words = caption ? (
    <Text style={[styles.caption, node.dotted ? DOTTED : null]}>{plainText(String(caption), scope)}</Text>
  ) : null;
  return (
    <View style={styles.row}>
      <Text style={[styles.big, over ? styles.over : null]} numberOfLines={1} tabular testID={`${node.id}-figure`}>
        {formatValue(shown, node.format as string)}
      </Text>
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
});
