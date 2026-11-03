// The cards' type and tones (`poc.html`, its `.card` rules). Each block takes a tone by meaning; this is what it looks
// like. The prototype sizes these by hand, so they're listed here rather than in the app's type scale.
import { COLORS, FONTS, SECONDARY_TEXT } from "@/ui/tokens";

export const CARD_TEXT = {
  /** `.ctitle`. */
  title: { fontFamily: FONTS.regular, fontSize: 16, lineHeight: 22, color: COLORS.ink2 },
  /** Body text in a card: `.cal-sum`, `.hkey`. */
  body: { fontFamily: FONTS.regular, fontSize: 16, lineHeight: 22, color: COLORS.ink },
  caption: { fontFamily: FONTS.regular, fontSize: 15, lineHeight: 20, color: SECONDARY_TEXT },
  eyebrow: { fontFamily: FONTS.medium, fontSize: 14, lineHeight: 18, color: SECONDARY_TEXT },
} as const;

/** A tone's colour as text. */
export function toneColor(tone: unknown): string {
  switch (tone) {
    case "quiet":
      return SECONDARY_TEXT;
    default:
      return COLORS.ink;
  }
}
