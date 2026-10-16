// The native binding of the design tokens (04-DESIGN-SYSTEM.md). Values come from @storelah/shared (the web's
// tokens.css mirror); this is the only file in the app allowed to hold colour literals.
import { createContext, createElement, useContext, useMemo, type ReactNode } from "react";

import { ON_COLOR_SHADE_ALPHA, SHADE_MIX, onColorTokens } from "@storelah/shared/render/color-card";
import { heatMix } from "@storelah/shared/render/heat-scale";
import { mixHex } from "@storelah/shared/theme/chart";
import { resolveThemeTokens, type AppTheme, type ThemeTokens } from "@storelah/shared/theme/palettes";
import { COLORS, MOTION, RADII } from "@storelah/shared/theme/tokens";

export { COLORS, MOTION, RADII };
export type { ColorToken, RadiusToken } from "@storelah/shared/theme/tokens";
export type { ThemeTokens };

/** Spacing in pt: `gap` between things, `padding` within them. */
export const SPACE = { xs: 4, sm: 8, md: 16, lg: 24, xl: 32 } as const;

/** Type sizes in pt. Hierarchy comes from weight and colour, not from more sizes. */
export const TYPE = { xs: 11, sm: 12, md: 14, lg: 16, xl: 24, xxl: 30 } as const;

/** Geist PostScript names, embedded by the expo-font plugin and loaded by app/_layout.tsx under the same names. */
export const FONTS = {
  regular: "Geist-Regular",
  medium: "Geist-Medium",
  semibold: "Geist-SemiBold",
  mono: "GeistMono-Regular",
  monoMedium: "GeistMono-Medium",
} as const;

/** The one elevation in the system: cards. */
export const CARD_SHADOW = "0 1px 2px rgba(0, 0, 0, 0.08)";
/** A menu floating over the page (a long-press menu): lifted clear of the cards under it. */
export const MENU_SHADOW = "0 8px 28px rgba(0, 0, 0, 0.16)";
/** A tile or card lifted under the finger while it is dragged. */
export const LIFT_SHADOW = "0 18px 40px rgba(0, 0, 0, 0.22)";
/** A recessed groove (a meter's track). */
export const GROOVE_SHADOW = "inset 0 1px 2px rgba(0, 0, 0, 0.08)";
/** A meter's knob, lifted off its track. */
export const KNOB_SHADOW = "0 2px 6px rgba(0, 0, 0, 0.18)";

/** Ink for text on a strong fill: the shared accent ink, so there is no second copy of white to drift. */
export const ON_STRONG = COLORS.accentInk;

/** A raised box on a colour card's tinted well (web `bg-white/[0.16]`, e.g. a kanban card in its column). */
export const ON_COLOR_RAISED = "rgba(255, 255, 255, 0.16)";

/** Text and icon tones. `accent` and `accentInk` follow the app palette; the rest never do. */
export type Tone = "ink" | "ink2" | "ink3" | "ok" | "warn" | "bad" | "data" | "accent" | "accentInk" | "onStrong";

/** The neutral and status tokens a colour card re-declares for its own box (web `onColorTokens`). */
const INK_TOKENS = [
  "bg",
  "surface",
  "surface2",
  "line",
  "lineStrong",
  "ink",
  "ink2",
  "ink3",
  "ok",
  "warn",
  "bad",
] as const;
export type InkToken = (typeof INK_TOKENS)[number];
export type Ink = Record<InkToken, string>;

const BASE_INK: Ink = Object.fromEntries(INK_TOKENS.map((k) => [k, COLORS[k]])) as Ink;

export function toneColor(tone: Tone, theme: ThemeTokens, ink: Ink = BASE_INK): string {
  switch (tone) {
    case "accent":
    case "accentInk":
    case "data":
      return theme[tone];
    case "onStrong":
      return ON_STRONG;
    default:
      return ink[tone];
  }
}

/** `surface2` → `--color-surface-2`, `lineStrong` → `--color-line-strong`: the web's custom property names. */
const cssVar = (k: string) =>
  `--color-${k
    .replace(/([A-Z])/g, "-$1")
    .replace(/(\d)/, "-$1")
    .toLowerCase()}`;

/**
 * The tokens inside a box filled with `fill` (a colour card): white ink, translucent white surfaces and lines, white
 * as the data and accent colour with the fill as their ink, light tints for the status colours. From the shared
 * `onColorTokens`, so web and native colour cards read alike.
 */
export function onColorInk(fill: string, theme: ThemeTokens): { ink: Ink; theme: ThemeTokens } {
  const vars = onColorTokens(fill);
  const ink = Object.fromEntries(INK_TOKENS.map((k) => [k, vars[cssVar(k)] ?? BASE_INK[k]])) as Ink;
  const white = vars["--color-accent"];
  return {
    ink,
    theme: {
      ...theme,
      accent: white,
      accentHover: white,
      accentInk: vars["--color-accent-ink"],
      data: vars["--color-data"],
      dataInk: vars["--color-data-ink"],
    },
  };
}

const DEFAULT_THEME = resolveThemeTokens(null);
const AppThemeContext = createContext<ThemeTokens>(DEFAULT_THEME);
const InkContext = createContext<Ink>(BASE_INK);

/** The neutral tokens where a component is drawn: the page's, or a colour card's re-declared ones. */
export function useInk(): Ink {
  return useContext(InkContext);
}

/** Re-declares the tokens below it for a box filled with `fill` (a colour card); without a fill, nothing changes. */
export function OnColorProvider({ fill, children }: { fill: string | undefined; children: ReactNode }) {
  const theme = useAppTheme();
  const on = useMemo(() => (fill ? onColorInk(fill, theme) : null), [fill, theme]);
  if (!on) return children;
  return createElement(
    InkContext.Provider,
    { value: on.ink },
    createElement(AppThemeContext.Provider, { value: on.theme }, children),
  );
}

/** Palette tokens for components (buttons, tracks, data fills). The canvas stays white whatever the palette. */
export function useAppTheme(): ThemeTokens {
  return useContext(AppThemeContext);
}

/** Applies an app's palette (`activeTheme(app)`) to the components below it; null keeps the defaults. */
export function AppThemeProvider({ theme, children }: { theme: AppTheme | null; children: ReactNode }) {
  const tokens = useMemo(() => (theme ? resolveThemeTokens(theme) : DEFAULT_THEME), [theme]);
  return createElement(AppThemeContext.Provider, { value: tokens }, children);
}

/** The capture orb's glass (web GlassOrb.tsx): a fixed brand blue on every app colour. */
export const ORB = {
  body: "#3f74ec",
  bodyLight: "#4f93f2",
  edge: "#bfeaff00",
  edgeGlow: "#bfeaff99",
  shine: "#ffffff47",
  shineClear: "#ffffff00",
  rim: "#8fdcffb3",
  /** The live orb's layers (web GlassOrb.tsx, top to bottom of its <defs>). */
  bodyTop: "#3f74ec",
  bodyBottom: "#4f93f2",
  liquidA: ["#5aa2f6", "#6cc0fb"],
  liquidB: ["#8fe0ff", "#7ad2ff"],
  crescent: "#e2f7ffb3",
  rimLight: ["#e6f8fff2", "#8fdcffb3", "#c8f0fff2"],
  innerRim: "#ffffff2e",
  bar: "#fffffff7",
  /** The orb's halo on the page (web `.glass-orb` box-shadow). */
  halo: "0 0 0 1px rgba(150, 220, 255, 0.55), 0 0 16px 1px rgba(70, 150, 255, 0.55), 0 10px 22px -8px rgba(30, 80, 220, 0.55)",
} as const;

/**
 * The recording veil (web CaptureDock: `bg-bg/70 backdrop-blur-xl`): the page steps back behind the orb. `wash` sits on
 * the blur; `solid` stands in for it where there is no blur (Android, Reduce Transparency).
 */
export const VEIL = {
  wash: "rgba(255, 255, 255, 0.7)",
  solid: "rgba(255, 255, 255, 0.94)",
} as const;

/** Line-art strokes (onboarding drawings): the soft stroke beside ink. */
export const ART_SOFT = "#a1a1aa";

/** A heat cell's fill and the ink drawn on it; `strong` for the two darkest shades (where a blue mark would vanish). */
export type HeatShade = { bg: string; ink: string; strong: boolean };

/**
 * The look of heat level `level` (1..count; web heat-scale.ts heatStyle): the data colour mixed into the surface by
 * SHADE_MIX with readable ink on the dark shades, or, on a colour card (`fill`), white at ON_COLOR_SHADE_ALPHA with
 * white text on the soft shades and the fill's own colour on the bright ones.
 */
export function heatShade(
  level: number,
  count: number,
  palette: { data: string; dataInk: string; surface: string; ink2: string },
  fill?: string,
): HeatShade {
  const mix = heatMix(level, count);
  const strong = mix >= 70;
  if (fill) {
    const alpha = ON_COLOR_SHADE_ALPHA[SHADE_MIX.indexOf(mix as (typeof SHADE_MIX)[number])] ?? 1;
    return { bg: `rgba(255, 255, 255, ${alpha})`, ink: alpha >= 0.7 ? fill : ON_STRONG, strong };
  }
  return { bg: mixHex(palette.data, palette.surface, mix / 100), ink: strong ? palette.dataInk : palette.ink2, strong };
}
