import { ActivityIndicator, StyleSheet, View, type StyleProp, type ViewStyle } from "react-native";

import { readableOn } from "@storelah/shared/theme/palettes";

import type { HapticKind } from "./haptics";
import { PressableScale } from "./Pressable";
import { Text } from "./Text";
import { COLORS, RADII, SPACE, useAppTheme } from "./tokens";

export type ButtonVariant = "primary" | "secondary" | "ghost" | "destructive";

export type ButtonProps = {
  label: string;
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
  const fill = {
    primary: { bg: theme.accent, ink: theme.accentInk, border: theme.accent },
    secondary: { bg: COLORS.bg, ink: COLORS.ink, border: COLORS.lineStrong },
    ghost: { bg: "transparent", ink: COLORS.ink, border: "transparent" },
    destructive: { bg: COLORS.bad, ink: BAD_INK, border: COLORS.bad },
  }[variant];
  const inactive = disabled || loading;
  // Disabled is drawn in colour, not opacity: the press feedback owns the opacity channel under Reduce Motion.
  const look =
    disabled && !loading
      ? { bg: variant === "ghost" ? "transparent" : COLORS.surface2, ink: COLORS.ink3, border: "transparent" }
      : fill;

  return (
    <PressableScale
      onPress={onPress}
      disabled={inactive}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? label}
      accessibilityHint={accessibilityHint}
      accessibilityState={{ busy: loading }}
      haptic={haptic}
      testID={testID}
      style={[styles.base, { backgroundColor: look.bg, borderColor: look.border }, style]}
    >
      {/* The label keeps its width while loading so the button never changes size under the finger. */}
      <View style={loading && styles.hidden}>
        <Text variant="label" system tone="ink" numberOfLines={1} style={{ color: look.ink }}>
          {label}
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
