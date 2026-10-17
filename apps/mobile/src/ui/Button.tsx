import { ActivityIndicator, StyleSheet, View, type StyleProp, type ViewStyle } from "react-native";

import { readableOn } from "@storelah/shared/theme/palettes";

import { label as platformLabel } from "./copy";
import type { HapticKind } from "./haptics";
import { PressableScale } from "./Pressable";
import { Text } from "./Text";
import { COLORS, RADII, SPACE, accentShows, onDark, useAppTheme, useInk, type Ink } from "./tokens";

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

const BAD_INK = readableOn(COLORS.bad).ink;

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
  // The page's neutrals, or the band's on a dark ground (Settings, Notifications). A colour card's re-declared inks are
  // not taken: its buttons keep the page's look, as on the web.
  const ink = useInk();
  const n: Pick<Ink, "bg" | "surface2" | "lineStrong" | "ink" | "ink3"> = onDark(ink) ? ink : COLORS;
  const text = verbatim ? label : platformLabel(label);
  // Where the accent would vanish (the default near-black on the band), a primary button is the ink with the ground's
  // colour as its label: white on black.
  const primary = accentShows(theme, n.bg)
    ? { bg: theme.accent, ink: theme.accentInk, border: theme.accent }
    : { bg: n.ink, ink: n.bg, border: n.ink };
  const fill = {
    primary,
    secondary: { bg: n.bg, ink: n.ink, border: n.lineStrong },
    ghost: { bg: "transparent", ink: n.ink, border: "transparent" },
    destructive: { bg: COLORS.bad, ink: BAD_INK, border: COLORS.bad },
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
