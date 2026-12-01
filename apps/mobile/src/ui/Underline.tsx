// An underline of a set thickness, a set distance under the words' baseline, in any colour: React Native can't set an
// underline's thickness or offset (CSS's text-decoration-thickness and text-underline-offset), so this draws a bar the
// width of the words, under them. Home's reminders count, Daily spending's under-plan figure (4 pt Radix yellow 9, 6
// under) and a calendar's today (2 pt in its number's colour, 4 under) all use it.
//
// It wraps one line of words. Its box takes the words' width in a row, or in a column that centres; in a column that
// stretches, give it `style={{ alignSelf: "flex-start" }}` so the bar doesn't run the column's width.
import type { ReactNode } from "react";
import { Platform, StyleSheet, View, type StyleProp, type ViewStyle } from "react-native";

import { useTextScale } from "./Text";

/**
 * Geist's vertical metrics (hhea and OS/2 typo, every weight the app embeds): its ascender and descender as shares of
 * the font's size, and the line the system gives it with no line height set (ascender + descender, no line gap).
 */
const GEIST = { ascender: 1.005, descender: 0.295, natural: 1.3 } as const;

/**
 * Where the baseline of Geist words at `fontSize` with `lineHeight` sits, from the top of their line, in pt.
 * - Android (React Native's CustomLineHeightSpan) splits the leading above and below, as CSS does.
 * - iOS (RCTAttributedTextUtils) centres the words the same way when the line is at least the font's own line.
 * - On a tighter iOS line, React Native adds no baseline offset and TextKit sets the words on its bottom.
 */
export function textBaseline(fontSize: number, lineHeight: number): number {
  const natural = GEIST.natural * fontSize;
  if (Platform.OS === "ios" && lineHeight < natural) return lineHeight - GEIST.descender * fontSize;
  return lineHeight / 2 + ((GEIST.ascender - GEIST.descender) / 2) * fontSize;
}

export type UnderlineProps = {
  /** The words: one line of Text. */
  children: ReactNode;
  /** The words' size and line height at the default text size, to find their baseline. */
  fontSize: number;
  lineHeight: number;
  /** The bar's thickness, in pt. */
  thickness: number;
  /** From the words' baseline down to the bar's top, in pt (CSS's text-underline-offset). */
  offset: number;
  color: string;
  /**
   * How many times their size the words are drawn under Dynamic Type: by default `useTextScale()`, the system's font
   * scale held to the CapTextScale around it. The bar's place scales with it; its thickness doesn't.
   */
  scale?: number;
  style?: StyleProp<ViewStyle>;
  /** The bar's. */
  testID?: string;
};

/** Where the bar's top sits from the top of the words' line, in pt. */
export const underlineTop = (fontSize: number, lineHeight: number, offset: number, scale = 1): number =>
  (textBaseline(fontSize, lineHeight) + offset) * scale;

export function Underline({
  children,
  fontSize,
  lineHeight,
  thickness,
  offset,
  color,
  scale,
  style,
  testID,
}: UnderlineProps) {
  const textScale = useTextScale();
  const top = underlineTop(fontSize, lineHeight, offset, scale ?? textScale);
  return (
    <View style={style}>
      {children}
      <View
        pointerEvents="none"
        style={[styles.bar, { top, height: thickness, backgroundColor: color }]}
        testID={testID}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  bar: { position: "absolute", left: 0, right: 0 },
});
