import type { ReactNode } from "react";
import { ActivityIndicator, StyleSheet, View, type StyleProp, type ViewStyle } from "react-native";

import { mixHex } from "@storelah/shared/theme/chart";
import { readableOn } from "@storelah/shared/theme/palettes";

import { label as platformLabel } from "./copy";
import type { HapticKind } from "./haptics";
import { PressableScale } from "./Pressable";
import { Text } from "./Text";
import { FONTS, ON_BRAND, RADII, SPACE, THEME, controlInk, strongFill, useAppTheme, useInk, useTheme } from "./tokens";

/**
 * `soft` is the app's default grey button (board `.es-btn`, `.sv-b`; the founder, 1 Dec: "the default grey button"):
 * the page's soft grey with no edge, its words in the page's ink in Geist Medium 16/22. `brand` is that button filled
 * in the brand blue with white words (a preview's Done, its Edit by voice while it records).
 */
export type ButtonVariant = "primary" | "secondary" | "ghost" | "destructive" | "soft" | "brand";

/** The icon before the words (`.sv-b svg`, `.es-btn`'s "+"): 18 pt, 6 before them, the button 12 in before it. */
export const BUTTON_ICON = { size: 18, gap: 6, inset: 12 } as const;
/** A soft or brand button that can't be pressed: its colours 45% over the page, as the board fades Done (`.45`). */
const SOFT_OFF = 0.45;

export type ButtonProps = {
  /** Written in title case; shown in sentence case on Android (ui/copy.ts). */
  label: string;
  /** Show `label` exactly as given: user content (a name, a schema's own label) or a label already cased with label``. */
  verbatim?: boolean;
  onPress: () => void;
  variant?: ButtonVariant;
  /** Shows a spinner in place of the label and ignores presses; the label stays the accessible name. */
  loading?: boolean;
  disabled?: boolean;
  /** Defaults to the label; set it when the label alone is ambiguous out of context. */
  accessibilityLabel?: string;
  accessibilityHint?: string;
  haptic?: HapticKind;
  /** The glyph before the words, drawn in the words' colour at `size` (BUTTON_ICON). */
  icon?: (color: string, size: number) => ReactNode;
  /** A soft or brand button's words in SemiBold: the one action that ends a sheet (Done). */
  strong?: boolean;
  /** On, for a button that toggles (Edit by voice while it records). */
  selected?: boolean;
  style?: StyleProp<ViewStyle>;
  testID?: string;
};

/**
 * A destructive button's words on the red: white on light mode's red; on dark mode's lighter red the page's colour, as
 * the board's alerts draw them (`:root[data-theme="dark"] .al-b.bad { color: var(--bg) }`).
 */
const BAD_INK = { light: readableOn(THEME.light.ink.bad).ink, dark: THEME.dark.ink.bg } as const;

export function Button({
  label,
  verbatim = false,
  onPress,
  variant = "primary",
  loading = false,
  disabled = false,
  accessibilityLabel,
  accessibilityHint,
  haptic,
  icon,
  strong = false,
  selected,
  style,
  testID,
}: ButtonProps) {
  const theme = useAppTheme();
  // The app's scheme (Settings › Appearance) for the destructive red.
  const page = useTheme();
  // The page's neutrals, or the band's on a dark ground (Settings, Notifications). A colour card's re-declared inks are
  // not taken: its buttons keep the page's look, as on the web.
  const ink = useInk();
  const n = controlInk(ink);
  const text = verbatim ? label : platformLabel(label);
  // Where the accent would vanish (the default near-black on the band), a primary button is the ink with the ground's
  // colour as its label: white on black.
  const accent = strongFill(theme, n);
  const primary = { ...accent, border: accent.bg };
  const fill = {
    primary,
    secondary: { bg: n.bg, ink: n.ink, border: n.lineStrong },
    ghost: { bg: "transparent", ink: n.ink, border: "transparent" },
    destructive: { bg: page.ink.bad, ink: BAD_INK[page.scheme], border: page.ink.bad },
    // The page's own greys and the brand, whatever ground it's on (an empty state, a preview's foot).
    soft: { bg: page.ink.surface, ink: page.ink.ink, border: "transparent" },
    brand: { bg: page.brand, ink: ON_BRAND, border: "transparent" },
  }[variant];
  const soft = variant === "soft" || variant === "brand";
  const inactive = disabled || loading;
  // Disabled is drawn in colour, not opacity: the press feedback owns the opacity channel under Reduce Motion.
  const off = (color: string) => mixHex(color, page.ink.bg, SOFT_OFF);
  const look =
    disabled && !loading
      ? soft
        ? { bg: off(fill.bg), ink: off(fill.ink), border: "transparent" }
        : { bg: variant === "ghost" ? "transparent" : n.surface2, ink: n.ink3, border: "transparent" }
      : fill;

  return (
    <PressableScale
      onPress={onPress}
      disabled={inactive}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? text}
      accessibilityHint={accessibilityHint}
      accessibilityState={{ busy: loading, selected }}
      haptic={haptic}
      testID={testID}
      style={[
        styles.base,
        soft ? styles.soft : null,
        icon ? styles.withIcon : null,
        { backgroundColor: look.bg, borderColor: look.border },
        style,
      ]}
    >
      {/* The label keeps its width while loading so the button never changes size under the finger. */}
      <View style={[styles.label, loading && styles.hidden]}>
        {icon ? icon(look.ink, BUTTON_ICON.size) : null}
        <Text
          variant="label"
          system={!soft}
          tone="ink"
          numberOfLines={1}
          style={[soft ? styles.softWords : null, strong && soft ? styles.strong : null, { color: look.ink }]}
        >
          {text}
        </Text>
      </View>
      {loading ? <ActivityIndicator style={StyleSheet.absoluteFill} color={look.ink} /> : null}
    </PressableScale>
  );
}

const styles = StyleSheet.create({
  base: {
    minHeight: 44,
    paddingHorizontal: SPACE.md,
    borderRadius: RADII.md,
    borderCurve: "continuous",
    borderWidth: StyleSheet.hairlineWidth,
    alignItems: "center",
    justifyContent: "center",
  },
  // No edge to it.
  soft: { borderWidth: 0 },
  withIcon: { paddingLeft: BUTTON_ICON.inset },
  label: { flexDirection: "row", alignItems: "center", gap: BUTTON_ICON.gap, flexShrink: 1, minWidth: 0 },
  softWords: { flexShrink: 1, fontFamily: FONTS.medium, fontSize: 16, lineHeight: 22, letterSpacing: 0 },
  strong: { fontFamily: FONTS.semibold },
  hidden: { opacity: 0 },
});
