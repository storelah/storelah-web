import { StyleSheet, Text as RNText, type TextProps as RNTextProps } from "react-native";

import { FONTS, TYPE, toneColor, useAppTheme, useInk, type Tone } from "./tokens";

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

/** Text with the house variants. Dynamic Type stays on; titles and headings are announced as headers. */
export function Text({ variant = "body", tone, tabular, system, style, ...rest }: TextProps) {
  const theme = useAppTheme();
  const ink = useInk();
  const isHeader = variant === "title" || variant === "heading";
  return (
    <RNText
      allowFontScaling
      accessibilityRole={isHeader ? "header" : undefined}
      {...rest}
      style={[
        styles[variant],
        system && (variant === "body" || variant === "caption" ? styles.systemRegular : styles.systemStrong),
        { color: toneColor(tone ?? DEFAULT_TONE[variant], theme, ink) },
        tabular && styles.tabular,
        style,
      ]}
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
