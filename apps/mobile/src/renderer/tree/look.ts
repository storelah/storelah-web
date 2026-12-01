// The cards' type and tones (`poc.html`, its `.card` rules). Each block takes a tone by meaning; this is what it looks
// like. The prototype sizes these by hand, so they're listed here rather than in the app's type scale. Colours come from
// the app's scheme (Settings › Appearance): the page's neutrals (useTheme) and the app's own colours (useLookInk), so
// every block here is drawn in light and dark from one place.
import { useCallback } from "react";
import { StyleSheet } from "react-native";

import { mixHex } from "@storelah/shared/theme/chart";

import {
  COLORS,
  EXPENSES_LOOK,
  FONTS,
  THEME,
  useLookInk,
  useTheme,
  useThemedStyles,
  type LookInk,
  type ThemeLook,
} from "@/ui/tokens";

/** The cards' type, without colour: `.ctitle`, body text (`.cal-sum`, `.hkey`), a caption and an eyebrow. */
export const CARD_TYPE = {
  title: { fontFamily: FONTS.regular, fontSize: 16, lineHeight: 22 },
  body: { fontFamily: FONTS.regular, fontSize: 16, lineHeight: 22 },
  caption: { fontFamily: FONTS.regular, fontSize: 15, lineHeight: 20 },
  eyebrow: { fontFamily: FONTS.medium, fontSize: 14, lineHeight: 18 },
} as const;

// The cards' type in the scheme's inks (`.ctitle` in ink-2, body in ink, caption and eyebrow in ink-3), and the dotted
// underline that says "there's more on tap" (`poc.html` `.tip-t`, its dots in `--ink-3i`).
const makeCardText = (t: ThemeLook) =>
  StyleSheet.create({
    title: { ...CARD_TYPE.title, color: t.ink.ink2 },
    body: { ...CARD_TYPE.body, color: t.ink.ink },
    caption: { ...CARD_TYPE.caption, color: t.secondaryText },
    eyebrow: { ...CARD_TYPE.eyebrow, color: t.secondaryText },
    dotted: { textDecorationLine: "underline", textDecorationStyle: "dotted", textDecorationColor: t.ink.ink3 },
  });

/** The cards' type and the dotted underline, in the app's scheme. */
export const useCardText = () => useThemedStyles(makeCardText);

/**
 * A tone's colour, as text and as a fill: money in green, commitments orange and spending yellow on the calendar's
 * marks, Salary breakdown's bar and their keys (the same in both schemes); Kept in the charts' scale (README rule 10); a
 * list's ink for its numbers and its key's dot (To-do's Work blue, Personal orange, lifted in dark, `--td-work-ink`);
 * the app's own colour as words (`look`); and all being well in green (`--c-left`). `look` and `t` are the app's
 * colours and the page's in the scheme drawn (useToneColor).
 */
export function toneColor(tone: unknown, look: LookInk = EXPENSES_LOOK, t: ThemeLook = THEME.light): string {
  switch (tone) {
    case "quiet":
      return t.secondaryText;
    case "in":
      return COLORS.calIn;
    case "commit":
      return COLORS.calCommit;
    case "spend":
      return COLORS.calSpend;
    case "kept":
      return look.scale[2];
    case "good":
      return t.left;
    case "over":
      return t.over;
    case "list1":
      return t.dark ? COLORS.list1InkDark : COLORS.list1Ink;
    case "list2":
      return t.dark ? COLORS.list2InkDark : COLORS.list2Ink;
    case "accent":
      return look.accentInk;
    default:
      return t.ink.ink;
  }
}

/** toneColor for the app being drawn, in its scheme. */
export function useToneColor(): (tone: unknown) => string {
  const look = useLookInk();
  const t = useTheme();
  return useCallback((tone: unknown) => toneColor(tone, look, t), [look, t]);
}

/** How much of a list's colour tints its badges over what they sit on (`poc.html` `--td-tint`: 16%, 28% in dark). */
const LIST_TINT = { light: 0.16, dark: 0.28 } as const;

/**
 * A list's badge: its number in the list's ink on a tint of its colour over `ground` (`poc.html` `.lb`), the card's
 * grey unless said.
 */
export function listBadge(
  tone: unknown,
  t: ThemeLook,
  ground: string = t.ink.surface,
): { color: string; backgroundColor: string } {
  const fill = tone === "list2" ? COLORS.list2 : COLORS.list1;
  return { color: toneColor(tone, EXPENSES_LOOK, t), backgroundColor: mixHex(fill, ground, LIST_TINT[t.scheme]) };
}

export type DayLook = {
  /** Today's circle, a tick's fill (`--c-spent`). */
  today: string;
  /** "Today", the month's large date and its weekdays (`--td-accent-ink`). */
  todayInk: string;
  /** The day picked: a soft fill of the app's colour (`.wt.on`, 12% over the page). */
  picked: string;
  /** The month's weekday bar: 10% of it over the card's grey (`.tcal .cal-wd`). */
  weekdays: string;
  /** The week's Today button: 14% of it over the page (`poc.html` v70 `.wk-today`). */
  chip: string;
  /** The tree button while its list is grouped: 16% of it over the page (`.tsort[aria-pressed="true"]`). */
  grouped: string;
};

const dayLooks = new Map<LookInk, Partial<Record<ThemeLook["scheme"], DayLook>>>();

/**
 * What the week and the month mark a day with, in the app's own colour (To-do's orange, Expenses' cyan, else blue) over
 * the page of the scheme drawn.
 */
export function dayLook(look: LookInk, t: ThemeLook = THEME.light): DayLook {
  let byScheme = dayLooks.get(look);
  if (!byScheme) dayLooks.set(look, (byScheme = {}));
  let found = byScheme[t.scheme];
  if (!found) {
    found = {
      today: look.accent,
      todayInk: look.accentInk,
      picked: mixHex(look.accent, t.ink.bg, 0.12),
      weekdays: mixHex(look.accent, t.ink.surface, 0.1),
      chip: mixHex(look.accent, t.ink.bg, 0.14),
      grouped: mixHex(look.accent, t.ink.bg, 0.16),
    };
    byScheme[t.scheme] = found;
  }
  return found;
}

/** The day look of the app being drawn, in its scheme. */
export const useDayLook = (): DayLook => dayLook(useLookInk(), useTheme());
