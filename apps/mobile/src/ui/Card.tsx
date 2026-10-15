import { StyleSheet, View, type ViewProps } from "react-native";

import { CARD_SHADOW, COLORS, RADII, SPACE } from "./tokens";

export type CardProps = ViewProps & { padded?: boolean };

/** A white surface with the one card shadow. For a pressable card, wrap it in PressableScale. */
export function Card({ padded = true, style, ...rest }: CardProps) {
  return <View {...rest} style={[styles.card, padded && styles.padded, style]} />;
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: COLORS.bg,
    borderColor: COLORS.line,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: RADII.lg,
    borderCurve: "continuous",
    boxShadow: CARD_SHADOW,
  },
  padded: { padding: SPACE.md, gap: SPACE.sm },
});
