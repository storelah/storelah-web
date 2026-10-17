/**
 * Colour palettes for the web. The palettes, contrast rules and token resolution live in
 * @storelah/shared/theme/palettes (shared with the Expo app); this module re-exports them and
 * adds the CSS that applies a palette to an app's pages.
 */
import { resolveThemeTokens, themeVarEntries, type AppTheme } from "@storelah/shared/theme/palettes";

export * from "@storelah/shared/theme/palettes";

/**
 * CSS that re-declares the solid tokens for the page content. Rendered in a <style> on
 * the app's pages. Page tokens (bg, surface, line, ink...) are deliberately left alone.
 */
export function themeCss(theme: AppTheme): string {
  const vars = themeVars(theme);
  // Scoped to <main>: the header (Build / Apps / Notifications, Settings) belongs to the product, not to
  // the app being viewed, so it keeps the default look. So does anything portalled to <body>,
  // such as the Notifications drawer.
  return `main{${vars.map(([k, v]) => `${k}:${v}`).join(";")}}`;
}

/** The solid tokens a palette re-declares (themeCss), as [custom property, value]: for an inline style on a box. */
export function themeVars(theme: AppTheme): [string, string][] {
  return themeVarEntries(resolveThemeTokens(theme));
}
