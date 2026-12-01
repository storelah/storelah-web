// A component card (web renderer/color-card.tsx): the plain card (white, or the raised grey on the dark page), or with `fill` a colour card, filled with the
// app palette's strong tone and everything inside drawn in white. The fill re-declares the tokens for its own box
// (OnColorProvider), so Text, Icon and the meters inside read correctly without knowing they sit on colour.
import type { ReactNode } from "react";
import { StyleSheet, View, type ViewProps } from "react-native";

import type { CardLook } from "@storelah/shared/registry/card";
import { cardFill } from "@storelah/shared/render/color-card";

import { GLANCE, OnColorProvider, RADII, SPACE, cardLook, useThemedStyles, type ThemeLook } from "@/ui/tokens";

import { useGlance } from "./glance";

export { ON_COLOR_STATUS } from "@storelah/shared/render/color-card";

/** The fill a component's config asks for (`card: "color"`), from the palette's series colours; undefined for plain. */
export function fillOf(config: unknown, colors?: string[]): string | undefined {
  const card = config && typeof config === "object" ? (config as { card?: CardLook }).card : undefined;
  return cardFill(card, colors);
}

export type ColorCardProps = ViewProps & { fill?: string };

/** Grows to fill its bento tile, so the two cards of a pair end level. */
export function ColorCard({ fill, style, children, ...rest }: ColorCardProps) {
  const glance = useGlance();
  const themed = useThemedStyles(makeThemed);
  return (
    <View
      {...rest}
      style={[
        glance ? [styles.glance, themed.glance] : [styles.card, themed.card],
        fill ? { backgroundColor: fill, borderColor: fill } : null,
        style,
      ]}
    >
      <OnColorProvider fill={fill}>{children}</OnColorProvider>
    </View>
  );
}

/**
 * A graph on colour sits on a glass well: a white tint of the fill with a hairline edge, so it takes on whatever
 * colour the card has and is still marked off from the rest of it. Without `on`, the graph as it is.
 */
export function GlassWell({ on, children }: { on?: boolean; children: ReactNode }) {
  if (!on) return children;
  return <View style={styles.well}>{children}</View>;
}

const styles = StyleSheet.create({
  card: {
    flexGrow: 1,
    minWidth: 0,
    padding: SPACE.md,
    gap: SPACE.sm,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: RADII.lg,
    borderCurve: "continuous",
  },
  /** On Home's top sheet: a flat grey tile, no edge or shadow, and the rows set their own spacing. */
  glance: {
    flexGrow: 1,
    minWidth: 0,
    paddingHorizontal: GLANCE.pad,
    paddingVertical: GLANCE.padY,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: RADII.lg,
    borderCurve: "continuous",
  },
  // White over the colour fill, the same in both schemes (the fill is the template's, not the page's).
  well: {
    padding: SPACE.md,
    borderRadius: RADII.md,
    borderCurve: "continuous",
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: "rgba(255, 255, 255, 0.2)",
    backgroundColor: "rgba(255, 255, 255, 0.12)",
  },
});

// The plain card and the glance tile in the app's scheme: the Card's look (cardLook: white with its hairline and shadow,
// or the dark page's raised grey with no shadow) and the page's soft grey for the tile.
const makeThemed = (t: ThemeLook) => {
  const card = cardLook(t.ink);
  return StyleSheet.create({
    card: { backgroundColor: card.fill, borderColor: card.line, boxShadow: card.shadow },
    glance: { backgroundColor: t.ink.surface, borderColor: t.ink.surface },
  });
};
