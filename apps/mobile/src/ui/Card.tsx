import { StyleSheet, View, type ViewProps } from "react-native";

import { RADII, SPACE, cardLook, useInk } from "./tokens";

export type CardProps = ViewProps & { padded?: boolean };

/**
 * A raised surface: white with the one card shadow on the page, the band's card grey on a dark ground (Settings).
 * For a pressable card, wrap it in PressableScale.
 */
export function Card({ padded = true, style, ...rest }: CardProps) {
  const look = cardLook(useInk());
  return (
    <View
      {...rest}
      style={[
        styles.card,
        { backgroundColor: look.fill, borderColor: look.line, boxShadow: look.shadow },
        padded && styles.padded,
        style,
      ]}
    />
  );
}

const styles = StyleSheet.create({
  card: {
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: RADII.lg,
    borderCurve: "continuous",
  },
  padded: { padding: SPACE.md, gap: SPACE.sm },
});
