// The system's glass as a surface: Liquid Glass where it is available (iOS 26 and later), else a plain pill with a
// hairline edge. Every glass piece the app draws itself sits on it: the selected name in Home's app switcher (on the
// dark band), and the app page's tabs and My data's table pills (on the page, in the app's scheme). `dark` gives the
// glass its dark appearance (the band); `selected` gives it a slightly stronger neutral wash and edge (grey, never a
// colour), which with the label's darker, bolder ink is how a selected tab stands out among plain glass ones;
// `interactive` lets the glass answer a press itself (it lifts under the finger), for a surface that is the button.
// `tint` washes the glass in a colour of its own (the dock's frost, board v92 round 71), over `selected`'s. `clear` is
// the system's clear glass, which shows what is under it, bent at the rim, rather than frosting it over (the dock: board
// v114's Glass Surface; founder, 5 Dec: "a bit transparent with very nice glass visual effects").
import { GlassView, isLiquidGlassAvailable } from "expo-glass-effect";
import type { ReactNode } from "react";
import { StyleSheet, View, type StyleProp, type ViewStyle } from "react-native";

import { HOME, useTheme, useThemedStyles, type ThemeLook } from "./tokens";

/** Whether the glass is drawn as Liquid Glass (else the plain pill). */
export const LIQUID_GLASS = isLiquidGlassAvailable();

/** How far the glass's rim and shadow reach past its box: the room a clipping parent (a ScrollView row) must leave. */
export const GLASS_BLEED = 8;

/** A `#rrggbb` colour at `alpha` (0 to 1) as `#rrggbbaa`; anything else as it is. */
function tintOf(hex: string, alpha: number): string {
  if (!/^#[0-9a-f]{6}$/i.test(hex)) return hex;
  return `${hex}${Math.round(alpha * 255)
    .toString(16)
    .padStart(2, "0")}`;
}

type Props = {
  style?: StyleProp<ViewStyle>;
  /** On the dark band: the glass's dark appearance, or the band's raised grey. */
  dark?: boolean;
  /** A selected tab: a faint grey wash over the glass; the plain pill takes a stronger grey edge. No colour. */
  selected?: boolean;
  /** The glass answers a press itself (the surface is the button). */
  interactive?: boolean;
  /** A wash over the glass, as a colour with its alpha (the dock's frost); Liquid Glass only. */
  tint?: string;
  /** The clear glass: what is under it shows through, bent at the rim (the dock); Liquid Glass only. */
  clear?: boolean;
  testID?: string;
  children?: ReactNode;
};

export function GlassSurface({
  style,
  dark = false,
  selected = false,
  interactive = false,
  tint,
  clear = false,
  testID,
  children,
}: Props) {
  const theme = useTheme();
  const themed = useThemedStyles(makeThemed);
  if (LIQUID_GLASS) {
    return (
      <GlassView
        isInteractive={interactive}
        glassEffectStyle={clear ? "clear" : "regular"}
        colorScheme={dark ? "dark" : theme.scheme}
        tintColor={tint ?? (selected ? tintOf(theme.ink.ink, 0.06) : undefined)}
        style={style}
        testID={testID}
      >
        {children}
      </GlassView>
    );
  }
  const look = selected ? themed.pillSelected : dark ? styles.pillDark : themed.pill;
  return (
    <View style={[styles.edge, look, style]} testID={testID}>
      {children}
    </View>
  );
}

const styles = StyleSheet.create({
  edge: { borderWidth: StyleSheet.hairlineWidth },
  // The band is drawn the same in both schemes, so its pill is too.
  pillDark: { borderColor: HOME.hairline, backgroundColor: HOME.raised },
});

// The page's pills in the app's scheme (Settings › Appearance): the page with its hairline, or selected, the soft grey
// with the stronger edge.
const makeThemed = (t: ThemeLook) =>
  StyleSheet.create({
    pill: { borderColor: t.ink.line, backgroundColor: t.ink.bg },
    pillSelected: { borderColor: t.ink.lineStrong, backgroundColor: t.ink.surface },
  });
