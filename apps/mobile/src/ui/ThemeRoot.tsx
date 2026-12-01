// The app's scheme at its root (app/_layout.tsx): the page's neutrals for useInk(), the navigation theme every native
// header and stack card is drawn with, the status bar's words, and the root view's colour (expo-system-ui), so no light
// shows behind a transition or the keyboard in dark. The scheme is Settings' Appearance or the phone's (ui/appearance.ts).
import { DarkTheme, DefaultTheme, ThemeProvider, type Theme } from "expo-router";
import { StatusBar } from "expo-status-bar";
import * as SystemUI from "expo-system-ui";
import { useEffect, useMemo, type ReactNode } from "react";

import { ThemeInkProvider, useTheme, type ThemeLook } from "./tokens";

/**
 * React Navigation's theme from the tokens: the page as the background and as a header's card (so a standard-title
 * header never draws the light card colour on the dark page), the ink, the hairline and the brand's words.
 */
export function navigationTheme(theme: ThemeLook): Theme {
  const base = theme.dark ? DarkTheme : DefaultTheme;
  return {
    ...base,
    colors: {
      ...base.colors,
      primary: theme.brandInk,
      background: theme.ink.bg,
      card: theme.ink.bg,
      text: theme.ink.ink,
      border: theme.ink.line,
      notification: theme.over,
    },
  };
}

export function ThemeRoot({ children }: { children: ReactNode }) {
  const theme = useTheme();
  const nav = useMemo(() => navigationTheme(theme), [theme]);
  useEffect(() => {
    SystemUI.setBackgroundColorAsync(theme.ink.bg).catch(() => {});
  }, [theme.ink.bg]);
  return (
    <ThemeProvider value={nav}>
      <ThemeInkProvider>
        {/* The theme's own style rather than "auto": it changes in the same frame as the choice. A screen with its own
            ground (Notifications' band) still sets its own after this one. */}
        <StatusBar style={theme.statusBar} />
        {children}
      </ThemeInkProvider>
    </ThemeProvider>
  );
}
