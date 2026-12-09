// The native binding of the design tokens (04-DESIGN-SYSTEM.md). Values come from @storelah/shared (the web's
// tokens.css mirror); this is the only file in the app allowed to hold colour literals.
import { createContext, createElement, useContext, useMemo, type ReactNode } from "react";

import { ON_COLOR_SHADE_ALPHA, SHADE_MIX, onColorTokens } from "@storelah/shared/render/color-card";
import { heatMix } from "@storelah/shared/render/heat-scale";
import { mixHex } from "@storelah/shared/theme/chart";
import { contrast, resolveThemeTokens, type AppTheme, type ThemeTokens } from "@storelah/shared/theme/palettes";
import { COLORS, MOTION, RADII } from "@storelah/shared/theme/tokens";

import { useScheme, type Scheme } from "./appearance";

export { COLORS, MOTION, RADII };
export type { ColorToken, RadiusToken } from "@storelah/shared/theme/tokens";
export type { ThemeTokens };

/** Spacing in pt: `gap` between things, `padding` within them. */
export const SPACE = { xs: 4, sm: 8, md: 16, lg: 24, xl: 32 } as const;

/**
 * A card drawn as a glance on Home's top sheet (renderer/glance.ts): its inset at the sides (`pad`) and at its top and
 * foot (`padY`), the sheet's one step (`stack`: between its cards, and between the date and the first), the room
 * above and below "Open <app>" (`around`), the gap between the parts inside a card, the gap between a chip and the
 * words beside it, a chip's height, and the title row's height (`head`: the title on the left, the card's status in
 * the corner on the right, both centred in it), with the figure `belowHead` under it.
 */
export const GLANCE = {
  pad: SPACE.md,
  padY: 14,
  stack: SPACE.sm,
  around: SPACE.sm + SPACE.xs,
  gap: SPACE.sm,
  chipGap: 6,
  chip: 22,
  head: 22,
  belowHead: SPACE.xs,
} as const;

/** Type sizes in pt. Hierarchy comes from weight and colour, not from more sizes. */
export const TYPE = { xs: 11, sm: 12, md: 14, lg: 16, xl: 24, xxl: 30 } as const;

/** Geist PostScript names, embedded by the expo-font plugin and loaded by app/_layout.tsx under the same names. */
export const FONTS = {
  regular: "Geist-Regular",
  medium: "Geist-Medium",
  semibold: "Geist-SemiBold",
  /** Page titles and an app band's name only (board round 60 S7: "700 only on the two title roles"). */
  bold: "Geist-Bold",
  /** A note's italic (round 97), and its bold italic (a note's bold is SemiBold, `.sv-note strong`). */
  italic: "Geist-Italic",
  semiboldItalic: "Geist-SemiBoldItalic",
  mono: "GeistMono-Regular",
  monoMedium: "GeistMono-Medium",
} as const;

/**
 * The type scale: every role text plays in the app, and the only place its size, weight, letter spacing and line live
 * (Text's variants; the Home reference's roles). Weight is the Geist file: the reference's 400, 500 and 600 are
 * Geist Regular, Medium and SemiBold, the weights the app embeds. Colour comes with the role (TEXT_TONE), by
 * importance: what the text is in ink, what qualifies it in ink2, labels and meta in ink3, on the light page and the
 * dark band alike.
 */
export const TEXT = {
  /** The page's title: Home's weekday, an app page's name. */
  display: { fontFamily: FONTS.semibold, fontSize: TYPE.xxl, lineHeight: 36, letterSpacing: -0.6 },
  /** A card's headline figure ("RM 809.00"). */
  figure: { fontFamily: FONTS.regular, fontSize: TYPE.xxl, lineHeight: 36, letterSpacing: -0.6 },
  /** A smaller figure, beside a ring or a bar. */
  figureSm: { fontFamily: FONTS.regular, fontSize: TYPE.xl, lineHeight: 30, letterSpacing: -0.48 },
  /** A big name: a sheet's title. */
  title: { fontFamily: FONTS.semibold, fontSize: TYPE.xl, lineHeight: 30, letterSpacing: -0.48 },
  /** A list's or section's head, a button's words ("Saved in Money", "Open Money"). */
  heading: { fontFamily: FONTS.medium, fontSize: TYPE.lg, lineHeight: 22 },
  /** A card's title ("Monthly budget"): the body's size and weight, drawn a little tighter. */
  cardTitle: { fontFamily: FONTS.regular, fontSize: TYPE.lg, lineHeight: 22, letterSpacing: -0.2 },
  /** Reading text: a row's title, an amount, the date under the weekday. */
  body: { fontFamily: FONTS.regular, fontSize: TYPE.lg, lineHeight: 22 },
  /** A smaller line with weight: a list's sub line, a count link, a form label. */
  label: { fontFamily: FONTS.medium, fontSize: TYPE.md, lineHeight: 20 },
  /** Meta: a row's second line, a figure's sub line, a hint. */
  caption: { fontFamily: FONTS.regular, fontSize: TYPE.sm, lineHeight: 16 },
  /** A card's label over its figure ("Spent this month"), a chip, a badge. */
  eyebrow: { fontFamily: FONTS.medium, fontSize: TYPE.sm, lineHeight: 16 },
  /** A chart's axis labels. */
  axis: { fontFamily: FONTS.regular, fontSize: TYPE.xs, lineHeight: 12 },
  mono: { fontFamily: FONTS.mono, fontSize: TYPE.md, lineHeight: 20 },
  /** A Home section's title ("Messages", "Apps"; round 43 `.un-h`, `.apps-h`): 26/32 Medium, quieter in ink2. */
  sectionTitle: { fontFamily: FONTS.medium, fontSize: 26, lineHeight: 32, letterSpacing: -0.3 },
  /**
   * A top-level screen's title (Home, Notifications, an app's page, Templates; round 39 `.t-display`): iOS's Large Title,
   * 34/41, Geist Bold (board v103 `.t-display` 700).
   */
  largeTitle: { fontFamily: FONTS.bold, fontSize: 34, lineHeight: 41, letterSpacing: -0.6 },
  // The board's design system (rounds 60 to 67). Added beside the roles above, which keep their values so screens not
  // yet ported don't move. A row's title is `body` (16/22 Regular).
  /** A badge's words (the app badge, a poster's name pill): 12/16 Medium. */
  badge: { fontFamily: FONTS.medium, fontSize: TYPE.sm, lineHeight: 16 },
  /** Meta: a row's second line, a value at its right, a tile's sub line: 14/20 Regular, in ink3. */
  meta: { fontFamily: FONTS.regular, fontSize: TYPE.md, lineHeight: 20 },
  /** A short heading in a list or a sheet: 17/22 SemiBold. */
  headline: { fontFamily: FONTS.semibold, fontSize: 17, lineHeight: 22 },
  /** A sheet's title ("Ask AI"): 22/28 SemiBold. */
  title2: { fontFamily: FONTS.semibold, fontSize: 22, lineHeight: 28, letterSpacing: -0.48 },
  /** A page section's heading ("Recently added"): 22/28 SemiBold, a little looser than `title2`. */
  sectionHeading: { fontFamily: FONTS.semibold, fontSize: 22, lineHeight: 28, letterSpacing: -0.2 },
  /**
   * A poster's figure ("RM 12"): 51 SemiBold on a 0.9 line (46). iOS clips a glyph to its line, and Geist stands 1.3 of
   * its size (ascender 1.005, descender 0.295), so a 46 line cut the tops off "RM 129" (founder, 30 Nov). The text gets
   * its whole 66 line and gives 10 back above and below: it takes the 46 the board's line does, its baseline where the
   * board's sits (CSS centres the 66 in the 46), and nothing is cut.
   */
  hero: { fontFamily: FONTS.semibold, fontSize: 51, lineHeight: 66, marginVertical: -10, letterSpacing: -2.04 },
  /** A poster's figure longer than six characters: 34 on the same 0.9 line (31), as `hero`: a 44 line, 6.5 given back. */
  heroLong: { fontFamily: FONTS.semibold, fontSize: 34, lineHeight: 44, marginVertical: -6.5, letterSpacing: -1.36 },
} as const;

/** Home's words, in the prototype's sizes (`poc.html` .hhead, .open, .rhead, .erow). */
export const HOME_TEXT = {
  name: { fontFamily: FONTS.semibold, fontSize: 29, lineHeight: 34, letterSpacing: -0.6 },
  date: { fontFamily: FONTS.regular, fontSize: 17, lineHeight: 22 },
  open: { fontFamily: FONTS.medium, fontSize: 17, lineHeight: 22 },
  entries: { fontFamily: FONTS.semibold, fontSize: 26, lineHeight: 32, letterSpacing: -0.48 },
  count: { fontFamily: FONTS.medium, fontSize: 18, lineHeight: 24 },
  row: { fontFamily: FONTS.regular, fontSize: 18, lineHeight: 24 },
  day: { fontFamily: FONTS.regular, fontSize: 15, lineHeight: 20 },
} as const;

export type TextRole = keyof typeof TEXT;

/**
 * The glance cards' own type (renderer/GlanceParts.tsx), the Home reference's: the title and a card's one grey line at
 * 14/20 Regular, the figure at the display role's 30/36 SemiBold, the word after it (" left") at the body's 16, and a
 * trend's percentage at the label role's 14/20 Medium.
 */
export const GLANCE_TEXT = {
  title: { fontFamily: FONTS.regular, fontSize: TYPE.md, lineHeight: 20 },
  line: { fontFamily: FONTS.regular, fontSize: TYPE.md, lineHeight: 20 },
  figure: TEXT.display,
  unit: { fontFamily: FONTS.regular, fontSize: TYPE.lg, letterSpacing: 0 },
  trend: TEXT.label,
} as const;

/** The one elevation in the system: cards. */
export const CARD_SHADOW = "0 1px 2px rgba(0, 0, 0, 0.08)";
/** A menu floating over the page (a long-press menu): lifted clear of the cards under it. */
export const MENU_SHADOW = "0 8px 28px rgba(0, 0, 0, 0.16)";
/** A tap detail's bubble over the page. */
export const TIP_SHADOW = "0 6px 20px rgba(0, 0, 0, 0.2)";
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

/** Each type role's colour unless a Text says otherwise: labels and meta are quiet (ink3), the rest is ink. */
export const TEXT_TONE: Record<TextRole, Tone> = {
  display: "ink",
  figure: "ink",
  figureSm: "ink",
  title: "ink",
  heading: "ink",
  cardTitle: "ink",
  body: "ink",
  label: "ink",
  caption: "ink3",
  eyebrow: "ink3",
  axis: "ink3",
  mono: "ink",
  sectionTitle: "ink2",
  largeTitle: "ink",
  badge: "ink",
  meta: "ink3",
  headline: "ink",
  title2: "ink",
  sectionHeading: "ink",
  hero: "ink",
  heroLong: "ink",
};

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

/** WCAG AA for body text, which HIG accessibility.md asks of text up to 17 pt. */
export const MIN_TEXT_CONTRAST = 4.5;
/** WCAG AA for a graphic that carries meaning (a bar's fill, an action's colour against its ground). */
export const MIN_GRAPHIC_CONTRAST = 3;

/**
 * Whether the palette's accent shows on `ground` (3:1). The default accent is near-black, so on the dark band (Settings,
 * Notifications) a fill or an action in it would vanish; there it takes the ink instead.
 */
export function accentShows(theme: ThemeTokens, ground: string): boolean {
  return contrast(theme.accent, ground) >= MIN_GRAPHIC_CONTRAST;
}

/**
 * Secondary text on the phone's light surfaces (ink3 as words): 4.8:1 on `surface`, 5.3:1 on white. The ink3 token
 * itself stays the web's #8b8b94 for icons, hints and the dark band, where it already reads.
 */
export const SECONDARY_TEXT = "#6b6b73";
/** The template page's little phone (`poc.html` `--frame`). */
export const PREVIEW_FRAME = "#1c1c1f";
/** What dims the page behind a sheet (`poc.html` `--scrim`). */
export const SCRIM = "rgba(10, 10, 12, 0.34)";
/** All is well: Claude's connected dot, To-do's "You're all caught up this week." (`poc.html` --c-left). */
export const OK_DOT = "#1baf7a";
/** Claude's own mark (`poc.html` I.claude). */
export const CLAUDE_MARK = "#D97757";
/** A bar over a scrolling page (`poc.html` --bar-glass). */
export const BAR_GLASS = "rgba(255, 255, 255, 0.86)";

/**
 * An app page's header in its app's colour (`poc.html` `.apage.app-hd`, `.app-hero`): the Overview/Data switch's white
 * veil, the glass buttons' frosted white (and pressed), their drop, and the scrolled bar's hairline.
 */
export const ON_PAPER = {
  track: "rgba(255, 255, 255, 0.22)",
  glass: "rgba(255, 255, 255, 0.8)",
  glassOn: "rgba(255, 255, 255, 0.95)",
  glassDrop: "0 1px 2px rgba(0, 0, 0, 0.16)",
  line: "rgba(255, 255, 255, 0.28)",
  /** The listening card's words placeholder ("Start talking", `poc.html` .mic-card .mic-live:empty). */
  soft: "rgba(255, 255, 255, 0.7)",
  /** The band's page dots other than the app's own (board v93 `.abar-dots i`). */
  dot: "rgba(255, 255, 255, 0.5)",
} as const;

/** An app page's "Overview | Data" switch on its white page: the chosen tab's soft drop (board v93 `.pg-seg`). */
export const PAGE_SWITCH_DROP = "0 1px 3px rgba(0, 0, 0, 0.1), 0 1px 1px rgba(0, 0, 0, 0.06)";

const readable = new Map<string, string>([[COLORS.ink3, SECONDARY_TEXT]]);

/**
 * `color` as text on the page's neutrals: deepened toward ink in 5 % steps until it reads at 4.5:1 on `surface2`, the
 * darkest ground text sits on. ink3, ok and warn are tuned for icons, dots and fills (3:1); as small text they fall
 * short (ink3 3.4:1 on white), so text gets the nearest shade of the same hue that passes. Colours that already pass,
 * and anything that is not `#rrggbb`, come back unchanged.
 */
export function readableText(color: string): string {
  const hit = readable.get(color);
  if (hit) return hit;
  let out = color;
  for (let keep = 0.95; keep > 0 && contrast(out, COLORS.surface2) < MIN_TEXT_CONTRAST; keep -= 0.05) {
    out = mixHex(color, COLORS.ink, keep);
  }
  readable.set(color, out);
  return out;
}

/** Placeholder text in inputs: ink3 deepened to read at 4.5:1 on every ground an input sits on. */
export const PLACEHOLDER = readableText(COLORS.ink3);

/**
 * A text tone's colour. On the page, every tone that sits on the neutrals is held to 4.5:1 (`readableText`); the inks
 * drawn on a strong fill (`accentInk`, `onStrong`) and a colour card's re-declared inks are already matched to their
 * fill. Under Increase Contrast the quiet tones step up one (ink3 to ink2, ink2 to ink).
 */
export function textColor(tone: Tone, theme: ThemeTokens, ink: Ink = BASE_INK, increaseContrast = false): string {
  const stepped = increaseContrast && tone === "ink3" ? "ink2" : increaseContrast && tone === "ink2" ? "ink" : tone;
  const color = toneColor(stepped, theme, ink);
  // The dark page's ink3 is the icons' grey; its words take the board's lighter --ink-3 (#93939c), 6.1:1 on the page.
  if (ink === PAGE_DARK_INK) return stepped === "ink3" ? THEME.dark.secondaryText : color;
  if (ink !== BASE_INK || stepped === "accentInk" || stepped === "onStrong") return color;
  return readableText(color);
}

/** `color` as text where `ink` is drawn: held to 4.5:1 on the page, left as the colour card chose it on a fill. */
export function textOn(color: string, ink: Ink): string {
  return ink === BASE_INK ? readableText(color) : color;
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

/**
 * The recording veil (web CaptureDock: `bg-bg/70 backdrop-blur-xl`): the page steps back behind the orb. `wash` sits on
 * the blur; `solid` stands in for it where there is no blur (Android, Reduce Transparency).
 */
export const VEIL = {
  wash: "rgba(255, 255, 255, 0.7)",
  solid: "rgba(255, 255, 255, 0.94)",
} as const;

/** One look for the light appearance and one for the dark, picked by the system's (useSchemed). */
export type Schemed<T> = { light: T; dark: T };

/**
 * The look for the app's scheme: Settings' Appearance, or the phone's own with System (ui/appearance.ts useScheme).
 */
export function useSchemed<T>(look: Schemed<T>): T {
  return useScheme() === "dark" ? look.dark : look.light;
}

/**
 * The dock (board v92, rounds 68 and 71: .dbar, .dpill, .tb, .orb): two white round pieces with a glass rim, a capsule
 * holding Apps and the bell straight on it with no tile (the tab in front filled in `on`, the other an outline in
 * `icon`), and the round mic beside it (MIC), its microphone at rest in `on` too (round 81). The board ends on React
 * Bits' Glass Surface with a white frost of .6 (round 71: "I was expecting white rounded button well padded"), so each
 * piece reads as a white button and only its rim shows the glass. `frost`: that white over the system's glass (Liquid
 * Glass's tint) or over the blur (`blur`, the iOS material) where there is no Liquid Glass; `solid`: the piece under
 * Reduce Transparency and on Android; `rim`: the inner light rim and edge drawn where the system draws none (the
 * component's fallback, round 70's `.gs-frost`); `ring` keeps the bell's red dot apart from the white under it.
 */
export const DOCK: Schemed<{
  blur: "systemChromeMaterialLight" | "systemChromeMaterialDark";
  frost: string;
  glass: string;
  solid: string;
  rim: string;
  button: string;
  icon: string;
  on: string;
  ring: string;
}> = {
  light: {
    blur: "systemChromeMaterialLight",
    // Round 71: --gs-frost, white .6.
    frost: "rgba(255, 255, 255, 0.6)",
    // Over the clear Liquid Glass, which bends what is under it instead of blurring it (5 Dec, matched to board v115's
    // Glass Surface on the simulator): a lighter white, so the rows show faintly through, as on the board.
    glass: "rgba(255, 255, 255, 0.45)",
    solid: "#ffffff",
    // Round 70's Glass Surface edge, as the board draws it: black 15% at 2 px and 10% at 10 px inside the rim, and its
    // three soft shadows inside, so the white piece shows a glass rim.
    rim: "inset 0 0 2px 1px rgba(0, 0, 0, 0.15), inset 0 0 10px 4px rgba(0, 0, 0, 0.1), inset 0 4px 16px rgba(17, 17, 26, 0.05), inset 0 8px 24px rgba(17, 17, 26, 0.05), inset 0 16px 56px rgba(17, 17, 26, 0.05)",
    // Board v88 (round 58: "no tile"): Apps and the bell sit on the capsule itself, the other tab in the secondary grey.
    button: "transparent",
    icon: "#6b6b73",
    on: "#0a0a0a",
    ring: "#ffffff",
  },
  dark: {
    blur: "systemChromeMaterialDark",
    // Round 71 dark: black .45.
    frost: "rgba(0, 0, 0, 0.45)",
    glass: "rgba(0, 0, 0, 0.3)",
    solid: "#2c2c30",
    rim: "inset 0 0 2px 1px rgba(255, 255, 255, 0.35), inset 0 0 10px 4px rgba(255, 255, 255, 0.15)",
    button: "transparent",
    icon: "#93939c",
    on: "#f4f4f5",
    ring: "#2c2c30",
  },
};
/** Each piece's lift (round 70, Glass Surface's three soft shadows, rgba(17, 17, 26, .05) each). */
export const DOCK_SHADOW =
  "0 4px 16px rgba(17, 17, 26, 0.05), 0 8px 24px rgba(17, 17, 26, 0.05), 0 16px 56px rgba(17, 17, 26, 0.05)";
/**
 * The mic (board v92, round 68): recording or held, the circle fills brand blue (`disc`) with its mark in white (`ink`):
 * the stop square after a tap, the microphone while held (`.dock:is(.rec, .hold) .orb { background: var(--brand); color:
 * var(--on-brand) }`). At rest its microphone is in the dock's ink, as the bell in front (DOCK `on`; board v110, round
 * 81: `.orb { color: var(--dock-on) }`).
 */
export const MIC = {
  disc: COLORS.brand,
  ink: "#ffffff",
  /** The ring the mic breathes while it listens (`@keyframes micpulse`): ink, 0.1 at rest to 0.06 at its widest. */
  breath: "#0a0a0a",
} as const;

/**
 * The saved green (round 44, Apple's system green; board `--cj-ok`, `--cj-ok-ink`): the capture card's Saved tick and a
 * save's confirmation. `ink` is its words on white (#248A3D, 4.5:1); in dark mode the green itself is light enough.
 */
export const SAVED_GREEN: Schemed<{ fill: string; ink: string }> = {
  light: { fill: "#34C759", ink: "#248A3D" },
  dark: { fill: "#30D158", ink: "#30D158" },
};

/**
 * The capture card (`poc.html` v70 `--cj-*`, .mic-job): white (a raised dark grey in the dark), the bar's track, its
 * blue running to a lighter blue, and the green it turns once saved, with the darker green its percentage reads in.
 */
export const CAPTURE_CARD: Schemed<{
  bg: string;
  /** Its 1 px grey outline (round 96, `--line-strong`), in every state: working, saved and refused. */
  edge: string;
  track: string;
  a: string;
  b: string;
  ok: string;
  okInk: string;
  ink: string;
  ink3: string;
  /** The bar's head and a checkpoint's tick. */
  tick: string;
}> = {
  light: {
    bg: "#ffffff",
    edge: "#d4d4d8",
    track: "#ececf0",
    a: "#0084ff",
    b: "#5cb0ff",
    // Apple's system green once saved (round 44), its words in the darker green that reads 4.5:1 on white.
    ok: SAVED_GREEN.light.fill,
    okInk: SAVED_GREEN.light.ink,
    ink: "#0a0a0a",
    ink3: "#6b6b73",
    tick: "#ffffff",
  },
  dark: {
    bg: "#1f1f22",
    edge: "#3d3d43",
    track: "#34343b",
    a: "#5cb0ff",
    b: "#93cbff",
    ok: SAVED_GREEN.dark.fill,
    okInk: SAVED_GREEN.dark.ink,
    ink: "#f4f4f5",
    ink3: "#93939c",
    tick: "#ffffff",
  },
};
/** The card's lift (`.mic-job` box-shadow); its outline is a spread of its own (captureCardShadow). */
export const CAPTURE_CARD_SHADOW = "0 16px 40px rgba(0, 0, 0, 0.14)";

/**
 * The capture card's and its drop chip's shadow (round 96: "it should have an outline"): the soft lift, then a 1 px
 * outline in `edge` drawn as a spread (`.mic-job { box-shadow: 0 16px 40px rgba(0, 0, 0, .14), 0 0 0 1px var(--line-strong) }`).
 */
export const captureCardShadow = (edge: string) => `${CAPTURE_CARD_SHADOW}, 0 0 0 1px ${edge}`;

/**
 * The drawer that rises from the mic while it is held (`poc.html` v70 .mic-drawer, .mic-dim): the page's own ground over
 * a dimmed page, its handle, "Listening" with a light passing through it, the words in ink (their placeholder in the
 * lighter grey), the voice in ink, and the hint.
 */
export const MIC_DRAWER: Schemed<{ bg: string; grab: string; ink: string; ink3: string; faint: string }> = {
  light: { bg: "#ffffff", grab: "#d4d4d8", ink: "#0a0a0a", ink3: "#6b6b73", faint: "#8b8b94" },
  dark: { bg: "#121214", grab: "#3d3d43", ink: "#f4f4f5", ink3: "#93939c", faint: "#7d7d87" },
};
export const MIC_DRAWER_SHADOW = "0 18px 48px rgba(0, 0, 0, 0.2), 0 2px 6px rgba(0, 0, 0, 0.06)";
export const MIC_DIM = "rgba(0, 0, 0, 0.2)";

/** The sweep across a hidden amount (`poc.html` `--skel-hi`). */
export const SKELETON_SHINE = "#ffffff";
/** How much of it shows at its brightest. */
export const SKELETON_SHINE_OPACITY = 0.75;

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

/**
 * The dark band's looks (Notifications, the floating bar). Its inks re-declare the neutrals for dark ground
 * (DarkInkProvider), so Text, Icon and Chip read correctly inside it without knowing where they sit.
 */
export const HOME = {
  /** The band under the sheet, the Today card on it, and the raised fills inside (a dark pill, the save moment's paper). */
  band: "#0a0a0a",
  card: "#1c1c1e",
  raised: "#2c2c2e",
  /** A saved entry's light on the app's name (BinFlight.tsx). */
  active: "#5aa2f6",
  /** The "Listening" word's sweep: a soft grey with a white highlight passing through it. */
  shinyBase: "#b5b5b5",
  shinyLight: "#ffffff",
  /** A hairline on the dark ground (a dark glass pill's edge). */
  hairline: "rgba(255, 255, 255, 0.10)",
  /**
   * The bottom scroll edge where a list on the band runs under the floating bar (Notifications, TabBarEdge): the band's
   * black (rgb 10, 10, 10), clear a little above the bar, at about half strength by the bar's top edge, and solid by
   * its foot and below it.
   */
  edge: "linear-gradient(to bottom, rgba(10, 10, 10, 0) 0%, rgba(10, 10, 10, 0.14) 12%, rgba(10, 10, 10, 0.45) 25%, rgba(10, 10, 10, 0.8) 45%, rgba(10, 10, 10, 0.96) 70%, #0a0a0a 100%)",
  /** The paper faded in behind the dock on Home (FloatingTabBar's DockFade): clear at its top, the paper's blue at the foot. */
  dockFade: `linear-gradient(to bottom, ${COLORS.paperClear} 0%, ${COLORS.paper} 100%)`,
  /** An app's card on the apps page: its top edge's light (`poc.html` v70 .appcard). */
  appCardShine: "inset 0 1px 0 rgba(255, 255, 255, 0.25)",
} as const;

/**
 * The logo's colours (`public/brand/storelah-sphere.svg`, board `--logo-deep`, `--logo-mid`, the brand blue): the deep
 * navy, the mid blue and the bright blue. In dark mode the board lifts each a step (deep takes mid, mid takes bright),
 * as LOGO_TONES does.
 */
export const LOGO_COLORS = { deep: "#000c3e", mid: "#0432aa", bright: "#185aff" } as const;
export const LOGO_TONES: Schemed<{ deep: string; mid: string }> = {
  light: { deep: LOGO_COLORS.deep, mid: LOGO_COLORS.mid },
  dark: { deep: LOGO_COLORS.mid, mid: LOGO_COLORS.bright },
};

/** The logo sphere's gradient (`poc.html` sphere). */
export const LOGO_STOPS = [
  ["0", "#010314"],
  ["0.44", "#000c3e"],
  ["0.5", "#185aff"],
  ["0.62", "#043ecd"],
  ["1", "#0432aa"],
] as const;

/**
 * Sign in (board v127 round 94 `.au-wel`, round 96 `r96Picture`), the same in both themes: the mesh (the Expenses
 * palette's navy to cyan, two lights over it and a navy veil at the top), the picture's white cards lifted in a deep
 * shade of the brand blue, the still week's floor, and Google's own button and G.
 */
export const SIGN_IN = {
  mesh: {
    ground: ["#03045e", "#0077b6", "#00b4d8"],
    low: ["#00b4d8", "rgba(0, 180, 216, 0)"],
    high: ["#90e0ef", "rgba(144, 224, 239, 0)"],
    veil: ["rgba(3, 4, 94, 0.55)", "rgba(3, 4, 94, 0)"],
  },
  /** The cards, the bars' white and the sticker's rim. */
  white: "#ffffff",
  /** The deep shade of the brand blue every shadow in the picture is cast in. */
  shade: "#003a70",
  cardShadow: "0 1px 2px rgba(0, 58, 112, 0.12), 0 12px 32px -8px rgba(0, 58, 112, 0.34)",
  questionShadow: "0 10px 24px -10px rgba(0, 58, 112, 0.55)",
  floor: "#f4f7fb",
  /**
   * The week in 3D (round 96 `r96Three`): the rest of each day's bar, the cool light from behind, and the mesh's blue
   * bounced up into the bars' sides. The food is Expenses' own colour; the key light, the floor and the rims are white.
   */
  scene: { bar: "#f7f9fc", rimLight: "#c8eeff", bounce: "#0a63b0" },
  google: {
    fill: "#ffffff",
    edge: "#747775",
    ink: "#1f1f1f",
    g: { blue: "#4285F4", green: "#34A853", yellow: "#FBBC05", red: "#EA4335" },
  },
} as const;

/** A light page's white faded in behind the dock (FloatingTabBar): clear at its top, the page's white at the foot. */
export const PAGE_DOCK_FADE = "linear-gradient(to bottom, rgba(255, 255, 255, 0) 0%, #ffffff 100%)";
/** HOME.edge on a light page (Notifications in light mode, TabBarEdge `light`): the same curve into the page's white. */
export const PAGE_EDGE =
  "linear-gradient(to bottom, rgba(255, 255, 255, 0) 0%, rgba(255, 255, 255, 0.14) 12%, rgba(255, 255, 255, 0.45) 25%, rgba(255, 255, 255, 0.8) 45%, rgba(255, 255, 255, 0.96) 70%, #ffffff 100%)";

/** The neutrals on the dark band: white ink, the band's own surfaces, status colours lifted to read on black. */
export const DARK_INK: Ink = {
  bg: HOME.band,
  surface: HOME.card,
  surface2: HOME.raised,
  line: HOME.hairline,
  lineStrong: "rgba(255, 255, 255, 0.18)",
  ink: "#ffffff",
  ink2: "#a1a1aa",
  ink3: "#8b8b94",
  ok: "#4ade80",
  warn: "#fbbf24",
  bad: "#f87171",
};

/** The neutrals on Home's receipt: white ink on blue paper, the band's status colours (`poc.html` --paper-*). */
export const PAPER_INK: Ink = {
  ...DARK_INK,
  bg: COLORS.paper,
  surface: COLORS.paperNew,
  surface2: COLORS.paperNew,
  line: COLORS.paperLine,
  ink: COLORS.paperInk,
  ink2: COLORS.paperInk,
  ink3: COLORS.paperInk3,
};

/** To-do's receipt: its orange, every word on it white (`poc.html` `.td-theme --paper-ink-3`). */
const TODO_PAPER_INK: Ink = { ...PAPER_INK, bg: COLORS.paperTodo, ink3: COLORS.paperInk };
/** Expenses' receipt: its cyan, every word on it white, as the founder chose (`poc.html` v69 `data-look="cyan"`). */
const EXPENSES_PAPER_INK: Ink = { ...PAPER_INK, bg: COLORS.paperExpenses, ink3: COLORS.paperInk };

/**
 * An app's own look on the phone (`poc.html` `.td-theme`, `.hslide[data-app]`, v69's cyan): its receipt on Home
 * (`paper`, with the neutrals on it), and, for To-do and Expenses, its app page's header in that colour with white words
 * on it (`header`, a glass of it once the page scrolls), the receipt's titles in semibold (`paperBold`); the colour its
 * cards mark today, a tick and the day picked with (`accent`, `--c-spent`), with its words on a light ground
 * (`accentInk`); and its charts' scale from the deepest (`scale`, `--b1` to `--b5`). Keyed on the template an app was
 * made from (lookOf), as the web's header is (src/components/app-data/colour.ts), so an app takes it with no data
 * change. Every other app keeps the blue Expenses had before v69 (`BLUE_LOOK`).
 */
export type AppLook = {
  paper: string;
  paperClear: string;
  paperInk: Ink;
  paperBold: boolean;
  accent: string;
  accentInk: string;
  header: boolean;
  scale: readonly [string, string, string, string, string];
  /** Its Home card's palette, which its app page's header takes too (`poc.html` v70 `.appcard`, `.apage.app-hd`). */
  palette: Palette;
  /** Its poster on Home's shelf, whose colours its badge in Recently added shares (`poc.html` round 46 `poster`). */
  poster: Poster;
};

/**
 * A template's poster on Home's shelf (`poc.html` v88, TEMPLATES' `poster`): the poster's fill and the words on it, its
 * name pill (`chip` with `chipInk`; the "+" disc takes `chip` too), and four rings from the one at the centre outwards.
 * `button` is the old "Open" button's colour (round 46); v88's Home draws no Open, and nothing reads it now. A template
 * without one takes storelah's blue (BLUE_POSTER).
 */
export type Poster = {
  bg: string;
  ink: string;
  chip: string;
  chipInk: string;
  button: string;
  rings: readonly [string, string, string, string];
  /**
   * Its app's badge (round 63, "App colour"; ui/AppBadge): the app's own colour with its words, the same in the light
   * and the dark. Expenses' white on #0077b6 is 4.87:1, To-do's #3d1a00 on #ffb627 8.89:1.
   */
  badge: { fill: string; ink: string };
  /**
   * The example figure its poster on the Templates page shows (board v92 round 51's `tpl.fig` and `tpl.lbl`: "RM 22" over
   * "a day to spend"); a template without one shows none.
   */
  example?: { figure: string; label: string };
};

export const EXPENSES_POSTER: Poster = {
  bg: "#0077b6",
  ink: "#ffffff",
  chip: "#03045e",
  chipInk: "#ffffff",
  button: "#03045e",
  rings: ["#caf0f8", "#90e0ef", "#00b4d8", "#0a86c4"],
  badge: { fill: "#0077b6", ink: "#ffffff" },
  example: { figure: "RM 22", label: "a day to spend" },
};

export const TODO_POSTER: Poster = {
  bg: "#ffb627",
  ink: "#3d1a00",
  chip: "#3d1a00",
  chipInk: "#ffffff",
  button: "#3d1a00",
  rings: ["#cc5803", "#e2711d", "#ff9505", "#ffa716"],
  badge: { fill: "#ffb627", ink: "#3d1a00" },
  example: { figure: "5", label: "to do this week" },
};

/**
 * On any poster (round 60): the white "+" on its chip-coloured disc, and the disc pressed, its chip mixed 82% with 18%
 * white (Expenses #30317b, To-do #60432e, the blue #2e3861); `waiting`, the block where its figure goes while it's read.
 */
export const ON_POSTER = { white: "#ffffff", pressedWhite: 0.18, waiting: "rgba(255, 255, 255, 0.2)" } as const;

/** Every other template's (`poc.html` POSTER0): storelah's blue. */
export const BLUE_POSTER: Poster = {
  bg: "#185aff",
  ink: "#ffffff",
  chip: "#000c3e",
  chipInk: "#ffffff",
  button: "#000c3e",
  rings: ["#dbe6ff", "#a9c2ff", "#6f97ff", "#3b72ff"],
  badge: { fill: "#185aff", ink: "#ffffff" },
};

/**
 * An app's palette (`poc.html` v70 `.appcard`, the founder's of 10 Nov: Expenses' "Ocean Breeze", To-do's oranges): five
 * steps, darkest first. The darkest is the ground (Home's card, Up next's corner, the app page's header); the other four
 * ripple in from the top-right corner as quarter rings, lightest at the corner (PaletteRings). White words sit on the
 * darkest step only: 17.8:1 on Expenses' navy; 4.2:1 on To-do's orange, so a soft `shade` on the text side takes it past
 * 4.5. `strip` is the darker strip an app card's action sits on, `track` the header's "Overview | Data" track (its white
 * words 4.5:1 on it), `glass` how much of the ground the header's bar keeps over its blur once scrolled.
 */
export type Palette = {
  steps: readonly [string, string, string, string, string];
  shade: string | null;
  strip: string;
  track: string;
  glass: number;
};

export const EXPENSES_PALETTE: Palette = {
  steps: ["#03045e", "#0077b6", "#00b4d8", "#90e0ef", "#caf0f8"],
  shade: null,
  strip: "rgba(255, 255, 255, 0.14)",
  track: "rgba(255, 255, 255, 0.16)",
  glass: 0.92,
};

export const TODO_PALETTE: Palette = {
  steps: ["#cc5803", "#e2711d", "#ff9505", "#ffb627", "#ffc971"],
  shade: "linear-gradient(100deg, rgba(0, 0, 0, 0.12) 0%, rgba(0, 0, 0, 0) 75%)",
  strip: "rgba(0, 0, 0, 0.16)",
  track: "rgba(0, 0, 0, 0.18)",
  glass: 0.94,
};

/** Every other app's: the blue scale, white words on its deepest step (7:1). */
export const BLUE_PALETTE: Palette = {
  steps: [COLORS.b1, COLORS.b2, COLORS.b3, COLORS.b4, COLORS.b5],
  shade: null,
  strip: "rgba(255, 255, 255, 0.14)",
  track: "rgba(255, 255, 255, 0.16)",
  glass: 0.92,
};

/**
 * The rings' radii, largest first (PaletteRings), as `poc.html` v70 draws each: Up next's corner (all five steps,
 * the darkest outermost), an app card's (the four lighter steps), and the app page's header bar.
 */
export const RINGS = {
  upNext: [55, 44, 33, 22, 11],
  appCard: [68, 52, 36, 20],
  /**
   * A poster's (v88 `.poster::before`: a radial gradient in a 242 square, 30, 46, 64 and 82% of its 171 reach), centred
   * `POSTER_RINGS_AT` in.
   */
  poster: [140, 110, 79, 51],
  /** A template's poster on the Templates page (`.tcard.tposter`: 140, 106, 72 and 38 at its top-right corner). */
  templatePoster: [140, 106, 72, 38],
  header: [100, 76, 52, 28],
} as const;

/** The centre of a poster's rings, in from its top-right corner (`.poster::before`: right and top -81, 242 across). */
export const POSTER_RINGS_AT = { right: 40, top: 40 } as const;

const BLUE_SCALE = [COLORS.b1, COLORS.b2, COLORS.b3, COLORS.b4, COLORS.b5] as const;

/** Expenses' cyan (`poc.html` v69): its header, receipt and dock fade, its charts' scale, and `--exp-ink` on tints. */
export const EXPENSES_LOOK: AppLook = {
  paper: COLORS.paperExpenses,
  paperClear: COLORS.paperExpensesClear,
  paperInk: EXPENSES_PAPER_INK,
  paperBold: false,
  accent: COLORS.exp2,
  accentInk: COLORS.expensesInk,
  header: true,
  scale: [COLORS.exp1, COLORS.exp2, COLORS.exp3, COLORS.exp4, COLORS.exp5],
  palette: EXPENSES_PALETTE,
  poster: EXPENSES_POSTER,
};

export const TODO_LOOK: AppLook = {
  paper: COLORS.paperTodo,
  paperClear: COLORS.paperTodoClear,
  paperInk: TODO_PAPER_INK,
  paperBold: true,
  accent: COLORS.paperTodo,
  accentInk: COLORS.todoInk,
  header: true,
  scale: BLUE_SCALE,
  palette: TODO_PALETTE,
  poster: TODO_POSTER,
};

/** Every other app's: the bright blue Expenses had before v69, with no coloured header. */
export const BLUE_LOOK: AppLook = {
  paper: COLORS.paper,
  paperClear: COLORS.paperClear,
  paperInk: PAPER_INK,
  paperBold: false,
  accent: COLORS.b2,
  accentInk: COLORS.b2,
  header: false,
  scale: BLUE_SCALE,
  palette: BLUE_PALETTE,
  poster: BLUE_POSTER,
};

/**
 * Home's apps page, its first page (`poc.html` appsGrid): no receipt, only the page's own white, so the dock fades into
 * white over it, and anything drawn "on paper" there (the listening card) takes the page's own neutrals.
 */
export const APPS_PAGE_LOOK: AppLook = {
  paper: COLORS.bg,
  paperClear: "rgba(255, 255, 255, 0)",
  paperInk: BASE_INK,
  paperBold: false,
  accent: COLORS.b2,
  accentInk: COLORS.b2,
  header: false,
  scale: BLUE_SCALE,
  palette: BLUE_PALETTE,
  poster: BLUE_POSTER,
};

/**
 * Home's apps page (`poc.html` v70 `.hp-panel`, `.dofirst`, the founder's of 11 to 16 Nov), light and dark: the grey
 * panel behind the header and Up next (`panel`, its foot rounded), the header's white "‹ Home ›" pill (`pill`), Up next's
 * solid card with a 1 pt outline (`card`, `rim`), its words (`ink`, `ink2`, `ink3`), its badge's fill (`badge`; a late one
 * keeps it, its words in `late`, 4.5:1 on it), its grey buttons (`button`), the ring of "Done"'s tick before it's ticked
 * (`tickRing`), the skeleton's shimmer (`sk`, its light `skHi`) and the reminder menu's glass (`menu`) and its shadow with
 * its hairline (`menuShadow`, `poc.html` .rm-menu).
 */
export type UpNextInk = {
  panel: string;
  pill: string;
  card: string;
  rim: string;
  ink: string;
  ink2: string;
  ink3: string;
  badge: string;
  late: string;
  button: string;
  buttonDown: string;
  tickRing: string;
  sk: string;
  skHi: string;
  menu: string;
  menuShadow: string;
};

export const UP_NEXT_LIGHT: UpNextInk = {
  panel: "#f2f2f4",
  pill: "#ffffff",
  card: "#ffffff",
  rim: "#e5e5e8",
  ink: "#0a0a0a",
  ink2: "#52525b",
  ink3: "#6b6b73",
  badge: "#f0f0f2",
  late: "#b22020",
  button: "#f6f6f7",
  buttonDown: "rgba(10, 10, 10, 0.08)",
  tickRing: "#c4c4cc",
  sk: "#ececef",
  skHi: "#f7f7f9",
  menu: "rgba(255, 255, 255, 0.86)",
  menuShadow: "0 16px 40px rgba(0, 0, 0, 0.18), 0 0 0 0.5px rgba(0, 0, 0, 0.08)",
};

export const UP_NEXT_DARK: UpNextInk = {
  panel: "#1b1b1e",
  pill: "#26262b",
  card: "#26262b",
  rim: "rgba(255, 255, 255, 0.14)",
  ink: "#f4f4f5",
  ink2: "#b6b6bd",
  ink3: "#93939c",
  badge: "#34343a",
  late: "#f78b8b",
  button: "#2c2c30",
  buttonDown: "rgba(244, 244, 245, 0.08)",
  tickRing: "#5a5a63",
  sk: "#34343a",
  skHi: "#414148",
  menu: "rgba(44, 44, 48, 0.9)",
  menuShadow: "0 16px 40px rgba(0, 0, 0, 0.18), 0 0 0 0.5px rgba(255, 255, 255, 0.06)",
};

/** Home's apps page's neutrals, light and dark. */
export const UP_NEXT: Schemed<UpNextInk> = { light: UP_NEXT_LIGHT, dark: UP_NEXT_DARK };

/** Home's apps page's neutrals in the system's scheme (useSchemed: the app is light-only today). */
export function useUpNextInk(): UpNextInk {
  return useSchemed(UP_NEXT);
}

/**
 * Home's Shelf (`poc.html` round 46, `--shf-*` over the page's neutrals), light and dark: the page and its words, the
 * messages pill (`msg` with `msgInk`, 8.1:1 light and 9.5:1 dark; all caught up, `calm` with `ink2`), the Add poster's
 * grey and its dashed edge, the shelf's dots, the hairline between rows, the ring of a message's tick, and the round
 * buttons' grey (`surface`).
 */
export type ShelfInk = {
  page: string;
  ink: string;
  ink2: string;
  ink3: string;
  line: string;
  surface: string;
  surface2: string;
  msg: string;
  msgInk: string;
  calm: string;
  add: string;
  addLine: string;
  dot: string;
  dotOn: string;
  tick: string;
  /** A link in words (round 64: Home's "6 new reminders"): 8.1:1 on the white, and on the dark page. */
  linkInk: string;
  /** A late value's words (Recently added's "Overdue"). */
  lateInk: string;
};

export const SHELF_LIGHT: ShelfInk = {
  page: "#ffffff",
  ink: "#0a0a0a",
  ink2: "#52525b",
  ink3: "#6b6b73",
  line: "#e5e5e8",
  surface: "#f6f6f7",
  surface2: "#ededef",
  msg: "#eaf0ff",
  msgInk: "#0b3fc4",
  calm: "#f1f1f4",
  add: "#f3f3f6",
  addLine: "#c4c6cf",
  dot: "#c4c6cf",
  dotOn: "#0084ff",
  tick: "#d4d4d8",
  linkInk: "#0b3fc4",
  lateInk: "#b22020",
};

export const SHELF_DARK: ShelfInk = {
  page: "#121214",
  ink: "#f4f4f5",
  ink2: "#b6b6bd",
  ink3: "#93939c",
  line: "#2c2c31",
  surface: "#1f1f22",
  surface2: "#2c2c30",
  msg: "#16224a",
  msgInk: "#b9ccff",
  calm: "#1f1f22",
  add: "#1b1b1e",
  addLine: "#3d3d43",
  dot: "#3d3d43",
  dotOn: "#5cb0ff",
  tick: "#47474e",
  linkInk: "#b9ccff",
  lateInk: "#f87171",
};

export const SHELF: Schemed<ShelfInk> = { light: SHELF_LIGHT, dark: SHELF_DARK };

/** The Shelf's colours in the system's scheme (useSchemed: the app is light-only today). */
export function useShelfInk(): ShelfInk {
  return useSchemed(SHELF);
}

/**
 * How a date is marked (founder, 1 Dec; board v120 round 93), in every calendar and Pick a day: today is its number in
 * 600 over a 2 pt underline 4 under its baseline, in the number's colour (ui/Underline.tsx); a day picked sits on a
 * grey rounded square (PICKED_RADIUS, round 97) with its number in ink: a month's grid a 30 pt one in the soft grey
 * (`surface`), Pick a day a 38 pt tile (DATE_POPUP), To-do's week strip a box round its weekday and number. No blue or
 * accent on a date. Notifications' date rail keeps its own tiles (TIMELINE_FOCUS).
 */
export const PICKED_DISC = 30;

/**
 * The picked day's corners (board round 97, "make it well padded square grey box instead"): a rounded square, radius 10
 * (Notifications' picked tile's), in the month calendars, Pick a day and To-do's week strip; sizes and greys unchanged.
 */
export const PICKED_RADIUS = 10;

/**
 * Pick a day's heatmap (board round 97, "heatmap or activities. light blue to darker light blue", `--nh1` to `--nh4`):
 * a day's tile tinted by how many reminders it holds, one, two, three, four or more, in tints of the brand blue (light:
 * 10, 20, 32 and 45% over white; dark: 20, 32, 44 and 56% of the dark brand ink over the popup), its number in `ink`.
 */
export const PICK_HEAT: Schemed<{ steps: readonly [string, string, string, string]; ink: string }> = {
  light: { steps: ["#e6f3ff", "#cce6ff", "#add8ff", "#8cc8ff"], ink: "#0a0a0a" },
  dark: { steps: ["#2b3c4e", "#334d69", "#3a5f83", "#41709e"], ink: "#ffffff" },
};

/**
 * Notifications' date rail (board v110, rounds 81 and 83): which of the page's line tokens it takes. The 1 pt line down
 * the rail's middle is the line (dark: the strong line, as the board's dark rail is), and the 5 pt dot it ends on the
 * strong line.
 */
export const TIMELINE_RAIL: Schemed<{ line: InkToken; end: InkToken }> = {
  light: { line: "line", end: "lineStrong" },
  dark: { line: "lineStrong", end: "lineStrong" },
};

/**
 * The rail's today in focus (board v112 round 87 `.n-node.now`, after Apple Calendar's icon; founder: "white bg, red
 * text above"): a white tile on round 70's soft shadow, white in dark mode too, with its number in the light page's
 * ink; its weekday red (#dc2626, 4.83:1 on the white) and Semibold. A picked later day sits on the page's soft grey
 * instead, no shadow (round 93).
 */
export const TIMELINE_FOCUS = {
  tile: "#ffffff",
  shadow: "0 1px 2px rgba(17, 17, 26, 0.08), 0 2px 8px rgba(17, 17, 26, 0.1)",
  num: SHELF_LIGHT.ink,
  today: COLORS.bad,
} as const;

/** A spent day's number and a day's dot on Notifications' Pick a day (`--ink-3i`, the board's v88 `.n-cal`). */
export const DAY_FAINT: Schemed<string> = { light: "#8b8b94", dark: "#7d7d87" };

/** "Done"'s tick once ticked: To-do's own orange, as its rows' ticks fill (`poc.html` .df-done.on .df-ck). */
export const TICK_FILL = COLORS.paperTodo;

/** A to-do's tick before it's ticked: a lighter ring than the words' grey (`poc.html` v70 `--tick-ring`), as Up next's. */
export const TICK_RING = UP_NEXT_LIGHT.tickRing;

/**
 * A grey badge (`poc.html` `.tbadge`), one look wherever it shows (a to-do's time on its row, a preview's badges): 24
 * high, 8 in, 8 round, on the ink at 7% over the card's grey.
 */
export const TBADGE = {
  height: 24,
  paddingHorizontal: 8,
  borderRadius: 8,
  justifyContent: "center",
  backgroundColor: mixHex(COLORS.ink, COLORS.surface, 0.07),
} as const;

/** A grey badge's words (`poc.html` `.tbadge`): Medium 13 in ink-2, on the badge's whole 24. */
export const TBADGE_WORDS = { fontFamily: FONTS.medium, fontSize: 13, lineHeight: 24, color: COLORS.ink2 } as const;

/**
 * The small pictures in empty spaces (ui/EmptyArt.tsx, `poc.html` v70 ART): a soft blob, a card, its lines and the accent
 * (sparkles, ticks, the dashed "+"), light and dark; and the fixed colours the pictures' apps and sun are drawn in.
 */
export type ArtInk = { blob: string; card: string; line: string; accent: string };
export const ART_LIGHT: ArtInk = { blob: "#e6f3ff", card: "#ffffff", line: "#c6d6ff", accent: "#0084ff" };
export const ART_DARK: ArtInk = { blob: "#0e2c4a", card: "#26262b", line: "#3a4a7a", accent: "#5cb0ff" };
export const ART_FIXED = {
  white: "#ffffff",
  expenses: EXPENSES_PALETTE.steps[0],
  expensesDot: EXPENSES_PALETTE.steps[2],
  todo: TODO_PALETTE.steps[0],
  calendarTop: COLORS.paperTodo,
  sun: TODO_PALETTE.steps[3],
} as const;

/** The pictures' ink, light and dark. */
export const ART: Schemed<ArtInk> = { light: ART_LIGHT, dark: ART_DARK };

/** The pictures' ink in the system's scheme (useSchemed). */
export function useArtInk(): ArtInk {
  return useSchemed(ART);
}

/**
 * A calendar's fills in an app's look (`poc.html` v88 `.cd.sp1` to `.sp3`, `.ld1` to `.ld5`, `.cm i`; rounds 59 to 66):
 * the Heatmap's four steps of spending over the daily plan (HEAT_LIGHT, HEAT_DARK), each a fill with its number's ink;
 * Activity's dots for money in, commitments and spending; To-do's five steps of what's left, in its oranges. Keyed on
 * the look itself (calendarInkOf), so no look gains a field.
 */
export type CalendarStep = { fill: string; ink: string };
export type CalendarInk = {
  heat: readonly [CalendarStep, CalendarStep, CalendarStep, CalendarStep];
  dots: { in: string; commit: string; spend: string };
  shade: readonly [CalendarStep, CalendarStep, CalendarStep, CalendarStep, CalendarStep];
  /** A key swatch's 1 pt inset ring. */
  swatchRing: string;
};

const step = (fill: string, ink: string): CalendarStep => ({ fill, ink });

const TODO_SHADE_LIGHT = [
  step("#ffefd6", "#0a0a0a"),
  step("#ffd19a", "#0a0a0a"),
  step("#f5ae73", "#0a0a0a"),
  step("#f76b15", "#0a0a0a"),
  step("#cc4e00", "#ffffff"),
] as const;
const TODO_SHADE_DARK = [
  step("#562800", "#ffffff"),
  step("#7e451d", "#ffffff"),
  step("#a35829", "#ffffff"),
  step("#f76b15", "#121214"),
  step("#ffa057", "#121214"),
] as const;
/**
 * The Heatmap's four steps (< 33%, 33–66%, 66–100% and over the daily plan; board round 85, `--hm1` to `--hm4`): three
 * of the template's blues, deeper as more is spent, then the over-plan red. Light: #caf0f8 and #90e0ef with the ink
 * (16.3 and 13.3:1), then the navy #03045e with white (17.75:1; round 87, founder: "prefer to the above spending
 * breakdown colour chart": Spending breakdown's own first colour, where it was #0077b6). Dark, the same way, light to
 * deep: #90e0ef and #00b4d8 with the dark page's colour (12.56 and 7.59:1), then #0077b6 with white, the dark chart's
 * own first colour. Over plan #dc2626 with white (4.83:1) in both.
 */
const HEAT_LIGHT = [
  step("#caf0f8", "#0a0a0a"),
  step("#90e0ef", "#0a0a0a"),
  step("#03045e", "#ffffff"),
  step("#dc2626", "#ffffff"),
] as const;
const HEAT_DARK = [
  step("#90e0ef", "#121214"),
  step("#00b4d8", "#121214"),
  step("#0077b6", "#ffffff"),
  step("#dc2626", "#ffffff"),
] as const;
const DOTS_LIGHT = { in: "#1a9150", commit: "#5b6472", spend: "#0891b2" } as const;
const DOTS_DARK = { in: "#22a55a", commit: "#a1a1aa", spend: "#00b4d8" } as const;
const RING_LIGHT = "rgba(0, 0, 0, 0.08)";
const RING_DARK = "rgba(255, 255, 255, 0.08)";

export const EXPENSES_CALENDAR: Schemed<CalendarInk> = {
  light: {
    heat: HEAT_LIGHT,
    dots: DOTS_LIGHT,
    shade: TODO_SHADE_LIGHT,
    swatchRing: RING_LIGHT,
  },
  dark: {
    heat: HEAT_DARK,
    dots: DOTS_DARK,
    shade: TODO_SHADE_DARK,
    swatchRing: RING_DARK,
  },
};

export const TODO_CALENDAR: Schemed<CalendarInk> = {
  light: { heat: HEAT_LIGHT, dots: DOTS_LIGHT, shade: TODO_SHADE_LIGHT, swatchRing: RING_LIGHT },
  dark: { heat: HEAT_DARK, dots: DOTS_DARK, shade: TODO_SHADE_DARK, swatchRing: RING_DARK },
};

/** Every other app's: the same Heatmap steps. */
export const BLUE_CALENDAR: Schemed<CalendarInk> = {
  light: { heat: HEAT_LIGHT, dots: DOTS_LIGHT, shade: TODO_SHADE_LIGHT, swatchRing: RING_LIGHT },
  dark: { heat: HEAT_DARK, dots: DOTS_DARK, shade: TODO_SHADE_DARK, swatchRing: RING_DARK },
};

/** An app's calendar fills, by its look. */
export const calendarInkOf = (look: AppLook): Schemed<CalendarInk> =>
  look === EXPENSES_LOOK ? EXPENSES_CALENDAR : look === TODO_LOOK ? TODO_CALENDAR : BLUE_CALENDAR;

/** The calendar fills of the app being drawn, in the system's scheme. */
export function useCalendarInk(): CalendarInk {
  return useSchemed(calendarInkOf(useLook()));
}

/** Every look, in a fixed order: Home fades its dock into each by how much of it is on show. */
export const APP_LOOKS: readonly AppLook[] = [EXPENSES_LOOK, TODO_LOOK, BLUE_LOOK, APPS_PAGE_LOOK];

/** The template slugs with a look of their own: Expenses (`personal-finance`) and To-do. */
const TEMPLATE_LOOKS: Readonly<Record<string, AppLook>> = { "personal-finance": EXPENSES_LOOK, todo: TODO_LOOK };

/** The look of an app made from `templateSlug`. */
export const lookOf = (templateSlug: string | null | undefined): AppLook =>
  (templateSlug && TEMPLATE_LOOKS[templateSlug]) || BLUE_LOOK;

const LookContext = createContext<AppLook>(EXPENSES_LOOK);

/** The look of the app being drawn: Expenses' outside any (setup and its drawers are Expenses'). */
export function useLook(): AppLook {
  return useContext(LookContext);
}

/** Gives what is below it an app's look. */
export function LookProvider({ look, children }: { look: AppLook; children: ReactNode }) {
  return createElement(LookContext.Provider, { value: look }, children);
}

/** Whether `ink` is the dark band's: for the few looks no ink token carries (a scroll indicator, the keyboard). */
export const onDark = (ink: Ink): boolean =>
  ink === DARK_INK ||
  ink === PAGE_DARK_INK ||
  ink === PAPER_INK ||
  ink === TODO_PAPER_INK ||
  ink === EXPENSES_PAPER_INK;

/**
 * The neutrals a control (a button, a choice chip, an input) is drawn with where `ink` is: the band's on a dark ground
 * (Settings, Notifications, an entry's detail), else the page's. A colour card's re-declared inks are not taken: its
 * controls keep the page's look, as on the web.
 */
export function controlInk(ink: Ink): Ink {
  return onDark(ink) ? ink : BASE_INK;
}

/**
 * The strong fill of a primary button or a checked chip on the ground `n.bg` (from `controlInk`): the accent with its
 * ink, or, where the accent would vanish (the default near-black on the band), the ink with the ground's colour as its
 * label, white on black.
 */
export function strongFill(theme: ThemeTokens, n: Ink): { bg: string; ink: string } {
  return accentShows(theme, n.bg) ? { bg: theme.accent, ink: theme.accentInk } : { bg: n.ink, ink: n.bg };
}

/** A Card's look: its fill and edge, its shadow, and `inset`, the fill of a well inside it (an avatar's circle). */
export type CardLook = { fill: string; line: string; shadow: string | undefined; inset: string };

/** On the page (and on a colour card): white, a hairline, the one card shadow, `surface` for what sits inside. */
const CARD_LIGHT: CardLook = { fill: COLORS.bg, line: COLORS.line, shadow: CARD_SHADOW, inset: COLORS.surface };
/**
 * On the dark band: Home's card grey (the Today card's), the band's hairline and no shadow (none shows on black), and
 * the raised grey for what sits inside it.
 */
const CARD_DARK: CardLook = { fill: HOME.card, line: HOME.hairline, shadow: undefined, inset: HOME.raised };

/** How a Card is drawn where `ink` is: the page's white card, or the band's grey one. */
export function cardLook(ink: Ink): CardLook {
  if (ink === PAGE_DARK_INK) return PAGE_DARK_CARD;
  return onDark(ink) ? CARD_DARK : CARD_LIGHT;
}

/** Re-declares the neutrals below it for the dark band (Home's switcher, Today card and tab bar, Notifications, Settings). */
export function DarkInkProvider({ children }: { children: ReactNode }) {
  return createElement(InkContext.Provider, { value: DARK_INK }, children);
}

/** Re-declares the neutrals for Home's receipt in the app's look, as DarkInkProvider does for the dark band. */
export function PaperInkProvider({ children }: { children: ReactNode }) {
  return createElement(InkContext.Provider, { value: useLook().paperInk }, children);
}

/**
 * The page's neutrals, or the dark band's with `dark`. For a view that switches ground in place (the floating bar):
 * the provider stays in the tree either way, so a switch re-colours what is below it instead of mounting it again.
 */
export function InkProvider({ dark, children }: { dark: boolean; children: ReactNode }) {
  return createElement(InkContext.Provider, { value: dark ? DARK_INK : BASE_INK }, children);
}

/** What a list badge says about its row: late, due today, or anything else. */
export type BadgeTone = "bad" | "soon" | "neutral";

/** A badge's soft fill and its words' colour. */
export type BadgeLook = { bg: string; text: string };

/**
 * List badges (renderer/ListItem.tsx `Badge`): a soft tint of the tone with its words in the tone, deepened to read at
 * 4.5:1 on the tint. On the page: red, a dark amber (#b45309 deepened to #a14a07, which
 * #b45309 itself misses on the tint over the grey tiles) and a grey wash; on the dark band: the band's lifted red
 * and a bright amber (#fbbf24) over the card grey; on a colour card: the card's own translucent white, with late in its
 * re-declared red.
 */
const BADGE_LIGHT: Record<BadgeTone, BadgeLook> = {
  bad: { bg: "rgba(220, 38, 38, 0.10)", text: "#b91c1c" },
  soon: { bg: "rgba(217, 119, 6, 0.10)", text: "#a14a07" },
  neutral: { bg: "rgba(10, 10, 10, 0.05)", text: COLORS.ink2 },
};
const BADGE_DARK: Record<BadgeTone, BadgeLook> = {
  bad: { bg: "rgba(248, 113, 113, 0.16)", text: DARK_INK.bad },
  soon: { bg: "rgba(251, 191, 36, 0.16)", text: DARK_INK.warn },
  neutral: { bg: "rgba(255, 255, 255, 0.08)", text: DARK_INK.ink2 },
};

/** The tones a glance card's status takes in its corner (renderer/GlanceParts.tsx `StatusBadge`). */
export type StatusTone = "ok" | "warn" | "bad" | "neutral";

/**
 * A glance card's status badge: the status colour itself at 10 % behind the words in that colour, no outline ("On
 * track" in the ok green, "1 overdue" in the bad red), unlike the list badges' deepened words. On a colour card, its
 * translucent white with the card's re-declared inks.
 */
const STATUS_LIGHT: Record<StatusTone, BadgeLook> = {
  ok: { bg: "rgba(22, 163, 74, 0.10)", text: COLORS.ok },
  warn: { bg: "rgba(217, 119, 6, 0.10)", text: COLORS.warn },
  bad: { bg: "rgba(220, 38, 38, 0.10)", text: COLORS.bad },
  neutral: { bg: "rgba(10, 10, 10, 0.05)", text: COLORS.ink2 },
};

/** How a glance card's status badge of `tone` is drawn where `ink` is (the sheet's page, or a colour card). */
export function statusLook(tone: StatusTone, ink: Ink): BadgeLook {
  if (ink === BASE_INK) return STATUS_LIGHT[tone];
  if (ink === PAGE_DARK_INK) return STATUS_DARK[tone];
  return { bg: ON_COLOR_RAISED, text: tone === "neutral" ? ink.ink : ink[tone] };
}

/** A glance budget's even-pace line on the page (GlancePlot): a mid grey, lighter than the axis words. */
export const GLANCE_PACE = "#b5b5bb";

/** How a badge of `tone` is drawn where `ink` is (the page, the dark band, or a colour card's re-declared inks). */
export function badgeLook(tone: BadgeTone, ink: Ink): BadgeLook {
  if (onDark(ink)) return BADGE_DARK[tone];
  if (ink === BASE_INK) return BADGE_LIGHT[tone];
  return { bg: ON_COLOR_RAISED, text: tone === "bad" ? ink.bad : ink.ink };
}

/**
 * The heatmap's green ramp (renderer/blocks/Heatmap.tsx), level 0 to 3: an empty day in the hairline grey, then a
 * light, a mid and the ok green.
 */
export const HEAT_RAMP = [COLORS.line, "#bbf7d0", "#4ade80", COLORS.ok] as const;

/**
 * The widget blocks' sizes (renderer/blocks): the grey card and its inset, the gaps between its parts, a progress bar,
 * the bar chart's bars, bands and dotted limit line, the week's day dots, the heatmap's cells, a list row's height by
 * where it is drawn (`band` on Home's dark band, `page` on an app page, `card` inside a grey card), a to-do's
 * checkbox, and the segmented control.
 */
export const WIDGET = {
  card: {
    radius: RADII.lg,
    padX: GLANCE.pad,
    padY: GLANCE.padY,
    bodyGap: SPACE.sm,
    bodyGapTight: SPACE.xs,
    subtitleGap: 6,
  },
  progress: { height: 6 },
  bar: {
    /** Bar width: a value over every bar, a value over today's only, a timeline across the card, a timeline inline. */
    width: { all: 26, some: 20, timeline: 28, inline: 12 },
    /** An inline chart's width, beside the card's figure. */
    inlineWidth: 172,
    radius: 4,
    radiusSmall: 3,
    /** A zero day's flat stub, and a timeline's (and a timeline bar's least height). */
    stub: 2,
    stubTimeline: 3,
    /** Room over the plot for the values, and under it for the day labels (their baseline `labelBase` below the plot). */
    valueBand: 18,
    valueGap: 6,
    labelBand: 22,
    labelBase: 18,
    /** A timeline's day labels sit closer (M T W …): the band and the baseline under the plot. */
    labelBandTimeline: 20,
    labelBaseTimeline: 16,
    limitStroke: 1.5,
    limitDash: "1 4",
  },
  dots: { size: 28, check: 16, ring: 1.5, labelGap: 2 },
  heat: {
    monthBand: 18,
    monthBandSmall: 14,
    monthBase: 6,
    bigCell: 16,
    radius: 5,
    radiusSmall: 3,
    scaleCell: 12,
    scaleRadius: 3,
  },
  /** A line over weeks: its stroke and end dot, the room inside its edges, its floor under the lowest point (a share of the span), the labels' gap. */
  line: { stroke: 2, dot: 3.5, inset: 4, headroom: 0.15, labelGap: 4 },
  /** Choice chips over a card's visual (which lift a line follows). */
  chips: { height: 32, padX: 12, gap: 6, below: SPACE.sm },
  category: { padTop: 6, padBottom: 8, barGap: 6 },
  row: { band: 47, page: 56, card: 46, paper: 56 },
  task: {
    band: 47,
    page: 56,
    card: 32,
    paper: 56,
    check: { band: 20, page: 20, card: 18, paper: 20 },
    gap: { band: SPACE.sm, page: SPACE.md - SPACE.xs, card: 10, paper: 12 },
    /**
     * A tick confirms itself: a ring draws round the check for `confirmMs` (a tap meanwhile takes it back), then the
     * change is made; `ring` is the ring's stroke. Under Reduce Motion the ring stands whole for the same hold.
     */
    confirmMs: 2000,
    ring: 2,
  },
  /** A section's head on the page: its room above (over the page's gap) and to its rows below. */
  section: { above: SPACE.sm, below: SPACE.xs, groupGap: 12 },
  segmented: { height: 36, pad: 3, radius: 12, innerRadius: 9 },
  /**
   * The Data page's grid (renderer/blocks/DataGrid.tsx): its header row and rows, their type (13 Medium names, 15 body,
   * the ID in 12 mono), the table tabs' underline, and the soft shadow on the pinned column's edge while it scrolls.
   */
  grid: {
    head: 32,
    row: 44,
    headText: { fontFamily: FONTS.medium, fontSize: 13, lineHeight: 18 },
    cellText: { fontFamily: FONTS.regular, fontSize: 15, lineHeight: 20 },
    idText: { fontFamily: FONTS.mono, fontSize: TYPE.sm, lineHeight: 16 },
    hintIcon: 13,
    checkbox: 18,
    pinShadow: "4px 0 8px rgba(0, 0, 0, 0.06)",
    tabUnderline: 2,
    tabHeight: 40,
  },
  /** The ↗ beside a recent personal best. */
  trendIcon: 16,
} as const;

// v102 port: a0

/** Radix yellow 9 (board v103 `--rx-yellow-9`), the same in both themes: Daily spending's under-plan underline. */
export const YELLOW_9 = "#ffe629";

/** White on the brand blue (board `--on-brand`), in both themes: the brand marks. */
export const ON_BRAND = "#ffffff";

/**
 * The first open's guide (board v127 rounds 94-95, `.onb`): its own heavier scrim (`--onb-scrim`, .66 light, .74 dark),
 * the Messenger-blue bubble's lift (`.gc`) and Skip's (`.gskip`, in the page's colours).
 */
export const GUIDE_LOOK: Schemed<{ scrim: string }> = {
  light: { scrim: "rgba(10, 10, 12, 0.66)" },
  dark: { scrim: "rgba(0, 0, 0, 0.74)" },
};
export const GUIDE_SHADOW = {
  bubble: "0 1px 2px rgba(17, 17, 26, 0.10), 0 4px 12px rgba(0, 132, 255, 0.25)",
  skip: "0 1px 2px rgba(17, 17, 26, 0.08), 0 2px 8px rgba(17, 17, 26, 0.10)",
} as const;

/**
 * A text field's caret and selection (board round 97: `caret-color: var(--brand-ink)`, and "no ring on a field; the
 * caret shows it"): the brand's text blue in the page's scheme, spread onto every text input. No field draws a focus ring.
 */
export function caretOf(t: Pick<ThemeLook, "brandInk">): { selectionColor: string; cursorColor: string } {
  return { selectionColor: t.brandInk, cursorColor: t.brandInk };
}

/** Apple's systemGray3 (HIG Color, iOS), light and dark: lighter than any words' grey, for a picture that says nothing. */
export const SYSTEM_GRAY_3: Schemed<string> = { light: "#c7c7cc", dark: "#48484a" };

/**
 * The one empty state (ui/EmptyState.tsx, board v112 `.es`): the art in systemGray3 (round 87 `--es-art`, founder:
 * "lighter grey consistently for all the empty placeholders"), the title in the page's ink.
 */
export const EMPTY_STATE: Schemed<{ art: string; title: string }> = {
  light: { art: SYSTEM_GRAY_3.light, title: SHELF_LIGHT.ink },
  dark: { art: SYSTEM_GRAY_3.dark, title: SHELF_DARK.ink },
};

/**
 * Every switch's chosen segment (renderer/blocks/Segmented.tsx, board v103 round 79 `#display .seg2
 * button[aria-selected]`): in light it lifts on one soft shadow with no ring, on the ground's white (`fill` undefined);
 * in dark it keeps a 1 pt ring in `--line` on `--surface-2`, with no shadow.
 */
export const SWITCH_ON: Schemed<{ fill: string | undefined; shadow: string | undefined; ring: string | undefined }> = {
  light: { fill: undefined, shadow: "0 1px 2px rgba(17, 17, 26, 0.08)", ring: undefined },
  dark: { fill: SHELF_DARK.surface2, shadow: undefined, ring: SHELF_DARK.line },
};

/**
 * Every toast (ui/Toast.tsx ToastPill; round 80, the founder, 1 Dec: "make the toast more professional ... not asking u
 * to put colours or icons"), as Sonner's default toast (emilkowalski/sonner `src/styles.css`, `[data-sonner-toast]
 * [data-styled='true']`: `background: var(--normal-bg)`, `border: 1px solid var(--normal-border)`, `box-shadow: 0px
 * 4px 12px rgba(0, 0, 0, 0.1)`; `[data-button]`: `color: var(--normal-bg)`, `background: var(--normal-text)`): a card
 * on the page's raised surface, white in light (Sonner's light `--normal-bg: #fff`) and the board's `--surface-2` in
 * dark, ringed in the hairline that shows on it (`--line`; `--line-strong` in dark), its words in ink. No blue and no
 * icons. A toast carries no action: an Undo is the undo ring (UNDO_RING, round 88).
 */
export const TOAST: Schemed<{
  fill: string;
  line: string;
  ink: string;
  shadow: string;
}> = {
  light: {
    fill: SHELF_LIGHT.page,
    line: SHELF_LIGHT.line,
    ink: SHELF_LIGHT.ink,
    shadow: "0px 4px 12px rgba(0, 0, 0, 0.1)",
  },
  dark: {
    fill: SHELF_DARK.surface2,
    // `--line-strong` (PAGE_DARK_INK.lineStrong): `--line` is the fill's own grey in dark.
    line: "#3d3d43",
    ink: SHELF_DARK.ink,
    shadow: "0px 4px 12px rgba(0, 0, 0, 0.1)",
  },
};

// v113 port: u

/**
 * The undo ring (board v113, round 88, `.undo-ring`; the founder: "a bottom left undo circle that fully loads up that
 * is minimalistic. apply this design for all of the undo"): a 44 round button 16 from the screen's left, its middle
 * level with the dock's (16 above the safe area's foot where there is no dock), on the dock's glass (DockGlass), with
 * Lucide's undo-2 (20, a 1.75 line) in the dock's ink and a 2.5 ink ring on its rim that fills clockwise from 12 over
 * the undo window, then fades out over 200 ms.
 */
export const UNDO_RING = { size: 44, left: 16, lift: 16, glyph: 20, stroke: 1.75, ring: 2.5, fadeMs: 200 } as const;

// v102 port: b2

/**
 * A row preview's value badge (board v110 `.sv81 .sv-badges .tbadge`, round 82 D: "the badges same padding but
 * circular"): the app badge's 4 by 8 and 24 high, but round, on the soft grey; its words Medium 12/16 in ink-2 ("Work",
 * "High priority"), a late one's red on the same grey. Editing, the pickers keep its size and shape, with their caret.
 */
export const PREVIEW_BADGE = {
  pill: {
    height: 24,
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 999,
    justifyContent: "center",
    backgroundColor: COLORS.surface,
  },
  words: { fontFamily: FONTS.medium, fontSize: 12, lineHeight: 16, color: COLORS.ink2 },
} as const;

/**
 * A row preview's card (board v110 `.sv81`, round 81: "make it white popup default"): no band. Its top row, 16 from the
 * card's top, holds the app's badge and Close (`.x-btn`: 32 square, 10 corners, the soft grey, an xmark of 16 at 2 in
 * ink-2), and stays put while the rest scrolls; 10 under it the title. Its foot (`.sv-foot`), 18 under the rest: two
 * equal buttons 8 apart (`footButton`), each the app's default grey button (`.sv-b`: ui/Button.tsx `soft`). Editing,
 * Done is the one filled in the brand blue (`brand`, SemiBold); recording, Edit by voice is too (`.sv-vmic.rec`).
 * Round 92/93: the preview's foot is one round pill on the leading side (`voice`, `.sv-foot .sv-vmic`: 44 tall, fully
 * round, 14 in before the mic and 18 after the words); Expand sits 12 left of Close (`expandGap`, `.sv-tb`); "View info"
 * is quieter (`more`: 13/18 Regular in ink-3, 2 to its chevron).
 */
export const PREVIEW_CARD = {
  top: 16,
  close: { size: 32, radius: RADII.sm, glyph: 16 },
  expandGap: 12,
  voice: { paddingLeft: 14, paddingRight: 18, borderRadius: 22 },
  more: { fontFamily: FONTS.regular, fontSize: 13, lineHeight: 18, gap: 2 },
  /** Under the top row to the title: the card's 14, 4 back. */
  underTop: 10,
  /**
   * Above the foot, the card's 14 and 4 more: 10 of it inside the scroll, so a last control's pull (Delete's 10 back)
   * isn't cut off, and 8 outside.
   */
  overFoot: { inScroll: 10, out: 8 },
  foot: { gap: 8 },
  /** Each foot button's style: an equal share of the foot. */
  footButton: { flex: 1, minWidth: 0 },
  /** A to-do's tick once ticked: white on To-do's orange (TICK_FILL). */
  tickInk: "#ffffff",
} as const;

/** Data's "+" and pencil (board v103 `.addfab`): lifted on a soft shadow in the brand's blue. */
export const DATA_ADD_SHADOW = "0 2px 8px rgba(0, 132, 255, 0.22)";

/**
 * The wash a row gets as it lands or changes (board `.spot`): the look's colour at 18%, held for 40% of 2.1 s, then
 * faded; 1.6 s still under Reduce Motion. Recently added's new row (features/home/RecentlyAdded.tsx) and a spoken
 * change's values (features/capture/change-wash.tsx) both wash this way.
 */
export const ROW_WASH = { share: 0.18, ms: 2_100, hold: 0.4, reducedMs: 1_600 } as const;

// v102 port: b4
// Dark mode (board v103's dark `:root`, picked in Settings › Appearance, ui/appearance.ts). The page's neutrals in dark,
// one theme look per scheme for the light-only constants above, the hook every screen reads them through, and the root
// provider that hands the right neutrals to useInk(). The template palettes (Home's posters, the app bands, Expenses'
// cyan, To-do's orange) are the same in both schemes, so they have no twin here.

/** The page's neutrals in dark (board `--bg`, `--surface`, `--surface-2`, `--line`, `--line-strong`, `--ink` to `--ink-3i`). */
export const PAGE_DARK_INK: Ink = {
  bg: "#121214",
  surface: "#1f1f22",
  surface2: "#2c2c30",
  line: "#2c2c31",
  lineStrong: "#3d3d43",
  ink: "#f4f4f5",
  ink2: "#b6b6bd",
  /** Icons and hints (`--ink-3i`); words in it are drawn in THEME.dark.secondaryText (textColor). */
  ink3: "#7d7d87",
  /** `--c-left` */
  ok: "#22b582",
  warn: "#fbbf24",
  /** `--c-over` */
  bad: "#f87171",
};

/** A Card on the dark page: the board's raised `--surface` with its hairline, no shadow (none shows on the dark page). */
const PAGE_DARK_CARD: CardLook = {
  fill: PAGE_DARK_INK.surface,
  line: PAGE_DARK_INK.line,
  shadow: undefined,
  inset: PAGE_DARK_INK.surface2,
};

/**
 * Everything a screen draws that differs by scheme, beyond the neutrals in `ink`: each light-only constant above with
 * its dark twin from the board. Read it with useTheme() (or useThemedStyles), never the light constant, in a screen
 * that is drawn in both.
 */
export type ThemeLook = {
  scheme: Scheme;
  dark: boolean;
  /** The page's neutrals (what useInk() gives under ThemeInkProvider). */
  ink: Ink;
  /** Secondary words (`--ink-3`): SECONDARY_TEXT in light. */
  secondaryText: string;
  /** An input's placeholder: PLACEHOLDER in light. */
  placeholder: string;
  /** The brand fill (`--brand`), the same in both. */
  brand: string;
  /** Brand-coloured words and links (`--brand-ink`): Messenger blue in light, its lighter #5cb0ff in dark (board round 96). */
  brandInk: string;
  /** `--brand-tint` */
  brandTint: string;
  /** Over plan, late (`--c-over`). */
  over: string;
  /** All is well (`--c-left`): OK_DOT in light. */
  left: string;
  /** What dims the page behind a sheet (`--scrim`): SCRIM in light. */
  scrim: string;
  /** A bar over a scrolling page (`--bar-glass`): BAR_GLASS in light. */
  barGlass: string;
  /** The template page's little phone (`--frame`): PREVIEW_FRAME in light. */
  frame: string;
  /** The wash on something new (`--new`). */
  newWash: string;
  /** A skeleton's block and its moving light (`--sk`, `--sk-hi`). */
  skeleton: { fill: string; hi: string };
  /** An empty tick's ring (`--tick-ring`): TICK_RING in light. */
  tickRing: string;
  /** A glass button's fill and pressed fill (`--glass-fill`, `--glass-on`). */
  glassFill: string;
  glassOn: string;
  /** The page faded in behind the dock (PAGE_DOCK_FADE) and a list's foot under it (PAGE_EDGE). */
  dockFade: string;
  pageEdge: string;
  /** The status bar's words over the page, and the keyboard's look. */
  statusBar: "dark" | "light";
  keyboard: "light" | "dark";
};

const edgeTo = (rgb: string, hex: string) =>
  `linear-gradient(to bottom, rgba(${rgb}, 0) 0%, rgba(${rgb}, 0.14) 12%, rgba(${rgb}, 0.45) 25%, rgba(${rgb}, 0.8) 45%, rgba(${rgb}, 0.96) 70%, ${hex} 100%)`;

export const THEME: Schemed<ThemeLook> = {
  light: {
    scheme: "light",
    dark: false,
    ink: BASE_INK,
    secondaryText: SECONDARY_TEXT,
    placeholder: PLACEHOLDER,
    brand: COLORS.brand,
    brandInk: COLORS.brand,
    brandTint: COLORS.brandTint,
    over: COLORS.over,
    left: OK_DOT,
    scrim: SCRIM,
    barGlass: BAR_GLASS,
    frame: PREVIEW_FRAME,
    newWash: COLORS.new,
    skeleton: { fill: "#ececef", hi: "#f7f7f9" },
    tickRing: TICK_RING,
    glassFill: "rgba(118, 118, 128, 0.12)",
    glassOn: "rgba(118, 118, 128, 0.24)",
    dockFade: PAGE_DOCK_FADE,
    pageEdge: PAGE_EDGE,
    statusBar: "dark",
    keyboard: "light",
  },
  dark: {
    scheme: "dark",
    dark: true,
    ink: PAGE_DARK_INK,
    secondaryText: "#93939c",
    placeholder: "#93939c",
    brand: COLORS.brand,
    brandInk: "#5cb0ff",
    brandTint: "#0e2c4a",
    over: "#f87171",
    left: "#22b582",
    scrim: "rgba(0, 0, 0, 0.55)",
    barGlass: "rgba(18, 18, 20, 0.86)",
    frame: "#2a2a2f",
    newWash: "#3a3114",
    skeleton: { fill: "#34343a", hi: "#414148" },
    tickRing: "#5a5a63",
    glassFill: "rgba(118, 118, 128, 0.24)",
    glassOn: "rgba(118, 118, 128, 0.36)",
    dockFade: "linear-gradient(to bottom, rgba(18, 18, 20, 0) 0%, #121214 100%)",
    pageEdge: edgeTo("18, 18, 20", "#121214"),
    statusBar: "light",
    keyboard: "dark",
  },
};

/** The theme look for the app's scheme (Settings › Appearance, or the phone's with System). */
export function useTheme(): ThemeLook {
  return THEME[useScheme()];
}

/**
 * Styles built from the theme, made once per scheme: the theme-aware stand-in for a module-level StyleSheet.create.
 * `make` must be a module-level function (not a closure over props), so the memo holds.
 */
export function useThemedStyles<T>(make: (theme: ThemeLook) => T): T {
  const theme = useTheme();
  return useMemo(() => make(theme), [make, theme]);
}

/**
 * The root's neutrals (app/_layout.tsx): the page's light ones or PAGE_DARK_INK, so useInk() and every primitive on it
 * (Text, Screen, Card, ListRow, the controls) follow the scheme. Colour cards, the band and the papers still re-declare
 * their own below it.
 */
export function ThemeInkProvider({ children }: { children: ReactNode }) {
  return createElement(InkContext.Provider, { value: useTheme().ink }, children);
}

// v102 port: b1

/**
 * Salary breakdown's bar and tree (renderer/tree/breakdown.tsx, board v103 `--cal-commit` and `--cal-kept` under round
 * 57's look "C"): commitments in slate, savings in the palest cyan; spending takes the chart's colour. What is already
 * spent of To spend (board round 82 `--bk-used`): in light the chart's navy #03045e (round 87, as the heatmap's deepest
 * blue), beside To spend's cyan and To save's pale cyan; in dark, where To save takes the deep blue, the pale #90e0ef.
 */
export type BreakdownInk = { commit: string; kept: string; used: string };
export const BREAKDOWN: Schemed<BreakdownInk> = {
  light: { commit: "#5b6472", kept: "#90e0ef", used: "#03045e" },
  dark: { commit: "#a1a1aa", kept: "#0077b6", used: "#90e0ef" },
};

// v102 port: s1

/**
 * The recording veil in each scheme (board v103 `.mic-veil`: `color-mix(var(--bg) 55%, transparent)` over a blur): the
 * page's own colour stepping back, so in dark it is the dark page (#121214, `--bg`), never a white sheet, with the
 * blur's tint to match. VEIL's strengths (0.7 on the blur, 0.94 without one) are kept.
 */
export const VEIL_LOOK: Schemed<{ wash: string; solid: string; tint: "light" | "dark" }> = {
  light: { wash: VEIL.wash, solid: VEIL.solid, tint: "light" },
  dark: { wash: "rgba(18, 18, 20, 0.7)", solid: "rgba(18, 18, 20, 0.94)", tint: "dark" },
};

/**
 * A sheet that is dark in both schemes (an entry's capture detail, features/logs/Detail.tsx; a row opened with
 * `dark=1`, app/record/[id].tsx): in light it is the band's raised grey with the band's inks, as it has been; in dark
 * the board's dark page with its inks, as every other sheet in dark (ui/sheet.ts), so no old band black is left there.
 */
export const DARK_SHEET: Schemed<{ ground: string; ink: Ink }> = {
  light: { ground: HOME.card, ink: DARK_INK },
  dark: { ground: PAGE_DARK_INK.bg, ink: PAGE_DARK_INK },
};

/** Re-declares the neutrals for a DARK_SHEET in the app's scheme. */
export function DarkSheetInkProvider({ children }: { children: ReactNode }) {
  return createElement(InkContext.Provider, { value: useSchemed(DARK_SHEET).ink }, children);
}

// v102 port: s2

/**
 * An app's own colours as the scheme draws them (board v103 `--c-spent`/`--cal-accent`, `--exp-ink`/`--td-accent-ink`,
 * `--b1` to `--b5`): `accent` marks today, a tick and the day picked, `accentInk` is the app's colour as words, `scale`
 * the charts' steps from the most visible. Light is the look itself. In dark the scale turns round so its strongest step
 * stays the most visible on the dark page, and the words lift: Expenses (`[data-look="cyan"]`) to #caf0f8, To-do
 * (`.td-theme`) to #ffc078 for its marks and words alike, any other app to the sky scale's dark steps (`b1Dark` …). The
 * palettes, posters and receipts are the same in both schemes and are not here.
 */
export type LookInk = {
  accent: string;
  accentInk: string;
  scale: readonly [string, string, string, string, string];
};

const SKY_SCALE_DARK = [COLORS.b1Dark, COLORS.b2Dark, COLORS.b3Dark, COLORS.b4Dark, COLORS.b5Dark] as const;
const BLUE_LOOK_DARK: LookInk = { accent: COLORS.b2Dark, accentInk: COLORS.b2Dark, scale: SKY_SCALE_DARK };
const LOOK_DARK = new Map<AppLook, LookInk>([
  [
    EXPENSES_LOOK,
    {
      accent: COLORS.exp2,
      accentInk: COLORS.exp5,
      scale: [COLORS.exp5, COLORS.exp2, COLORS.exp3, COLORS.exp4, COLORS.expensesInk],
    },
  ],
  [TODO_LOOK, { accent: "#ffc078", accentInk: "#ffc078", scale: SKY_SCALE_DARK }],
  [BLUE_LOOK, BLUE_LOOK_DARK],
  [APPS_PAGE_LOOK, BLUE_LOOK_DARK],
]);

/** `look`'s colours in `scheme`. */
export function lookInk(look: AppLook, scheme: Scheme): LookInk {
  if (scheme === "dark") return LOOK_DARK.get(look) ?? BLUE_LOOK_DARK;
  return look;
}

/** The colours of the app being drawn, in the app's scheme. */
export function useLookInk(): LookInk {
  return lookInk(useLook(), useScheme());
}

/** The template page's little phone's island (board v103 `.preview-island`): black in both schemes, over `--frame`. */
export const PREVIEW_ISLAND = "#000000";

/**
 * Setup's "Your numbers" bar in dark (features/setup/steps.tsx NumbersScreen, board v103 `--sum-save` and `--sum-spend`
 * under dark): savings #4d82ff and spending a deeper yellow #b98300. Commitments take BREAKDOWN's slate in both.
 */
export const SUMMARY_BAR_DARK = { save: "#4d82ff", spend: "#b98300" } as const;

/**
 * A table's pinned first column once it scrolls sideways (renderer/blocks/TemplateGrid.tsx, board v103 `--pin-shadow`:
 * 4 0 8 black at .06 in light, .4 in dark).
 */
export const PIN_SHADOW: Schemed<{ color: string; opacity: number }> = {
  light: { color: "#000000", opacity: 0.06 },
  dark: { color: "#000000", opacity: 0.4 },
};

/**
 * The sweep across a hidden amount (renderer/tree/hiddenBar.tsx, board v103 `.skel::after`, `--skel-hi`): white at .75 on
 * the light page's hairline grey, at .09 on the dark one's, so it glints rather than glares.
 */
export const SKELETON_SWEEP: Schemed<{ color: string; opacity: number }> = {
  light: { color: SKELETON_SHINE, opacity: SKELETON_SHINE_OPACITY },
  dark: { color: "#ffffff", opacity: 0.09 },
};

/**
 * A glance card's status badge on the dark page (statusLook; board v103's dark badges, `.tdsum .over`,
 * `.tbadge.late`): the status colour at 12% over the page behind its words in that colour (`--c-left`, the amber,
 * `--c-over`), a neutral one on `--surface` in ink-2.
 */
const STATUS_DARK: Record<StatusTone, BadgeLook> = {
  ok: { bg: "rgba(34, 181, 130, 0.12)", text: PAGE_DARK_INK.ok },
  warn: { bg: "rgba(251, 191, 36, 0.12)", text: PAGE_DARK_INK.warn },
  bad: { bg: "rgba(248, 113, 113, 0.12)", text: PAGE_DARK_INK.bad },
  neutral: { bg: PAGE_DARK_INK.surface, text: PAGE_DARK_INK.ink2 },
};

// v127 port: d

/**
 * Each spending category's own shade, keyed by the category's value (renderer/tree/ring.tsx, breakdown.tsx and
 * keyRows.tsx through shades.ts; board v127 CAT_SHADE, `--cat1` to `--cat7`, round 97, the founder: "food should always
 * be lightest blue, transport, shopping, etc..."; round 96: "this dark blue colour has to go"): Food the lightest, then
 * Transport, Shopping, Groceries, Fun, Personal care and Health, each a step deeper, and no navy. The template's cyan
 * ramp read at even lightness: on white 1.43 to 5.96:1; in dark (Expenses' look) none lighter than #90e0ef, on #121214
 * 12.56 to 3.57:1. Other, and any category not here, takes the icons' grey (`--ink-3i`, the theme's ink3).
 */
export type CategoryShades = Readonly<Record<string, string>>;
export const CATEGORY_SHADES: Schemed<CategoryShades> = {
  light: {
    food: "#9de3f1",
    transport: "#6ad3e9",
    shopping: "#34c1df",
    groceries: "#00abd3",
    fun: "#0094c6",
    personal_care: "#007db9",
    health: "#0067aa",
  },
  dark: {
    food: "#90e0ef",
    transport: "#63d1e8",
    shopping: "#34c1df",
    groceries: "#00aed5",
    fun: "#0099c9",
    personal_care: "#0085be",
    health: "#0071b2",
  },
};

/** The category shades in `scheme`: dark's only on Expenses' look, as the board's `[data-look="cyan"]` has them. */
export function categoryShades(look: AppLook, scheme: Scheme): CategoryShades {
  return scheme === "dark" && look === EXPENSES_LOOK ? CATEGORY_SHADES.dark : CATEGORY_SHADES.light;
}

/** The category shades of the app being drawn, in the app's scheme. */
export function useCategoryShades(): CategoryShades {
  return categoryShades(useLook(), useScheme());
}

/**
 * A chart with nothing in it yet (board `--fc`, round 95): Spending breakdown's ring and its key's swatches with nothing
 * spent. The hairline grey in light; #34343a in dark, 1.5:1 on the page.
 */
export const CHART_EMPTY: Schemed<string> = { light: COLORS.line, dark: "#34343a" };

// v127 port: b

/**
 * The setup's pipeline (board v127 `.pipe`, round 96, the founder: "lighter alive grass green"): its own green, Apple's
 * system green as the saved green's fill (#34C759 light, #30D158 dark), white digits on it in light and dark ones in dark.
 */
export const PIPELINE: Schemed<{ ok: string; okInk: string }> = {
  light: { ok: SAVED_GREEN.light.fill, okInk: "#ffffff" },
  dark: { ok: SAVED_GREEN.dark.fill, okInk: "#0a0a0a" },
};
