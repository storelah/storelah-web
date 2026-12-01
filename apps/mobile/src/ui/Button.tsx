import { ActivityIndicator, StyleSheet, View, type StyleProp, type ViewStyle } from "react-native";

import { readableOn } from "@storelah/shared/theme/palettes";

import { label as platformLabel } from "./copy";
import type { HapticKind } from "./haptics";
import { PressableScale } from "./Pressable";
import { Text } from "./Text";
import { RADII, SPACE, THEME, controlInk, strongFill, useAppTheme, useInk, useTheme } from "./tokens";

export type ButtonVariant = "primary" | "secondary" | "ghost" | "destructive";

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
  const strong = strongFill(theme, n);
  const primary = { ...strong, border: strong.bg };
  const fill = {
    primary,
    secondary: { bg: n.bg, ink: n.ink, border: n.lineStrong },
    ghost: { bg: "transparent", ink: n.ink, border: "transparent" },
    destructive: { bg: page.ink.bad, ink: BAD_INK[page.scheme], border: page.ink.bad },
  }[variant];
  const inactive = disabled || loading;
  // Disabled is drawn in colour, not opacity: the press feedback owns the opacity channel under Reduce Motion.
  const look =
    disabled && !loading
      ? { bg: variant === "ghost" ? "transparent" : n.surface2, ink: n.ink3, border: "transparent" }
      : fill;

  return (
    <PressableScale
      onPress={onPress}
      disabled={inactive}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? text}
      accessibilityHint={accessibilityHint}
      accessibilityState={{ busy: loading }}
      haptic={haptic}
      testID={testID}
      style={[styles.base, { backgroundColor: look.bg, borderColor: look.border }, style]}
    >
      {/* The label keeps its width while loading so the button never changes size under the finger. */}
      <View style={loading && styles.hidden}>
        <Text variant="label" system tone="ink" numberOfLines={1} style={{ color: look.ink }}>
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
  hidden: { opacity: 0 },
});
