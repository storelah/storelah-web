// `tiles`: figures side by side, each with its label above and a caption below (`poc.html` `.mpair`, `.mtile`): a pay
// month's "Planned a day" beside "Now a day". A tile on its own fills the row; one over its limit turns red.
import { StyleSheet, View } from "react-native";

import { formatValue, holds, plainText, valueOf } from "@storelah/shared/blocks/bind";

import { Text } from "@/ui/Text";
import { FONTS, RADII, useThemedStyles, type ThemeLook } from "@/ui/tokens";

import { useBound, type BlockProps } from "./bind";

type Tile = { label: string; value: unknown; format?: string; caption?: string; overIf?: unknown; if?: unknown };

export function TilesBlock({ node }: BlockProps) {
  const scope = useBound(node);
  const themed = useThemedStyles(makeThemed);
  const tiles = ((node.tiles ?? []) as Tile[]).filter((t) => t.if === undefined || holds(t.if, scope));
  if (tiles.length === 0) return null;
  return (
    <View style={styles.row} testID={node.id}>
      {tiles.map((t) => {
        const over = t.overIf !== undefined && holds(t.overIf, scope);
        const { value: written } = t;
        return (
          <View key={t.label} style={[styles.tile, themed.tile]} testID={`tile-${t.label}`}>
            <Text style={[styles.label, themed.quiet]}>{t.label}</Text>
            <Text style={[styles.figure, over ? themed.over : themed.figure]} numberOfLines={1} tabular>
              {formatValue(valueOf(written, scope), t.format, scope.currency)}
            </Text>
            {t.caption ? <Text style={[styles.caption, themed.quiet]}>{plainText(t.caption, scope)}</Text> : null}
          </View>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: "row", gap: 8 },
  tile: {
    flex: 1,
    minWidth: 0,
    gap: 2,
    paddingVertical: 12,
    paddingHorizontal: 14,
    borderRadius: RADII.md,
    borderCurve: "continuous",
  },
  label: { fontFamily: FONTS.regular, fontSize: 14, lineHeight: 18 },
  figure: { fontFamily: FONTS.semibold, fontSize: 22, lineHeight: 28, letterSpacing: -0.3 },
  caption: { fontFamily: FONTS.regular, fontSize: 13, lineHeight: 17 },
});

// Colour only, one set per scheme (useThemedStyles): `.mtile` on `--surface`, its label and caption in ink-3.
const makeThemed = (t: ThemeLook) =>
  StyleSheet.create({
    tile: { backgroundColor: t.ink.surface },
    quiet: { color: t.secondaryText },
    figure: { color: t.ink.ink },
    over: { color: t.over },
  });
