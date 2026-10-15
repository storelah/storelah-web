/**
 * The pure half of a colour card (web: src/components/renderer/color-card.tsx): a component card filled with a strong
 * colour, everything inside drawn in white. The fill a config asks for, and the page tokens re-declared for that fill
 * as plain CSS custom properties (the web spreads them into `style`; the Expo app reads them as its token overrides).
 */
import type { CardLook } from "../registry/card";
import { DEFAULT_DATA_THEME } from "../theme/palettes";

/**
 * How much of the data colour each heat shade mixes into the empty cell, lightest first: four shades, five levels
 * with the empty one. The same steps as the month heatmap (CalendarComponent), so every heatmap reads alike.
 */
export const SHADE_MIX = [22, 45, 70, 100] as const;

/**
 * On colour (a colour card), the shades are white at these strengths, one per SHADE_MIX step: two soft ones that
 * carry white text and two bright ones that carry the fill's own colour, so a cell's text reads at every level.
 */
export const ON_COLOR_SHADE_ALPHA = [0.24, 0.36, 0.72, 1] as const;

/**
 * Status colours on a colour card: near-white tints with a hue, so a chip or a line over a limit still reads as
 * good, behind or bad, and stays legible (4.5:1 or better on every palette's strong tone).
 */
export const ON_COLOR_STATUS = { ok: "#dcfce7", warn: "#fef3c7", bad: "#ffe4e6" } as const;

/**
 * The page tokens re-declared for a box filled with `fill`. Ink strengths are chosen so small text clears 4.5:1 (ink,
 * ink-2) or 3:1 (ink-3, captions) on the lightest strong tone of APP_THEMES and the default blue.
 */
export function onColorTokens(fill: string): Record<string, string> {
  return {
    background: fill,
    "--color-bg": fill,
    "--color-ink": "#ffffff",
    "--color-ink-2": "rgb(255 255 255 / 0.9)",
    "--color-ink-3": "rgb(255 255 255 / 0.76)",
    "--color-surface": "rgb(255 255 255 / 0.12)",
    "--color-surface-2": "rgb(255 255 255 / 0.2)",
    "--color-line": "rgb(255 255 255 / 0.22)",
    "--color-line-strong": "rgb(255 255 255 / 0.32)",
    "--color-accent": "#ffffff",
    "--color-accent-ink": fill,
    "--color-data": "#ffffff",
    "--color-data-ink": fill,
    "--color-ok": ON_COLOR_STATUS.ok,
    "--color-warn": ON_COLOR_STATUS.warn,
    "--color-bad": ON_COLOR_STATUS.bad,
    // Heat cells (web heat-scale.ts heatStyle): white at ON_COLOR_SHADE_ALPHA, white text on the soft shades, the fill on the bright ones.
    ...Object.fromEntries(
      SHADE_MIX.flatMap((mix, i) => [
        [`--heat-${mix}`, `rgb(255 255 255 / ${ON_COLOR_SHADE_ALPHA[i]})`],
        [`--heat-ink-${mix}`, ON_COLOR_SHADE_ALPHA[i] >= 0.7 ? fill : "#ffffff"],
      ]),
    ),
  };
}

/**
 * The fill of a display component's card: the app palette's strong tone (the first series colour, which is the
 * palette's accent; Renderer passes activeTheme(app)?.chart), or the default data blue for an uncoloured app.
 * Undefined for a plain card.
 */
export function cardFill(card: CardLook | undefined, colors?: string[]): string | undefined {
  return card === "color" ? (colors?.[0] ?? DEFAULT_DATA_THEME.accent) : undefined;
}
