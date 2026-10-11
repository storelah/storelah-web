/**
 * App palettes for the docs' colour-card slides (`card: "color"`, src/components/renderer/color-card.tsx). Each slide
 * is the colour version of one of the entry's examples, filled with the strong tone of a palette from APP_THEMES; an
 * entry's colour slides use different palettes, so the docs show the range.
 */
import { APP_THEMES } from "@/lib/themes";

export const PALETTES = {
  blue: APP_THEMES.blue.chart,
  green: APP_THEMES.green.chart,
  purple: APP_THEMES.purple.chart,
  red: APP_THEMES.red.chart,
  orange: APP_THEMES.yellow.chart,
} as const;

export type PaletteName = keyof typeof PALETTES;

/** The series colours of a palette, as Renderer hands them to a component (activeTheme(app)?.chart). */
export const palette = (name: PaletteName): string[] => [...PALETTES[name]];

/** A colour slide's name, e.g. "Bar, green card": unique within the carousel, and says which palette it shows. */
export const colorSlide = (name: string, p: PaletteName) => `${name}, ${p} card`;

/** A colour slide's props: the example's config marked `card: "color"`, and the palette's colours to fill it with. */
export const colored = <C extends object>(config: C, p: PaletteName) => ({ config: { ...config, card: "color" as const }, colors: palette(p) });
