// The cards' type and tones (`poc.html`, its `.card` rules). Each block takes a tone by meaning; this is what it looks
// like. The prototype sizes these by hand, so they're listed here rather than in the app's type scale.
import { mixHex } from "@storelah/shared/theme/chart";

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
 * marks, Salary breakdown's bar and their keys; Kept in the charts' blue (README rule 10); a list's ink for its numbers
 * and its key's dot (To-do's Work blue, Personal orange).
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
    case "list1":
      return COLORS.list1Ink;
    case "list2":
      return COLORS.list2Ink;
    default:
      return COLORS.ink;
  }
}

/** How much of a list's colour tints its badges, over what they sit on (`poc.html` `--td-tint`). */
const LIST_TINT = 0.16;

/** A list's badge: its number in the list's ink on a tint of its colour over `ground` (`poc.html` `.lb`). */
export function listBadge(tone: unknown, ground: string = COLORS.surface): { color: string; backgroundColor: string } {
  const fill = tone === "list2" ? COLORS.list2 : COLORS.list1;
  return { color: toneColor(tone), backgroundColor: mixHex(fill, ground, LIST_TINT) };
}

/**
 * What the week and the month mark a day with: today's blue, and the picked tile's soft fill of it (`poc.html` `.wt.on`,
 * 12% over white); a to-do's time on a soft grey badge (`.tbadge`, 7% ink over the card's grey).
 */
export const DAY_LOOK = {
  today: COLORS.b2,
  picked: mixHex(COLORS.b2, COLORS.bg, 0.12),
  timeBadge: mixHex(COLORS.ink, COLORS.surface, 0.07),
} as const;
