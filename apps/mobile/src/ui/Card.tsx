import { StyleSheet, View, type ViewProps } from "react-native";

import { RADII, SPACE, cardLook, useInk } from "./tokens";

export type CardProps = ViewProps & {
  padded?: boolean;
  /**
   * A grouped card (board v127 `.list`, `.acp .ac-card`: account Settings and Connected AIs): the page's `--surface`
   * grey, with no edge and no shadow.
   */
  grouped?: boolean;
};

/**
 * A raised surface: white with the one card shadow on the page, the band's card grey on a dark ground (Settings).
 * For a pressable card, wrap it in PressableScale.
 */
export function Card({ padded = true, grouped = false, style, ...rest }: CardProps) {
  const ink = useInk();
  const look = cardLook(ink);
  return (
    <View
      {...rest}
      style={[
        styles.card,
        grouped
          ? [styles.grouped, { backgroundColor: ink.surface }]
          : { backgroundColor: look.fill, borderColor: look.line, boxShadow: look.shadow },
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
  grouped: { borderWidth: 0 },
  padded: { padding: SPACE.md, gap: SPACE.sm },
});
