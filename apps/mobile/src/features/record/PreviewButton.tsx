// One of a row preview's two foot buttons (board v110 `.sv81 .sv-b`, round 81): the app's default grey button, the
// empty states' `.es-btn` (44 high, 14 corners, the soft grey, its words and 18 pt icon in the page's ink), sharing the
// foot's width with the other. Edit by voice and Edit at rest; Cancel and Done while the card is edited, Done the one
// filled in the brand blue (`.sv-done`), as Edit by voice is while it records (`.sv-vmic.rec`). It shrinks to 0.97 as
// it's pressed (a dim under Reduce Motion).
import type { ReactNode } from "react";
import { StyleSheet, View } from "react-native";

import { PressableScale } from "@/ui/Pressable";
import { Text } from "@/ui/Text";
import { FONTS, ON_BRAND, PREVIEW_CARD, useThemedStyles, type ThemeLook } from "@/ui/tokens";

const FOOT = PREVIEW_CARD.foot;

/** `grey` at rest; `brand` filled in the brand blue with white words; `done` that, its words SemiBold. */
export type PreviewButtonVariant = "grey" | "brand" | "done";

export function PreviewButton({
  words,
  label = words,
  icon,
  variant = "grey",
  disabled = false,
  busy = false,
  selected,
  onPress,
  testID,
  children,
}: {
  words: string;
  /** What VoiceOver says, when not its words ("Stop and send" for "Send"). */
  label?: string;
  /** The 18 pt glyph before the words, drawn in the words' colour. */
  icon?: (color: string) => ReactNode;
  variant?: PreviewButtonVariant;
  /** Done while a rule of the form breaks: off, at 45%. */
  disabled?: boolean;
  busy?: boolean;
  selected?: boolean;
  onPress: () => void;
  testID: string;
  /** Drawn behind its icon and words (the recording's breathing ring). */
  children?: ReactNode;
}) {
  const themed = useThemedStyles(makeThemed);
  const filled = variant !== "grey";
  const ink = filled ? ON_BRAND : themed.words.color;
  const off = disabled || busy;
  return (
    // The fade is on a box round it: the press feedback owns the button's own opacity under Reduce Motion.
    <View style={[styles.slot, off ? styles.off : null]}>
      <PressableScale
        onPress={onPress}
        disabled={off}
        accessibilityRole="button"
        accessibilityLabel={label}
        accessibilityState={{ busy, selected }}
        style={[styles.button, filled ? themed.brand : themed.grey, icon ? styles.withIcon : null]}
        testID={testID}
      >
        {children}
        {icon ? icon(ink) : null}
        <Text style={[styles.words, { color: ink }, variant === "done" ? styles.strong : null]} numberOfLines={1}>
          {words}
        </Text>
      </PressableScale>
    </View>
  );
}

const styles = StyleSheet.create({
  // The two share the foot equally.
  slot: { flex: 1, minWidth: 0 },
  off: { opacity: FOOT.off },
  button: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: FOOT.iconGap,
    // Its height grows with Dynamic Type rather than cut the words.
    minHeight: FOOT.height,
    paddingHorizontal: FOOT.padX,
    borderRadius: FOOT.radius,
    borderCurve: "continuous",
  },
  withIcon: { paddingLeft: FOOT.padIcon },
  words: { flexShrink: 1, fontFamily: FONTS.medium, fontSize: 16, lineHeight: 22 },
  strong: { fontFamily: FONTS.semibold },
});

// Colour only, one set per scheme (useThemedStyles): the soft grey with the page's ink on it, or the brand blue.
const makeThemed = (t: ThemeLook) =>
  StyleSheet.create({
    grey: { backgroundColor: t.ink.surface },
    words: { color: t.ink.ink },
    brand: { backgroundColor: t.brand },
  });
