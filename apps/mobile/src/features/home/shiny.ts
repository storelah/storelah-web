// A word drawn in Skia as Home's switcher names are drawn, for a light sweeping through it (React Bits' "Shiny Text"):
// the "Listening" word while recording (Listening.tsx) and an app's name as a saved entry lands in it (BinFlight.tsx).
import { useFont, vec } from "@shopify/react-native-skia";
import { PixelRatio } from "react-native";
import { useDerivedValue, type SharedValue } from "react-native-reanimated";

import { TEXT } from "@/ui/tokens";

const GEIST_SEMIBOLD = require("../../../assets/fonts/Geist-SemiBold.ttf");

/** The word's size, as the switcher's names (the title role, scaled with Dynamic Type up to twice). */
export const WORD_SIZE = TEXT.title.fontSize;
export const WORD_LINE = TEXT.title.lineHeight;
/** The names' tracking, applied glyph by glyph in Skia. */
const WORD_TRACKING = TEXT.title.letterSpacing;

/** Where a sweep's five colour stops sit: its light is the middle one. */
export const SWEEP_STOPS = [0, 0.35, 0.5, 0.65, 1];

/**
 * A word laid out in Skia as the switcher's names are drawn (Geist semibold on the title role's line, its tracking,
 * scaled with Dynamic Type up to twice), glyph by glyph on the line's baseline; null until the face has loaded.
 */
export function useWordGlyphs(text: string) {
  const scale = Math.min(2, PixelRatio.getFontScale());
  const font = useFont(GEIST_SEMIBOLD, WORD_SIZE * scale);
  if (!font) return null;
  const ids = font.getGlyphIDs(text);
  const advances = font.getGlyphWidths(ids);
  const tracking = WORD_TRACKING * scale;
  const starts = advances.reduce<number[]>((acc, w, i) => [...acc, (acc[i] ?? 0) + w + tracking], [0]);
  const width = Math.max(0, (starts[ids.length] ?? 0) - tracking) + 2;
  const height = WORD_LINE * scale;
  const { ascent, descent } = font.getMetrics();
  const baseline = (height - (descent - ascent)) / 2 - ascent;
  return { font, width, height, glyphs: ids.map((id, i) => ({ id, pos: vec(starts[i], baseline) })) };
}

/** A gradient twice the word's width sliding from -1.5 to +0.5 widths as `t` goes 0..1, so its middle crosses it. */
export function useSweep(t: SharedValue<number>, width: number, height: number) {
  const start = useDerivedValue(() => vec(width * (-1.5 + 2 * t.get()), 0));
  const end = useDerivedValue(() => vec(width * (0.5 + 2 * t.get()), height * 0.6));
  return { start, end };
}
