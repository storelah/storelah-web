import { createContext, useContext, type ReactNode } from "react";
import { StyleSheet, Text as RNText, type TextProps as RNTextProps, type TextStyle } from "react-native";

import { useDisplayPrefs } from "./display-prefs";
import { FONTS, TYPE, textColor, useAppTheme, useInk, type Tone } from "./tokens";

export type TextVariant = "title" | "heading" | "body" | "label" | "caption" | "mono";

export type TextProps = RNTextProps & {
  variant?: TextVariant;
  tone?: Tone;
  /** Fixed-width digits, for numbers that change in place. */
  tabular?: boolean;
  /** System type instead of Geist: controls (buttons, segmented labels) use the platform face. */
  system?: boolean;
};

const DEFAULT_TONE: Record<TextVariant, Tone> = {
  title: "ink",
  heading: "ink",
  body: "ink",
  label: "ink",
  caption: "ink2",
  mono: "ink",
};

/** Geist's next weight up, for Bold Text: the system face thickens on its own, an embedded face does not. */
const BOLDER: Record<string, string> = {
  [FONTS.regular]: FONTS.medium,
  [FONTS.medium]: FONTS.semibold,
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
 * of fixed height (GlassButton), or a screen laid out in fixed shares of the screen (Home's sheet, switcher and Today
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
 * Text with the house variants. Dynamic Type stays on (up to TEXT_SCALE_CAP inside CapTextScale); titles and headings
 * are announced as headers. Tones are held to 4.5:1 on the page (`textColor`), step up under Increase Contrast, and
 * Geist steps up a weight under Bold Text.
 */
export function Text({ variant = "body", tone, tabular, system, style, ...rest }: TextProps) {
  const theme = useAppTheme();
  const ink = useInk();
  const { increaseContrast, boldText } = useDisplayPrefs();
  const cap = useContext(ScaleCap);
  const isHeader = variant === "title" || variant === "heading";
  const composed = [
    styles[variant],
    system && (variant === "body" || variant === "caption" ? styles.systemRegular : styles.systemStrong),
    { color: textColor(tone ?? DEFAULT_TONE[variant], theme, ink, increaseContrast) },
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

// Weight lives in the font family (Geist ships one file per weight), so fontWeight is only set for system type.
const styles = StyleSheet.create({
  title: { fontFamily: FONTS.semibold, fontSize: TYPE.xl, lineHeight: 30, letterSpacing: -0.4 },
  heading: { fontFamily: FONTS.semibold, fontSize: TYPE.lg, lineHeight: 22 },
  body: { fontFamily: FONTS.regular, fontSize: TYPE.lg, lineHeight: 22 },
  label: { fontFamily: FONTS.medium, fontSize: TYPE.md, lineHeight: 20 },
  caption: { fontFamily: FONTS.regular, fontSize: TYPE.sm, lineHeight: 16 },
  mono: { fontFamily: FONTS.mono, fontSize: TYPE.md, lineHeight: 20 },
  systemRegular: { fontFamily: undefined, fontWeight: "400" },
  systemStrong: { fontFamily: undefined, fontWeight: "600" },
  tabular: { fontVariant: ["tabular-nums"] },
});
