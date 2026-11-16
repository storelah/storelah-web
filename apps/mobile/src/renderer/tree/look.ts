// The cards' type and tones (`poc.html`, its `.card` rules). Each block takes a tone by meaning; this is what it looks
// like. The prototype sizes these by hand, so they're listed here rather than in the app's type scale.
import { mixHex } from "@storelah/shared/theme/chart";

import { COLORS, EXPENSES_LOOK, FONTS, OK_DOT, SECONDARY_TEXT, useLook, type AppLook } from "@/ui/tokens";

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
 * marks, Salary breakdown's bar and their keys; Kept in the charts' scale (README rule 10); a list's ink for its numbers
 * and its key's dot (To-do's Work blue, Personal orange); the app's own colour as words on a light ground (`look`); and
 * all being well in green (`--c-left`).
 */
export function toneColor(tone: unknown, look: AppLook = EXPENSES_LOOK): string {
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
      return look.scale[2];
    case "good":
      return OK_DOT;
    case "over":
      return COLORS.over;
    case "list1":
      return COLORS.list1Ink;
    case "list2":
      return COLORS.list2Ink;
    case "accent":
      return look.accentInk;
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

/** A to-do's time on a soft grey badge (`poc.html` `.tbadge`, 7% ink over the card's grey). */
const TIME_BADGE = mixHex(COLORS.ink, COLORS.surface, 0.07);

export type DayLook = {
  /** Today's circle, a tick's fill (`--c-spent`). */
  today: string;
  /** "Today", the month's large date and its weekdays (`--td-accent-ink`). */
  todayInk: string;
  /** The day picked: a soft fill of the app's colour (`.wt.on`, 12% over white). */
  picked: string;
  /** The month's weekday bar: 10% of it over the card's grey (`.tcal .cal-wd`). */
  weekdays: string;
  timeBadge: string;
  /** The week's Today button: 14% of it over white (`poc.html` v70 `.wk-today`). */
  chip: string;
  /** The tree button while its list is grouped: 16% of it over white (`.tsort[aria-pressed="true"]`). */
  grouped: string;
};

const dayLooks = new Map<AppLook, DayLook>();

/** What the week and the month mark a day with, in the app's own colour (To-do's orange, Expenses' cyan, else blue). */
export function dayLook(look: AppLook): DayLook {
  let found = dayLooks.get(look);
  if (!found) {
    found = {
      today: look.accent,
      todayInk: look.accentInk,
      picked: mixHex(look.accent, COLORS.bg, 0.12),
      weekdays: mixHex(look.accent, COLORS.surface, 0.1),
      timeBadge: TIME_BADGE,
      chip: mixHex(look.accent, COLORS.bg, 0.14),
      grouped: mixHex(look.accent, COLORS.bg, 0.16),
    };
    dayLooks.set(look, found);
  }
  return found;
}

/** The day look of the app being drawn. */
export const useDayLook = (): DayLook => dayLook(useLook());
