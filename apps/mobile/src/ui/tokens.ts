// The native binding of the design tokens (04-DESIGN-SYSTEM.md). Values come from @storelah/shared (the web's
// tokens.css mirror); this is the only file in the app allowed to hold colour literals.
import { createContext, createElement, useContext, useMemo, type ReactNode } from "react";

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

/** Ink for text on a strong fill: the shared accent ink, so there is no second copy of white to drift. */
export const ON_STRONG = COLORS.accentInk;

/** Text and icon tones. `accent` and `accentInk` follow the app palette; the rest never do. */
export type Tone = "ink" | "ink2" | "ink3" | "ok" | "warn" | "bad" | "data" | "accent" | "accentInk" | "onStrong";

export function toneColor(tone: Tone, theme: ThemeTokens): string {
  switch (tone) {
    case "accent":
    case "accentInk":
    case "data":
      return theme[tone];
    case "onStrong":
      return ON_STRONG;
    default:
      return COLORS[tone];
  }
}

const DEFAULT_THEME = resolveThemeTokens(null);
const AppThemeContext = createContext<ThemeTokens>(DEFAULT_THEME);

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
} as const;

/** Line-art strokes (onboarding drawings): the soft stroke beside ink. */
export const ART_SOFT = "#a1a1aa";
