/**
 * Colour palettes for the web. The palettes, contrast rules and token resolution live in
 * @storelah/shared/theme/palettes (shared with the Expo app); this module re-exports them and
 * adds the solid tokens a palette re-declares as [custom property, value] pairs.
 */
import { resolveThemeTokens, themeVarEntries, type AppTheme } from "@storelah/shared/theme/palettes";

export * from "@storelah/shared/theme/palettes";

/** The solid tokens a palette re-declares, as [custom property, value]: for an inline style on a box. */
export function themeVars(theme: AppTheme): [string, string][] {
  return themeVarEntries(resolveThemeTokens(theme));
}
