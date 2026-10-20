// A button in the system's glass, for a header the app draws itself. It is the same glass as
// the native header's bar buttons beside it on the app page (the back button, the gear): Liquid Glass, interactive, so
// it answers a press as they do (the glass lifts under the finger), at their 44 pt height. Where Liquid Glass is not
// available (Android, iOS before 26) it is the light pill with a hairline edge and the house press (a scale). Its
// height is fixed as theirs is, so its label grows with Dynamic Type only up to TEXT_SCALE_CAP (it fills the 44 pt).
// `small` is a 32 pt pill for a card's head (Home's Today card: its table's name), its touch area still 44 pt (the
// house pressable's slop); `dark` draws it for the dark band: the glass in its dark appearance, or the band's raised
// grey with a light hairline where Liquid Glass is not available.
import { GlassView, isLiquidGlassAvailable } from "expo-glass-effect";
import type { ReactNode } from "react";
import { StyleSheet, View } from "react-native";

import { PressableScale } from "./Pressable";
import { CapTextScale } from "./Text";
import { COLORS, HOME, RADII, SPACE } from "./tokens";

/** The native bar buttons' height (iOS 26 navigation bar glass). */
export const GLASS_BUTTON_HEIGHT = 44;
/** The small pill's height (its touch area stays 44 pt). */
export const GLASS_PILL_HEIGHT = 32;

const LIQUID = isLiquidGlassAvailable();

type Props = {
  onPress: () => void;
  accessibilityLabel: string;
  accessibilityHint?: string;
  testID?: string;
  /** The 32 pt pill for a card's head, instead of the bar buttons' 44 pt. */
  small?: boolean;
  /** On the dark band: the glass's dark appearance. */
  dark?: boolean;
  /** What the button shows: a label and its glyph, laid out in a row. */
  children: ReactNode;
};

export function GlassButton({
  onPress,
  accessibilityLabel,
  accessibilityHint,
  testID,
  small = false,
  dark = false,
  children,
}: Props) {
  const shape = [styles.button, small && styles.small];
  return (
    <PressableScale
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      accessibilityHint={accessibilityHint}
      // The interactive glass draws its own press; the pill without it takes the house scale.
      feedback={LIQUID ? "none" : "scale"}
      testID={testID}
    >
      <CapTextScale>
        {LIQUID ? (
          <GlassView
            isInteractive
            glassEffectStyle="regular"
            colorScheme={dark ? "dark" : "auto"}
            style={shape}
            testID={testID && `${testID}-glass`}
          >
            {children}
          </GlassView>
        ) : (
          <View style={[shape, dark ? styles.pillDark : styles.pill]}>{children}</View>
        )}
      </CapTextScale>
    </PressableScale>
  );
}

const styles = StyleSheet.create({
  button: {
    height: GLASS_BUTTON_HEIGHT,
    flexDirection: "row",
    alignItems: "center",
    gap: SPACE.xs,
    paddingHorizontal: SPACE.md,
    borderRadius: RADII.pill,
    borderCurve: "continuous",
  },
  small: { height: GLASS_PILL_HEIGHT, paddingHorizontal: SPACE.sm + SPACE.xs },
  pillDark: { borderWidth: StyleSheet.hairlineWidth, borderColor: HOME.hairline, backgroundColor: HOME.raised },
  pill: { borderWidth: StyleSheet.hairlineWidth, borderColor: COLORS.line, backgroundColor: COLORS.bg },
});
