// The pieces the number cards share (web components/ui CardTitle, Stat's figure and Short): a title with a hint on
// the right, the big figure, and a shortened number that still reads in full to VoiceOver.
import type { ReactNode } from "react";
import { StyleSheet, View } from "react-native";

import { Text, type TextProps } from "@/ui/Text";
import { FONTS, SPACE, TYPE } from "@/ui/tokens";

/** The card's head: its title in semibold, and a hint across from it (a period, an overdue count). */
export function CardTitle({ title, hint }: { title: string; hint?: ReactNode }) {
  return (
    <View style={styles.title}>
      <Text style={styles.titleText} numberOfLines={2} accessibilityRole="header">
        {title}
      </Text>
      {typeof hint === "string" ? (
        <Text variant="caption" tone="ink3" numberOfLines={1} style={styles.hint}>
          {hint}
        </Text>
      ) : (
        (hint ?? null)
      )}
    </View>
  );
}

/** A number as `shortNumber` / `shortValue` give it: drawn short, announced in full. */
export function Short({ short, full, ...rest }: { short: string; full: string } & Omit<TextProps, "children">) {
  return (
    <Text tabular accessibilityLabel={full !== short ? full : undefined} {...rest}>
      {short}
    </Text>
  );
}

export const figureStyles = StyleSheet.create({
  /** The headline figure (web text-3xl, regular, tight). */
  big: { fontFamily: FONTS.regular, fontSize: TYPE.xxl, lineHeight: 36, letterSpacing: -0.6 },
  /** A smaller figure beside a ring. */
  mid: { fontFamily: FONTS.regular, fontSize: TYPE.xl, lineHeight: 30, letterSpacing: -0.4 },
});

const styles = StyleSheet.create({
  // A little room under the head, over the card's own gap, so the title reads as the card's head.
  title: {
    flexDirection: "row",
    alignItems: "baseline",
    justifyContent: "space-between",
    gap: SPACE.sm,
    marginBottom: SPACE.xs,
  },
  titleText: { flexShrink: 1, fontFamily: FONTS.semibold, fontSize: TYPE.lg, lineHeight: 22, letterSpacing: -0.2 },
  hint: { flexShrink: 0, maxWidth: "50%" },
});
