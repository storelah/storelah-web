/**
 * Colour palettes. An app can be given one of five colours (apps.color). A palette changes
 * the app's COMPONENTS only: the tab track, primary buttons, switches, calendar chips and
 * chart series take the colour's strong tone. The page itself (background, cards, borders,
 * body text) always stays on the default white, grey and black, so every app shares one
 * canvas and only the components tell them apart.
 *
 * Text on a coloured component is chosen for contrast: white when the tone is dark enough
 * to carry it (4.5:1 or better), the default dark ink otherwise. See `readableOn`.
 *
 * Applying a palette only re-declares the "solid" design tokens (see tokens.css): the web's
 * `themeCss` (src/lib/themes.ts) does it on `<main>` for an app's own pages, so `bg-accent`,
 * `text-accent-ink`, `bg-track`... pick the colour up without any component knowing about palettes.
 */
import type { AppColor } from "../domain/enums";
import { COLORS } from "./tokens";

export type AppTheme = {
  label: string;
  /** The dot shown in pickers and beside the app's name. */
  swatch: string;
  /** The strong tone used by solid components, and its hover shade. */
  accent: string;
  accentHover: string;
  /** Series colours for charts. The first is the accent, so a single-series chart matches the buttons and tabs. */
  chart: string[];
  /** The frame of the app's window on the apps grid: title bar and border. */
  card: { bar: string; border: string };
};

export const APP_THEMES: Record<AppColor, AppTheme> = {
  red: {
    label: "Red",
    swatch: "#f87171",
    accent: "#b91c1c",
    accentHover: "#991b1b",
    chart: ["#b91c1c", "#ef4444", "#f87171", "#fca5a5", "#fecaca", "#7f1d1d"],
    card: { bar: "#fee2e2", border: "#fca5a5" },
  },
  yellow: {
    label: "Orange",
    swatch: "#fbbf24",
    accent: "#a8480a",
    accentHover: "#8c3a0a",
    chart: ["#a8480a", "#f59e0b", "#fbbf24", "#fcd34d", "#fde68a", "#78350f"],
    card: { bar: "#fef3c7", border: "#fcd34d" },
  },
  green: {
    label: "Green",
    swatch: "#34d399",
    accent: "#047857",
    accentHover: "#065f46",
    chart: ["#047857", "#10b981", "#34d399", "#6ee7b7", "#a7f3d0", "#064e3b"],
    card: { bar: "#d1fae5", border: "#6ee7b7" },
  },
  blue: {
    label: "Blue",
    swatch: "#38bdf8",
    accent: "#0369a1",
    accentHover: "#075985",
    chart: ["#0369a1", "#0ea5e9", "#38bdf8", "#7dd3fc", "#bae6fd", "#0c4a6e"],
    card: { bar: "#e0f2fe", border: "#7dd3fc" },
  },
  purple: {
    label: "Purple",
    swatch: "#a78bfa",
    accent: "#6d28d9",
    accentHover: "#5b21b6",
    chart: ["#6d28d9", "#8b5cf6", "#a78bfa", "#c4b5fd", "#ddd6fe", "#4c1d95"],
    card: { bar: "#ede9fe", border: "#c4b5fd" },
  },
};

/**
 * What app components fill with when the app has no colour (or has it switched off): a blue scale. Mirrors
 * --color-data in tokens.css; charts need the values themselves.
 */
export const DEFAULT_DATA_THEME = {
  accent: "#2563eb",
  chart: ["#2563eb", "#3b82f6", "#60a5fa", "#93c5fd", "#bfdbfe", "#1e3a8a"],
} as const;

const WHITE = "#ffffff";
const INK = "#0a0a0a";

function luminance(hex: string): number {
  const [r, g, b] = [1, 3, 5]
    .map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)
    .map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** WCAG contrast ratio between two #rrggbb colours. */
export function contrast(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

/**
 * The text colour for a component filled with `fill`: white when the fill is dark enough
 * to give white text 4.5:1, otherwise the default dark ink. This is what keeps a palette
 * readable whatever tone it uses.
 */
export function readableOn(fill: string): { ink: string; dark: boolean } {
  const dark = contrast(WHITE, fill) >= 4.5;
  return { ink: dark ? WHITE : INK, dark };
}

/** The palette that applies to an app's own pages, or null when it has no colour or has its colour switched off. */
export function activeTheme(app: { color: AppColor | null; themed: boolean }): AppTheme | null {
  return app.color && app.themed ? APP_THEMES[app.color] : null;
}

/** The solid tokens a palette re-declares. Values are CSS colours (hex, or `rgb(...)` for the track labels). */
export type ThemeTokens = {
  accent: string;
  accentHover: string;
  accentInk: string;
  track: string;
  trackInk: string;
  trackInkHover: string;
  data: string;
  dataInk: string;
};

/** The solid tokens for a palette, or the tokens.css defaults (`COLORS`) when there is none. */
export function resolveThemeTokens(theme: AppTheme | null): ThemeTokens {
  if (!theme) {
    const { accent, accentHover, accentInk, track, trackInk, trackInkHover, data, dataInk } = COLORS;
    return { accent, accentHover, accentInk, track, trackInk, trackInkHover, data, dataInk };
  }
  const { ink, dark } = readableOn(theme.accent);
  return {
    accent: theme.accent,
    accentHover: theme.accentHover,
    accentInk: ink,
    // The tab track is the same solid tone; labels resting on it are slightly quieter than the hovered one.
    track: theme.accent,
    trackInk: dark ? "rgb(255 255 255 / 0.9)" : "rgb(10 10 10 / 0.8)",
    trackInkHover: ink,
    // Data fills in components (charts, progress, calendar) follow the app's colour instead of the default blue.
    data: theme.accent,
    dataInk: ink,
  };
}

/** The tokens as [CSS custom property, value], in the order the web's `themeVars` has always emitted them. */
export function themeVarEntries(t: ThemeTokens): [string, string][] {
  return [
    ["--color-accent", t.accent],
    ["--color-accent-hover", t.accentHover],
    ["--color-accent-ink", t.accentInk],
    ["--color-track", t.track],
    ["--color-track-ink", t.trackInk],
    ["--color-track-ink-hover", t.trackInkHover],
    ["--color-data", t.data],
    ["--color-data-ink", t.dataInk],
  ];
}
