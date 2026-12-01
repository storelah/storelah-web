// A glance card's status badge where it's drawn (ui/tokens.ts statusLook): the light page's, the dark page's own (board
// v103's dark badges: the status colour at 12% behind its words, a neutral one on `--surface`), and a colour card's.
import { COLORS, ON_COLOR_RAISED, PAGE_DARK_INK, THEME, onColorInk, statusLook } from "@/ui/tokens";
import { resolveThemeTokens } from "@storelah/shared/theme/palettes";

describe("statusLook", () => {
  it("draws the light page's badges as before", () => {
    expect(statusLook("ok", THEME.light.ink)).toEqual({ bg: "rgba(22, 163, 74, 0.10)", text: COLORS.ok });
    expect(statusLook("neutral", THEME.light.ink)).toEqual({ bg: "rgba(10, 10, 10, 0.05)", text: COLORS.ink2 });
  });

  it("gives the dark page its own: the status colour at 12% behind its words, the neutral on the raised grey", () => {
    expect(statusLook("ok", PAGE_DARK_INK)).toEqual({ bg: "rgba(34, 181, 130, 0.12)", text: PAGE_DARK_INK.ok });
    expect(statusLook("warn", PAGE_DARK_INK)).toEqual({ bg: "rgba(251, 191, 36, 0.12)", text: PAGE_DARK_INK.warn });
    expect(statusLook("bad", PAGE_DARK_INK)).toEqual({ bg: "rgba(248, 113, 113, 0.12)", text: PAGE_DARK_INK.bad });
    expect(statusLook("neutral", PAGE_DARK_INK)).toEqual({ bg: PAGE_DARK_INK.surface, text: PAGE_DARK_INK.ink2 });
  });

  it("keeps a colour card's translucent white", () => {
    const { ink } = onColorInk("#043ecd", resolveThemeTokens(null));
    expect(statusLook("bad", ink)).toEqual({ bg: ON_COLOR_RAISED, text: ink.bad });
  });
});
