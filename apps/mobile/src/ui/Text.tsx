import { createContext, useContext, type ReactNode } from "react";
import {
  StyleSheet,
  Text as RNText,
  useWindowDimensions,
  type TextProps as RNTextProps,
  type TextStyle,
} from "react-native";

import { useDisplayPrefs } from "./display-prefs";
import { FONTS, TEXT, TEXT_TONE, textColor, useAppTheme, useInk, type TextRole, type Tone } from "./tokens";

/** The type scale's roles (tokens.ts TEXT): size, weight, spacing and line, with the role's tone by default. */
export type TextVariant = TextRole;

export type TextProps = RNTextProps & {
  variant?: TextVariant;
  tone?: Tone;
  /** Fixed-width digits, for numbers that change in place. */
  tabular?: boolean;
  /** System type instead of Geist: controls (buttons, segmented labels) use the platform face. */
  system?: boolean;
};

/** Geist's next weight up, for Bold Text: the system face thickens on its own, an embedded face does not. */
const BOLDER: Record<string, string> = {
  [FONTS.regular]: FONTS.medium,
  [FONTS.medium]: FONTS.semibold,
  [FONTS.semibold]: FONTS.bold,
  [FONTS.mono]: FONTS.monoMedium,
};

/** The style with its Geist weight stepped up one (Bold Text on). Only runs while the setting is on. */
export function bolder(style: RNTextProps["style"]): TextStyle {
  const flat = StyleSheet.flatten(style) ?? {};
  const family = flat.fontFamily ? BOLDER[flat.fontFamily] : undefined;
  return family ? { ...flat, fontFamily: family } : flat;
}

/**
 * The most text may grow with Dynamic Type (a multiple of its size) where the surface does not grow with it: a control
 * of fixed height, or a screen laid out in fixed shares of the screen (Home's sheet, switcher and Today
 * card). At the accessibility sizes such text would be cut off; held at twice its size it stays whole and readable.
 * Pages that scroll and wrap (lists, settings, an app's page) keep the full range.
 */
export const TEXT_SCALE_CAP = 2;

const ScaleCap = createContext<number | undefined>(undefined);

/** Holds every house Text inside to `max` times its size under Dynamic Type (a Text's own maxFontSizeMultiplier wins). */
export function CapTextScale({ max = TEXT_SCALE_CAP, children }: { max?: number; children: ReactNode }) {
  return <ScaleCap.Provider value={max}>{children}</ScaleCap.Provider>;
}

/**
 * How many times its size a house Text here is drawn under Dynamic Type: the system's font scale, held to the
 * CapTextScale around it. React Native scales a Text's fontSize and lineHeight by it, so a view placed against the words
 * (a drawn underline) scales its offsets by it too.
 */
export function useTextScale(): number {
  const { fontScale } = useWindowDimensions();
  const cap = useContext(ScaleCap);
  return cap ? Math.min(fontScale, cap) : fontScale;
}

/**
 * Text with the house variants. Dynamic Type stays on (up to TEXT_SCALE_CAP inside CapTextScale); titles and headings
 * are announced as headers. Tones are held to 4.5:1 on the page (`textColor`), step up under Increase Contrast, and
 * Geist steps up a weight under Bold Text.
 */
export function Text({ variant = "body", tone, tabular, system, style, ...rest }: TextProps) {
  const theme = useAppTheme();
  const ink = useInk();
  const { increaseContrast, boldText } = useDisplayPrefs();
  const cap = useContext(ScaleCap);
  const isHeader =
    variant === "display" ||
    variant === "title" ||
    variant === "heading" ||
    variant === "title2" ||
    variant === "sectionHeading";
  const composed = [
    TEXT[variant],
    system && (TEXT[variant].fontFamily === FONTS.regular ? styles.systemRegular : styles.systemStrong),
    { color: textColor(tone ?? TEXT_TONE[variant], theme, ink, increaseContrast) },
    tabular && styles.tabular,
    style,
  ];
  return (
    <RNText
      allowFontScaling
      accessibilityRole={isHeader ? "header" : undefined}
      {...(cap ? { maxFontSizeMultiplier: cap } : null)}
      {...rest}
      style={boldText ? bolder(composed) : composed}
    />
  );
}

// Weight lives in the font family (Geist ships one file per weight), so fontWeight is only set for system type: the
// scale's Medium reads as the system's semibold, as it did.
const styles = StyleSheet.create({
  systemRegular: { fontFamily: undefined, fontWeight: "400" },
  systemStrong: { fontFamily: undefined, fontWeight: "600" },
  tabular: { fontVariant: ["tabular-nums"] },
});
