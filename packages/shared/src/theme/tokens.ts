// The design tokens as values, for code that cannot read CSS custom properties (the Expo app, canvas drawings).
// Source of truth for the web is src/app/tokens.css; test/tokens-parity.test.ts keeps the two byte-identical.

/** The `--color-*` tokens of tokens.css, camelCased (`--color-surface-2` is `surface2`). */
export const COLORS = {
  bg: "#ffffff",
  surface: "#f6f6f7",
  surface2: "#ededef",
  line: "#e5e5e8",
  lineStrong: "#d4d4d8",
  ink: "#0a0a0a",
  ink2: "#52525b",
  ink3: "#8b8b94",
  // Solid components: primary buttons, switches, calendar chips. A colour palette swaps black for its strong tone.
  accent: "#0a0a0a",
  accentHover: "#52525b",
  accentInk: "#ffffff",
  // Data fills inside app components (charts, progress, calendar). Blue by default; an app's colour replaces it.
  data: "#2563eb",
  dataInk: "#ffffff",
  // The track of pill tabs and the labels resting on it.
  track: "#f6f6f7",
  trackInk: "#52525b",
  trackInkHover: "#0a0a0a",
  // Storelah's own blue (the sphere's lit band): its avatar and the verified badge on its official templates.
  brand: "#185aff",
  ok: "#16a34a",
  warn: "#d97706",
  bad: "#dc2626",
} as const;

export type ColorToken = keyof typeof COLORS;

/** The `--radius-*` tokens of tokens.css, in px. */
export const RADII = { sm: 10, md: 14, lg: 20, xl: 28, pill: 999 } as const;

export type RadiusToken = keyof typeof RADII;

/** Motion from (app)/globals.css: the track and ring grow, and the record button's glass orb drift. */
export const MOTION = {
  /** `.track-grow` / `.ring-grow`: 900ms cubic-bezier(0.23, 1, 0.32, 1). */
  grow: { durationMs: 900, easing: [0.23, 1, 0.32, 1] },
  /** `.glass-orb-drift-a` / `-b`: linear loops, quicker while recording (`.glass-orb-live`). */
  orbDrift: {
    idle: { aMs: 7000, bMs: 11000 },
    live: { aMs: 2200, bMs: 3400 },
  },
} as const;
