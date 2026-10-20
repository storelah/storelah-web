// A button in the system's glass, for a header the app draws itself (Home's sheet: "Open"). It is the same glass as
// the native header's bar buttons beside it on the app page (the back button, the gear): Liquid Glass, interactive, so
// it answers a press as they do (the glass lifts under the finger), at their 44 pt height. Where Liquid Glass is not
// available (Android, iOS before 26) it is the light pill with a hairline edge and the house press (a scale). Its
// height is fixed as theirs is, so its label grows with Dynamic Type only up to TEXT_SCALE_CAP (it fills the 44 pt).
import { GlassView, isLiquidGlassAvailable } from "expo-glass-effect";
import type { ReactNode } from "react";
import { StyleSheet, View } from "react-native";

import { PressableScale } from "./Pressable";
import { CapTextScale } from "./Text";
import { COLORS, RADII, SPACE } from "./tokens";

/** The native bar buttons' height (iOS 26 navigation bar glass). */
export const GLASS_BUTTON_HEIGHT = 44;

const LIQUID = isLiquidGlassAvailable();

type Props = {
  onPress: () => void;
  accessibilityLabel: string;
  accessibilityHint?: string;
  testID?: string;
  /** What the button shows: a label and its glyph, laid out in a row. */
  children: ReactNode;
};

export function GlassButton({ onPress, accessibilityLabel, accessibilityHint, testID, children }: Props) {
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
            style={styles.button}
            testID={testID && `${testID}-glass`}
          >
            {children}
          </GlassView>
        ) : (
          <View style={[styles.button, styles.pill]}>{children}</View>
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
  pill: { borderWidth: StyleSheet.hairlineWidth, borderColor: COLORS.line, backgroundColor: COLORS.bg },
});
