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

/** A dotted underline: "there's more on tap" (`poc.html` `.tip-t`). */
export const DOTTED = {
  textDecorationLine: "underline",
  textDecorationStyle: "dotted",
  textDecorationColor: COLORS.ink3,
} as const;

/**
 * A tone's colour, as text and as a fill: money in green, commitments orange and spending yellow on the calendar's
 * marks, Salary breakdown's bar and their keys; Kept in the charts' blue (README rule 10).
 */
export function toneColor(tone: unknown): string {
  switch (tone) {
    case "quiet":
      return SECONDARY_TEXT;
    case "in":
      return COLORS.calIn;
    case "commit":
      return COLORS.calCommit;
    case "spend":
      return COLORS.calSpend;
    case "kept":
      return COLORS.b3;
    case "over":
      return COLORS.over;
    default:
      return COLORS.ink;
  }
}
